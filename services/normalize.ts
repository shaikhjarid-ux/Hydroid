/**
 * Pure functions that turn repository payloads into AppInfo. No React Native imports,
 * so they can be unit tested under Node.
 */
import type { AppInfo, AppVersion, DeviceInfo } from "./types";

export const CATEGORIES = ["All", "Privacy", "Media", "Tools", "Launchers", "Customization"] as const;
export type Category = (typeof CATEGORIES)[number];

const CATEGORY_RULES: [Category, RegExp][] = [
  ["Launchers", /launcher/i],
  ["Customization", /theming|wallpaper|keyboard|icon pack|customi[sz]|widget/i],
  ["Privacy", /security|privacy|vpn|proxy|firewall|password|2fa|otp|encrypt|ad ?block/i],
  ["Media", /multimedia|music|video|audio|podcast|graphic|gallery|camera|photo|player/i],
];

export function mapCategory(categories: string[]): Category {
  for (const [category, rule] of CATEGORY_RULES) {
    if (categories.some((c) => rule.test(c))) return category;
  }
  return "Tools";
}

export function localized<T>(value: Record<string, T> | undefined, locale = "en-US"): T | undefined {
  if (!value) return undefined;
  const lang = locale.split("-")[0];
  return (
    value[locale] ??
    value[lang] ??
    value["en-US"] ??
    value["en"] ??
    value[Object.keys(value).find((k) => k.startsWith("en")) ?? ""] ??
    Object.values(value)[0]
  );
}

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li>/gi, "• ")
    .replace(/<\/(p|li|ul|ol|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const fileUrl = (base: string, name?: string) =>
  name ? `${base}${encodeURI(name.startsWith("/") ? name : `/${name}`)}` : undefined;

/** How many versions are kept per app for the "older versions" list. */
const MAX_VERSIONS = 8;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeIndexPackage(
  id: string,
  pkg: any,
  repo: { id: string; url: string },
  locale = "en-US"
): AppInfo | null {
  const meta = pkg?.metadata ?? {};
  const versions: AppVersion[] = Object.values<any>(pkg?.versions ?? {})
    .filter((v) => v?.file?.name?.endsWith(".apk") && v?.manifest)
    .map((v) => ({
      versionName: String(v.manifest.versionName ?? v.manifest.versionCode),
      versionCode: Number(v.manifest.versionCode),
      apkUrl: fileUrl(repo.url, v.file.name)!,
      size: Number(v.file.size ?? 0),
      sha256: v.file.sha256,
      signers: v.manifest.signer?.sha256 ?? [],
      abis: v.manifest.nativecode ?? [],
      minSdk: Number(v.manifest.usesSdk?.minSdkVersion ?? 1),
      targetSdk: Number(v.manifest.usesSdk?.targetSdkVersion ?? 1),
      permissions: (v.manifest.usesPermission ?? []).map((p: any) => p.name),
      antiFeatures: Object.keys(v.antiFeatures ?? {}),
      whatsNew: localized<string>(v.whatsNew, locale),
      added: Number(v.added ?? 0),
      beta: (v.releaseChannels?.length ?? 0) > 0,
    }))
    .sort((a, b) => b.versionCode - a.versionCode);

  if (!versions.length) return null;

  // Keep the newest few per ABI set so per-ABI split releases do not crowd each other out.
  const perAbi = new Map<string, number>();
  const kept = versions.filter((v) => {
    const key = v.abis.join(",");
    const n = perAbi.get(key) ?? 0;
    perAbi.set(key, n + 1);
    return n < MAX_VERSIONS / (v.abis.length === 1 ? 4 : 1);
  });

  const categories: string[] = meta.categories ?? [];
  const phone = localized<any[]>(meta.screenshots?.phone, locale) ?? [];
  const description = localized<string>(meta.description, locale);
  const latest = kept.find((v) => !v.beta) ?? kept[0];

  return {
    id,
    name: localized<string>(meta.name, locale) ?? id,
    summary: localized<string>(meta.summary, locale) ?? "",
    description: description ? stripHtml(description) : undefined,
    iconUrl: fileUrl(repo.url, localized<any>(meta.icon, locale)?.name),
    version: latest.versionName,
    apkUrl: latest.apkUrl,
    sourceRepo: repo.id,
    category: mapCategory(categories),
    categories,
    author: meta.authorName,
    license: meta.license,
    sourceCode: meta.sourceCode,
    website: meta.webSite ?? meta.website,
    screenshots: phone.slice(0, 8).map((s) => fileUrl(repo.url, s.name)!).filter(Boolean),
    added: Number(meta.added ?? 0),
    updated: Number(meta.lastUpdated ?? 0),
    versions: kept,
  };
}

const ABI_TOKENS: [string, RegExp][] = [
  ["arm64-v8a", /arm64|aarch64|v8a/i],
  ["armeabi-v7a", /armeabi|armv7|v7a|arm32/i],
  ["x86_64", /x86[_-]64|x64/i],
  ["x86", /x86(?![_-]64)/i],
];

export function assetAbi(name: string): string | null {
  return ABI_TOKENS.find(([, rule]) => rule.test(name))?.[0] ?? null;
}

/** Picks the best APK of a release: the device's ABI, else universal. Never a foreign ABI. */
export function pickApkAsset<T extends { name: string }>(
  assets: T[],
  abis: string[],
  filter?: string
): T | null {
  const rule = filter ? new RegExp(filter, "i") : null;
  const apks = assets.filter((a) => a.name.toLowerCase().endsWith(".apk") && (!rule || rule.test(a.name)));
  if (!apks.length) return null;
  // Debug and test builds only when there is nothing else.
  const stable = apks.filter((a) => !/debug|nightly|test|unsigned/i.test(a.name));
  const pool = stable.length ? stable : apks;
  for (const abi of abis) {
    const hit = pool.find((a) => assetAbi(a.name) === abi);
    if (hit) return hit;
  }
  return pool.find((a) => /universal/i.test(a.name)) ?? pool.find((a) => assetAbi(a.name) === null) ?? null;
}

export function normalizeReleases(releases: any[], abis: string[], apkFilter?: string): AppVersion[] {
  const out: AppVersion[] = [];
  for (const release of releases ?? []) {
    if (release.draft) continue;
    const asset = pickApkAsset<any>(release.assets ?? [], abis, apkFilter);
    if (!asset) continue;
    out.push({
      versionName: String(release.tag_name).replace(/^v(?=\d)/i, ""),
      versionCode: 0,
      apkUrl: asset.browser_download_url,
      size: Number(asset.size ?? 0),
      sha256: asset.digest?.startsWith("sha256:") ? asset.digest.slice(7) : undefined,
      signers: [],
      abis: assetAbi(asset.name) ? [assetAbi(asset.name)!] : [],
      minSdk: 1,
      targetSdk: 0,
      permissions: [],
      antiFeatures: [],
      whatsNew: release.body ? String(release.body).slice(0, 2000) : undefined,
      added: Date.parse(release.published_at ?? "") || 0,
      beta: !!release.prerelease,
    });
  }
  return out.slice(0, MAX_VERSIONS);
}

export function isCompatible(version: AppVersion, device: DeviceInfo): boolean {
  if (version.minSdk > device.sdkInt) return false;
  return !version.abis.length || version.abis.some((abi) => device.abis.includes(abi));
}

/**
 * Best version for this device. With `signers` (an installed app) only versions signed with
 * one of them qualify, because Android rejects an update signed by anyone else.
 */
export function bestVersion(versions: AppVersion[], device: DeviceInfo, signers?: string[]): AppVersion | null {
  const usable = versions.filter(
    (v) =>
      isCompatible(v, device) &&
      (!signers?.length || !v.signers.length || v.signers.some((s) => signers.includes(s)))
  );
  const stable = usable.filter((v) => !v.beta);
  const pool = stable.length ? stable : usable;
  if (!pool.length) return null;
  const abiRank = (v: AppVersion) => {
    const i = v.abis.length === 1 ? device.abis.indexOf(v.abis[0]) : -1;
    return i < 0 ? device.abis.length : i;
  };
  // Per-ABI splits of one release use different version codes, so prefer the device's ABI first.
  const newestName = pool.reduce((a, b) => (b.versionCode > a.versionCode ? b : a)).versionName;
  return pool
    .filter((v) => v.versionName === newestName)
    .sort((a, b) => abiRank(a) - abiRank(b) || b.versionCode - a.versionCode)[0];
}

/** Compares dotted version strings: 1 if a is newer, -1 if older, 0 if equal or unclear. */
export function compareVersionNames(a: string, b: string): number {
  const parts = (s: string) => (s.match(/\d+(\.\d+)*/)?.[0] ?? "").split(".").filter(Boolean).map(Number);
  const x = parts(a);
  const y = parts(b);
  if (!x.length || !y.length) return 0;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Accepts a repo URL as pasted, with or without ?fingerprint=. */
export function parseRepoUrl(input: string): { url: string; fingerprint?: string } | null {
  const match = input.trim().match(/^(https:\/\/[^\s?#]+)(?:\?([^\s#]*))?$/i);
  if (!match) return null;
  const url = match[1].replace(/\/(index-v[12]\.(json|jar)|entry\.(json|jar))$/i, "").replace(/\/+$/, "");
  const fp = match[2]?.match(/(?:^|&)fingerprint=([0-9a-fA-F]{64})(?:&|$)/)?.[1];
  return { url, fingerprint: fp?.toLowerCase() };
}

export function parseGitHubRepo(input: string): string | null {
  const match = input.trim().match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i);
  return match && !match[1].includes(".") ? `${match[1]}/${match[2]}` : null;
}

export function formatSize(bytes: number): string {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}
