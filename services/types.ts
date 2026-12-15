export type SourceKind = "fdroid" | "github";

export interface RepoSource {
  id: string;
  name: string;
  /** F-Droid repo base URL, no trailing slash. */
  url: string;
  kind: SourceKind;
  enabled: boolean;
  builtIn: boolean;
  /** SHA-256 of the index signing certificate, lowercase hex. */
  fingerprint?: string;
  lastSynced?: number;
  indexTimestamp?: number;
  appCount?: number;
  error?: string;
}

export interface AppVersion {
  versionName: string;
  /** 0 when the source does not publish it (GitHub releases). */
  versionCode: number;
  apkUrl: string;
  size: number;
  sha256?: string;
  signers: string[];
  abis: string[];
  minSdk: number;
  targetSdk: number;
  permissions: string[];
  antiFeatures: string[];
  whatsNew?: string;
  added: number;
  beta?: boolean;
}

export interface AppInfo {
  /** Android package name, or "gh:owner/repo" when the package name is not known yet. */
  id: string;
  name: string;
  summary: string;
  description?: string;
  iconUrl?: string;
  version: string;
  apkUrl: string;
  /** Source id: "fdroid", "izzy", "github" or a custom repo id. */
  sourceRepo: string;
  category: string;
  categories: string[];
  author?: string;
  license?: string;
  sourceCode?: string;
  website?: string;
  screenshots: string[];
  added: number;
  updated: number;
  versions: AppVersion[];
}

export interface DeviceInfo {
  sdkInt: number;
  /** Preferred ABI first. */
  abis: string[];
}

export interface InstalledApp {
  packageName: string;
  label: string;
  versionName: string;
  versionCode: number;
  signers: string[];
  installer?: string | null;
  updateOwner?: string | null;
  isSystem: boolean;
  enabled: boolean;
  iconUri?: string | null;
  permissions: string[];
}

export interface UpdateInfo {
  installed: InstalledApp;
  app: AppInfo;
  version: AppVersion;
  newPermissions: string[];
}

export type DownloadStatus =
  | "queued"
  | "downloading"
  | "paused"
  | "verifying"
  | "installing"
  | "installed"
  | "failed"
  | "cancelled";

export interface DownloadTask {
  id: string;
  name: string;
  iconUrl?: string;
  sourceRepo: string;
  version: AppVersion;
  status: DownloadStatus;
  progress: number;
  error?: string;
  fileUri?: string;
  /** Read from the APK; differs from id for GitHub apps. */
  packageName?: string;
}
