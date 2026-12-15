/**
 * Repository service: fetches, verifies, normalizes and caches app metadata.
 *
 * Sources
 *  - F-Droid and IzzyOnDroid (plus user-added F-Droid repos): signed index-v2, cached in SQLite.
 *  - GitHub Releases: resolved per app on demand and cached, to stay inside the API rate limit.
 */
import * as FileSystem from "expo-file-system/legacy";
import NetInfo from "@react-native-community/netinfo";

import { ApkManager } from "@/modules/apk-manager";
import curated from "./curated.json";
import { getDb, readKv, writeKv } from "./db";
import { getDeviceInfo } from "./device";
import { createEmitter } from "./events";
import {
  bestVersion,
  mapCategory,
  normalizeIndexPackage,
  normalizeReleases,
  parseGitHubRepo,
  parseRepoUrl,
  type Category,
} from "./normalize";
import { getSettings } from "./settings";
import type { AppInfo, AppVersion, RepoSource } from "./types";

export { CATEGORIES, type Category } from "./normalize";
export { mirrorLinks } from "./mirrors";

export interface CuratedApp {
  id: string;
  name: string;
  summary: string;
  category: string;
  github?: string;
}

export const CURATED: CuratedApp[] = curated.apps;
export const FEATURED_ID = curated.featured;

export const repoEvents = createEmitter();

const BUILT_IN: RepoSource[] = [
  {
    id: "fdroid",
    name: "F-Droid",
    url: "https://f-droid.org/repo",
    kind: "fdroid",
    enabled: true,
    builtIn: true,
    fingerprint: "43238d512c1e5eb2d6569f4a3afbf5523418b82e0a3ed1552770abb9a9c9ccab",
  },
  {
    id: "izzy",
    name: "IzzyOnDroid",
    url: "https://apt.izzysoft.de/fdroid/repo",
    kind: "fdroid",
    enabled: true,
    builtIn: true,
    fingerprint: "3bf0d6abfeae2f401707b6d966be743bf0eee49c2561b9ba39073711f628937a",
  },
  { id: "github", name: "GitHub Releases", url: "https://api.github.com", kind: "github", enabled: true, builtIn: true },
];

const PRIORITY: Record<string, number> = { fdroid: 0, izzy: 1, github: 3 };
const priority = (source: string) => PRIORITY[source] ?? 2;

// ---------------------------------------------------------------- sources

export async function getRepos(): Promise<RepoSource[]> {
  const saved = await readKv<RepoSource[]>("repos", []);
  const builtIns = BUILT_IN.map((b) => {
    const s = saved.find((r) => r.id === b.id);
    return { ...b, ...s, url: b.url, fingerprint: b.fingerprint };
  });
  return [...builtIns, ...saved.filter((r) => !r.builtIn)];
}

