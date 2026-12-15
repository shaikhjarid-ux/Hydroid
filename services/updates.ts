import { ApkManager } from "@/modules/apk-manager";
import { getDeviceInfo } from "./device";
import { getInstallRecords, enqueue } from "./installManager";
import { getIgnored } from "./library";
import { bestVersion, compareVersionNames } from "./normalize";
import { getUpdateCandidates } from "./repoService";
import type { InstalledApp, UpdateInfo } from "./types";

export async function getInstalled(includeSystem = false): Promise<InstalledApp[]> {
  if (!ApkManager) return [];
  const apps = await ApkManager.getInstalledApps(includeSystem);
  return apps.sort((a, b) => a.label.localeCompare(b.label));
}

export async function checkUpdates(installed?: InstalledApp[]): Promise<UpdateInfo[]> {
  const apps = installed ?? (await getInstalled());
  const [device, ignored, records, candidates] = await Promise.all([
    getDeviceInfo(),
    getIgnored(),
    getInstallRecords(),
    getUpdateCandidates(apps.map((a) => a.packageName)),
  ]);
  const updates: UpdateInfo[] = [];
  for (const current of apps) {
    for (const app of candidates.get(current.packageName) ?? []) {
      const version = bestVersion(app.versions, device, current.signers);
      if (!version) continue;
      // GitHub releases carry no version code, so compare names against what we installed.
      const newer = version.versionCode
        ? version.versionCode > current.versionCode
        : records[current.packageName]?.version !== version.versionName &&
          compareVersionNames(version.versionName, current.versionName) > 0;
      const rule = ignored[current.packageName];
      if (!newer || rule === "*" || rule === version.versionName) continue;
      updates.push({
        installed: current,
        app,
        version,
        newPermissions: version.permissions.filter((p) => !current.permissions.includes(p)),
      });
      break; // candidates are ordered by source priority
    }
  }
  return updates;
}

export function updateAll(updates: UpdateInfo[]) {
  // Updates that ask for new permissions are left for the user to review one by one.
  updates.filter((u) => !u.newPermissions.length).forEach((u) => enqueue(u.app, u.version));
}
