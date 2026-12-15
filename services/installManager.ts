/** Download manager: queue, pause, resume, cancel, retry, verify, install. */
import * as FileSystem from "expo-file-system/legacy";
import NetInfo from "@react-native-community/netinfo";

import { ApkManager } from "@/modules/apk-manager";
import { readKv, writeKv } from "./db";
import { createEmitter } from "./events";
import { getSettings } from "./settings";
import type { AppInfo, AppVersion, DownloadTask } from "./types";

export const downloadEvents = createEmitter();

export interface InstallRecord {
  source: string;
  version: string;
  github?: string;
}

export const getInstallRecords = () => readKv<Record<string, InstallRecord>>("installs", {});

const MAX_PARALLEL = 2;
const DIR = `${FileSystem.cacheDirectory}apks/`;
const tasks = new Map<string, DownloadTask>();
const handles = new Map<string, FileSystem.DownloadResumable>();
let active = 0;
let installChain: Promise<unknown> = Promise.resolve();

export const getTasks = () => [...tasks.values()].reverse();
export const getTask = (id: string) => tasks.get(id);

const BUSY = ["queued", "downloading", "paused", "verifying", "installing"];
export const isBusy = (task?: DownloadTask) => !!task && BUSY.includes(task.status);

function update(id: string, patch: Partial<DownloadTask>) {
  const task = tasks.get(id);
  if (!task) return;
  tasks.set(id, { ...task, ...patch });
  downloadEvents.emit();
}

export function enqueue(app: AppInfo, version: AppVersion) {
  if (isBusy(tasks.get(app.id))) return;
  tasks.delete(app.id);
  tasks.set(app.id, {
    id: app.id,
    name: app.name,
    iconUrl: app.iconUrl,
    sourceRepo: app.sourceRepo,
    version,
    status: "queued",
    progress: 0,
  });
  downloadEvents.emit();
  pump();
}

function pump() {
  for (const task of tasks.values()) {
    if (active >= MAX_PARALLEL) return;
    if (task.status !== "queued") continue;
    active++;
    update(task.id, { status: "downloading" });
    run(task.id).finally(() => {
      active--;
      pump();
    });
  }
}

const isCancelled = (id: string) => tasks.get(id)?.status === "cancelled";

async function run(id: string) {
  const task = tasks.get(id)!;
  const { version } = task;
  try {
    if (!version.apkUrl.startsWith("https://")) throw new Error("Refusing a download that is not HTTPS.");
    const { wifiOnly } = await getSettings();
    if (wifiOnly && (await NetInfo.fetch()).type !== "wifi") {
      throw new Error("Waiting for Wi-Fi (change this in Settings).");
    }
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
    const target = `${DIR}${id.replace(/[^\w.-]/g, "_")}-${Date.now()}.apk`;
    let lastEmit = 0;
    const handle = FileSystem.createDownloadResumable(version.apkUrl, target, {}, (p) => {
      const total = p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : version.size;
      if (total && Date.now() - lastEmit > 250) {
        lastEmit = Date.now();
        update(id, { progress: Math.min(1, p.totalBytesWritten / total) });
      }
    });
    handles.set(id, handle);
    if (isCancelled(id)) return;
    let result = await handle.downloadAsync();
    // pauseAsync() resolves downloadAsync() with nothing; wait for resume or cancel.
    while (!result && !isCancelled(id)) {
      await new Promise((r) => setTimeout(r, 500));
      if (tasks.get(id)?.status === "downloading") result = await handle.resumeAsync();
    }
    if (isCancelled(id)) return;
    if (!result || result.status >= 300) throw new Error(`Download failed${result ? ` (${result.status})` : ""}.`);
    update(id, { fileUri: result.uri, progress: 1 });
    await install(id);
  } catch (e) {
    if (!isCancelled(id)) update(id, { status: "failed", error: e instanceof Error ? e.message : String(e) });
  } finally {
    handles.delete(id);
  }
}

/** Checks the file is exactly what was asked for before handing it to Android. */
async function install(id: string) {
  const task = tasks.get(id)!;
  const { version, fileUri } = task;
  if (!ApkManager) throw new Error("Installing needs the development build (npx expo run:android).");

  update(id, { status: "verifying", error: undefined });
  const apk = await ApkManager.inspectApk(fileUri!);
  const reject = async (message: string) => {
    await FileSystem.deleteAsync(fileUri!, { idempotent: true });
    update(id, { fileUri: undefined });
    throw new Error(message);
  };
  if (version.sha256 && apk.sha256 !== version.sha256.toLowerCase()) {
    await reject("Checksum mismatch. The file was deleted.");
  }
  if (version.signers.length && !apk.signers.some((s) => version.signers.includes(s))) {
    await reject("Signer does not match the repository. The file was deleted.");
  }
  if (!id.startsWith("gh:") && apk.packageName !== id) {
    await reject(`Expected ${id} but the APK is ${apk.packageName}. The file was deleted.`);
  }
  const installed = await ApkManager.getInstalledApp(apk.packageName);
  if (installed && !apk.signers.some((s) => installed.signers.includes(s))) {
    throw new Error("The installed copy has a different signature. Uninstall it first, or pick another source.");
  }
  if (!(await ApkManager.canInstall())) {
    await ApkManager.openInstallPermission();
    throw new Error("Allow Hydroid to install apps, then tap Retry.");
  }

  update(id, { status: "installing", packageName: apk.packageName });
  // Android shows one confirmation at a time, so installs run one after another.
  const step = installChain.then(() => ApkManager!.install(fileUri!, apk.packageName));
  installChain = step.catch(() => {});
  await step;

  const records = await getInstallRecords();
  records[apk.packageName] = {
    source: task.sourceRepo,
    version: version.versionName,
    github: version.apkUrl.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\//)?.[1],
  };
  await writeKv("installs", records);
  if ((await getSettings()).deleteApkAfterInstall) {
    await FileSystem.deleteAsync(fileUri!, { idempotent: true });
  }
  update(id, { status: "installed" });
}

export async function pause(id: string) {
  if (tasks.get(id)?.status !== "downloading") return;
  update(id, { status: "paused" });
  await handles.get(id)?.pauseAsync();
}

export function resume(id: string) {
  if (tasks.get(id)?.status === "paused") update(id, { status: "downloading" });
}

export async function cancel(id: string) {
  const status = tasks.get(id)?.status;
  if (status === "installing" || status === "verifying") return;
  update(id, { status: "cancelled", progress: 0 });
  await handles.get(id)?.cancelAsync().catch(() => {});
}

export function retry(id: string) {
  const task = tasks.get(id);
  if (!task || isBusy(task)) return;
  update(id, { status: "queued", progress: 0, error: undefined });
  pump();
}

export function clearFinished() {
  for (const task of tasks.values()) if (!isBusy(task)) tasks.delete(task.id);
  downloadEvents.emit();
}
