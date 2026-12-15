import { Platform } from "react-native";
import { ApkManager } from "@/modules/apk-manager";
import type { DeviceInfo } from "./types";

export async function getDeviceInfo(): Promise<DeviceInfo> {
  if (ApkManager) return ApkManager.getDeviceInfo();
  return { sdkInt: Platform.OS === "android" ? Number(Platform.Version) : 35, abis: ["arm64-v8a", "armeabi-v7a"] };
}
