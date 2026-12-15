import { requireOptionalNativeModule } from "expo";
import type { DeviceInfo, InstalledApp } from "@/services/types";

export interface ApkInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  signers: string[];
  permissions: string[];
  sha256: string;
}

interface ApkManagerModule {
  getDeviceInfo(): Promise<DeviceInfo>;
  readSignedJar(uri: string, entry: string): Promise<{ content: string; fingerprint: string }>;
  splitIndex(uri: string, outDir: string, sha256: string): Promise<string[]>;
  getInstalledApps(includeSystem: boolean): Promise<InstalledApp[]>;
  getInstalledApp(packageName: string): Promise<InstalledApp | null>;
  inspectApk(uri: string): Promise<ApkInfo>;
  canInstall(): Promise<boolean>;
  openInstallPermission(): Promise<void>;
  install(uri: string, packageName: string): Promise<boolean>;
  resumeInstall(packageName: string): Promise<boolean>;
  uninstall(packageName: string): Promise<void>;
  launch(packageName: string): Promise<boolean>;
  openAppInfo(packageName: string): Promise<void>;
}

/** null in Expo Go, on web and on iOS. */
export const ApkManager = requireOptionalNativeModule<ApkManagerModule>("ApkManager");