async function patchRepo(id: string, patch: Partial<RepoSource>) {
  const repos = await getRepos();
  await writeKv("repos", repos.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  repoEvents.emit();
}

export const setRepoEnabled = (id: string, enabled: boolean) => patchRepo(id, { enabled });

export async function addRepo(input: string): Promise<RepoSource> {
  const parsed = parseRepoUrl(input);
  if (!parsed) throw new Error("Enter an https:// F-Droid repository URL.");
  const repos = await getRepos();
  if (repos.some((r) => r.url === parsed.url)) throw new Error("That repository is already added.");
  const repo: RepoSource = {
    id: `custom-${Date.now()}`,
    name: parsed.url.replace(/^https:\/\//, "").split("/")[0],
    url: parsed.url,
    kind: "fdroid",
    enabled: true,
    builtIn: false,
    fingerprint: parsed.fingerprint,
  };
  await writeKv("repos", [...repos, repo]);
  repoEvents.emit();
  return repo;
}

export async function removeRepo(id: string) {
  const repos = await getRepos();
  await writeKv("repos", repos.filter((r) => r.id !== id || r.builtIn));
  const db = await getDb();
  await db.runAsync("DELETE FROM apps WHERE source = ?", id);
  repoEvents.emit();
}

// ---------------------------------------------------------------- index sync

export const syncState = { running: false, message: "" };

function setSync(message: string, running = true) {
  syncState.message = message;
  syncState.running = running;
  repoEvents.emit();
}

async function download(url: string, target: string) {
  const result = await FileSystem.downloadAsync(url, target);
  if (result.status !== 200) throw new Error(`Server returned ${result.status} for ${url}`);
  return result.uri;
}

async function saveApps(source: string, apps: AppInfo[], generation: number) {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const insert = await txn.prepareAsync(
      `INSERT OR REPLACE INTO apps (source, id, name, summary, author, category, added, updated, generation, json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    try {
      for (const a of apps) {
        await insert.executeAsync([
          source, a.id, a.name, a.summary, a.author ?? "", a.category, a.added, a.updated, generation, JSON.stringify(a),
        ]);
      }
    } finally {
      await insert.finalizeAsync();
    }
  });
}

async function syncFdroidRepo(repo: RepoSource, force: boolean) {
  if (!ApkManager) throw new Error("The full catalog needs the development build (npx expo run:android).");
  const dir = `${FileSystem.cacheDirectory}index-${repo.id}/`;
  await FileSystem.deleteAsync(dir, { idempotent: true });
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  try {
    setSync(`${repo.name}: checking`);
    const jar = await download(`${repo.url}/entry.jar`, `${dir}entry.jar`);
    // Throws unless the jar signature is valid.
    const entry = await ApkManager.readSignedJar(jar, "entry.json");
    if (repo.fingerprint && entry.fingerprint !== repo.fingerprint) {
      throw new Error("Signing key does not match this repository. Index rejected.");
    }
    const { timestamp, index } = JSON.parse(entry.content);
    if (repo.indexTimestamp && timestamp < repo.indexTimestamp) {
      throw new Error("Server offered an older index than the cached one. Rejected.");
    }
    if (!force && timestamp === repo.indexTimestamp) {
      await patchRepo(repo.id, { lastSynced: Date.now(), error: undefined });
      return;
    }

    setSync(`${repo.name}: downloading ${(index.size / 1048576).toFixed(0)} MB`);
    const file = await download(`${repo.url}${index.name}`, `${dir}index.json`);
    setSync(`${repo.name}: verifying`);
    const parts = await ApkManager.splitIndex(file, dir, index.sha256);

    const generation = Date.now();
    let count = 0;
    for (let i = 0; i < parts.length; i++) {
      setSync(`${repo.name}: reading ${Math.round((i / parts.length) * 100)}%`);
      const text = await FileSystem.readAsStringAsync(parts[i]);
      const apps: AppInfo[] = [];
      for (const line of text.split("\n")) {
        if (!line) continue;
        const { id, pkg } = JSON.parse(line);
        const app = normalizeIndexPackage(id, pkg, repo);
        if (app) apps.push(app);
      }
      await saveApps(repo.id, apps, generation);
      count += apps.length;
    }
    const db = await getDb();
    await db.runAsync("DELETE FROM apps WHERE source = ? AND generation != ?", repo.id, generation);
    await patchRepo(repo.id, {
      lastSynced: Date.now(),
      indexTimestamp: timestamp,
      fingerprint: entry.fingerprint, // trust on first use for custom repos
      appCount: count,
      error: undefined,
    });
  } finally {
    await FileSystem.deleteAsync(dir, { idempotent: true });
  }
}

let running: Promise<void> | null = null;
const SYNC_MAX_AGE = 24 * 3600 * 1000;

/** Refreshes every enabled F-Droid repo that is due. Cached data stays usable meanwhile. */
export function syncRepos({ force = false, only }: { force?: boolean; only?: string } = {}): Promise<void> {
  running ??= (async () => {
    try {
      const { wifiOnly } = await getSettings();
      if (wifiOnly && !force && (await NetInfo.fetch()).type !== "wifi") return;
      for (const repo of await getRepos()) {
        if (repo.kind !== "fdroid" || !repo.enabled || (only && repo.id !== only)) continue;
        if (!force && !only && Date.now() - (repo.lastSynced ?? 0) < SYNC_MAX_AGE) continue;
        try {
          await syncFdroidRepo(repo, force);
        } catch (e) {
          await patchRepo(repo.id, { error: e instanceof Error ? e.message : String(e) });
        }
      }
    } finally {
      running = null;
      setSync("", false);
    }
  })();
  return running;
}

// ---------------------------------------------------------------- GitHub

interface GitHubCache {
  at: number;
  etag?: string;
  app: AppInfo;
}

const GITHUB_TTL = 6 * 3600 * 1000;

export async function fetchGitHubApp(
  repo: string,
  meta?: Partial<CuratedApp>,
  force = false
): Promise<AppInfo> {
  const key = `github:${repo.toLowerCase()}`;
  const cached = await readKv<GitHubCache | null>(key, null);
  if (cached && !force && Date.now() - cached.at < GITHUB_TTL) return cached.app;

  const { githubToken } = await getSettings();
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (githubToken) headers.Authorization = `Bearer ${githubToken}`;
  if (cached?.etag) headers["If-None-Match"] = cached.etag;

  const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=15`, { headers });
  if (response.status === 304 && cached) {
    await writeKv(key, { ...cached, at: Date.now() });
    return cached.app;
  }
  if (!response.ok) {
    if (cached) return cached.app;
    throw new Error(
      response.status === 403 || response.status === 429
        ? "GitHub rate limit reached. Add a token in Settings or try later."
        : `GitHub returned ${response.status} for ${repo}.`
    );
  }
  const device = await getDeviceInfo();
  const versions = normalizeReleases(await response.json(), device.abis);
  if (!versions.length) throw new Error(`${repo} has no APK for this device in its releases.`);
  const latest = versions.find((v) => !v.beta) ?? versions[0];
  const [owner, name] = repo.split("/");
  const app: AppInfo = {
    id: meta?.id ?? `gh:${repo}`,
    name: meta?.name ?? name,
    summary: meta?.summary ?? `Releases from ${repo}`,
    iconUrl: `https://github.com/${owner}.png?size=128`,
    version: latest.versionName,
    apkUrl: latest.apkUrl,
    sourceRepo: "github",
    category: meta?.category ?? mapCategory([]),
    categories: [],
    author: owner,
    sourceCode: `https://github.com/${repo}`,
    screenshots: [],
    added: latest.added,
    updated: latest.added,
    versions,
  };
  await writeKv(key, { at: Date.now(), etag: response.headers.get("etag") ?? undefined, app });
  return app;
}

/** GitHub repos the user added by hand, Obtainium style. */
export const getTrackedRepos = () => readKv<string[]>("tracked", []);

export async function trackGitHubRepo(input: string): Promise<AppInfo> {
  const repo = parseGitHubRepo(input);
  if (!repo) throw new Error("Enter a GitHub repository as owner/name or its URL.");
  const app = await fetchGitHubApp(repo, undefined, true);
  const list = await getTrackedRepos();
  if (!list.includes(repo)) await writeKv("tracked", [...list, repo]);
  repoEvents.emit();
  return app;
}

export async function untrackGitHubRepo(repo: string) {
  await writeKv("tracked", (await getTrackedRepos()).filter((r) => r !== repo));
  repoEvents.emit();
}

/** F-Droid's per-package API, used before the first catalog sync. It lists versions only. */
async function fetchFdroidSummary(entry: CuratedApp): Promise<AppInfo | null> {
  const response = await fetch(`https://f-droid.org/api/v1/packages/${entry.id}`);
  if (!response.ok) return null;
  const data = await response.json();
  const versions: AppVersion[] = (data.packages ?? [])
    .sort((a: any, b: any) => b.versionCode - a.versionCode)
    .slice(0, 6)
    .map((p: any) => ({
      versionName: p.versionName,
      versionCode: p.versionCode,
      apkUrl: `https://f-droid.org/repo/${entry.id}_${p.versionCode}.apk`,
      size: 0, signers: [], abis: [], minSdk: 1, targetSdk: 0, permissions: [], antiFeatures: [], added: 0,
      beta: p.versionCode > data.suggestedVersionCode,
    }));
  if (!versions.length) return null;
  const latest = versions.find((v) => !v.beta) ?? versions[0];
  return { ...placeholder(entry), sourceRepo: "fdroid", version: latest.versionName, apkUrl: latest.apkUrl, versions };
}

// ---------------------------------------------------------------- queries

const parseRows = (rows: { json: string }[]) => rows.map((r) => JSON.parse(r.json) as AppInfo);

async function enabledSources() {
  return (await getRepos()).filter((r) => r.enabled).map((r) => r.id);
}

function dedupe(apps: AppInfo[]) {
  const best = new Map<string, AppInfo>();
  for (const app of apps) {
    const current = best.get(app.id);
    if (!current || priority(app.sourceRepo) < priority(current.sourceRepo)) best.set(app.id, app);
  }
  return apps.filter((a) => best.get(a.id) === a);
}

function placeholder(entry: CuratedApp): AppInfo {
  return {
    id: entry.id,
    name: entry.name,
    summary: entry.summary,
    iconUrl: entry.github ? `https://github.com/${entry.github.split("/")[0]}.png?size=128` : undefined,
    version: "",
    apkUrl: "",
    sourceRepo: entry.github ? "github" : "",
    category: entry.category,
    categories: [],
    screenshots: [],
    added: 0,
    updated: 0,
    versions: [],
  };
}

async function cachedByIds(ids: string[]): Promise<AppInfo[]> {
  const sources = await enabledSources();
  if (!ids.length || !sources.length) return [];
  const db = await getDb();
  const marks = (n: number) => Array(n).fill("?").join(",");
  return parseRows(
    await db.getAllAsync<{ json: string }>(
      `SELECT json FROM apps WHERE id IN (${marks(ids.length)}) AND source IN (${marks(sources.length)})`,
      [...ids, ...sources]
    )
  );
}

/** The front page. Reads only the local cache, so it renders instantly and offline. */
export async function getCuratedApps(): Promise<AppInfo[]> {
  const cached = dedupe(await cachedByIds(CURATED.map((c) => c.id)));
  return CURATED.map((entry) => {
    const hit = cached.find((a) => a.id === entry.id);
    return hit ? { ...hit, name: entry.name, category: entry.category } : placeholder(entry);
  });
}

/** Every place an app can be downloaded from, best first. */
export async function getAppSources(id: string): Promise<AppInfo[]> {
  const found = await cachedByIds([id]);
  const entry = CURATED.find((c) => c.id === id);
  const githubRepo = id.startsWith("gh:") ? id.slice(3) : entry?.github;
  const githubOn = (await enabledSources()).includes("github");
  let failure: unknown;
  if (githubRepo && githubOn) {
    try {
      found.push(await fetchGitHubApp(githubRepo, entry));
    } catch (e) {
      failure = e;
    }
  }
  if (!found.length && entry && (await enabledSources()).includes("fdroid")) {
    const summary = await fetchFdroidSummary(entry).catch(() => null);
    if (summary) found.push(summary);
  }
  if (!found.length && failure) throw failure;
  return found.sort((a, b) => priority(a.sourceRepo) - priority(b.sourceRepo));
}

export async function searchApps(query: string, category: Category = "All", limit = 60): Promise<AppInfo[]> {
  const sources = await enabledSources();
  if (!sources.length) return [];
  const q = query.trim().toLowerCase();
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const where = [`source IN (${sources.map(() => "?").join(",")})`];
  const args: (string | number)[] = [...sources];
  if (q) {
    where.push(
      "(lower(name) LIKE ? ESCAPE '\\' OR lower(summary) LIKE ? ESCAPE '\\' OR lower(id) LIKE ? ESCAPE '\\' OR lower(author) LIKE ? ESCAPE '\\')"
    );
    args.push(like, like, like, like);
  }
  if (category !== "All") {
    where.push("category = ?");
    args.push(category);
  }
  const db = await getDb();
  const rows = await db.getAllAsync<{ json: string }>(
    `SELECT json FROM apps WHERE ${where.join(" AND ")}
     ORDER BY (lower(name) = ?) DESC, (lower(name) LIKE ?) DESC, updated DESC LIMIT ?`,
    [...args, q, `${q}%`, limit * 2]
  );
  const results = dedupe(parseRows(rows));
  // Curated apps that live only on GitHub are not in any index.
  if (q && sources.includes("github")) {
    for (const entry of CURATED) {
      const matches = `${entry.name} ${entry.summary} ${entry.id}`.toLowerCase().includes(q);
      if (matches && (category === "All" || entry.category === category) && !results.some((a) => a.id === entry.id)) {
        results.push(placeholder(entry));
      }
    }
  }
  return results.slice(0, limit);
}

export const getRecentApps = (limit = 10) => searchApps("", "All", limit);

/** Cached data for update checks. GitHub entries are refreshed when due. */
export async function getUpdateCandidates(packageNames: string[]): Promise<Map<string, AppInfo[]>> {
  const out = new Map<string, AppInfo[]>();
  const add = (app: AppInfo) => out.set(app.id, [...(out.get(app.id) ?? []), app]);
  // SQLite limits the number of bound parameters, so query in chunks.
  for (let i = 0; i < packageNames.length; i += 400) {
    (await cachedByIds(packageNames.slice(i, i + 400))).forEach(add);
  }
  if ((await enabledSources()).includes("github")) {
    const tracked = await readKv<Record<string, { github?: string }>>("installs", {});
    for (const name of packageNames) {
      const repo = tracked[name]?.github ?? CURATED.find((c) => c.id === name)?.github;
      // An app installed from GitHub is signed differently from the index builds, so check both.
      if (!repo || (out.has(name) && !tracked[name]?.github)) continue;
      try {
        add({ ...(await fetchGitHubApp(repo, CURATED.find((c) => c.id === name))), id: name });
      } catch {
        // Rate limited or offline: this app is simply not checked this round.
      }
    }
  }
  return out;
}

export async function pickVersion(app: AppInfo, signers?: string[]) {
  return bestVersion(app.versions, await getDeviceInfo(), signers);
}
