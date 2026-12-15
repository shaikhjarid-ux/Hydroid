import { readKv, writeKv } from "./db";
import { createEmitter } from "./events";

export interface Settings {
  wifiOnly: boolean;
  deleteApkAfterInstall: boolean;
  /** Hours between background update checks, 0 = off. */
  updateCheckHours: number;
  /** Optional token, raises the GitHub API limit from 60 to 5000 requests an hour. */
  githubToken: string;
}

export const DEFAULT_SETTINGS: Settings = {
  wifiOnly: false,
  deleteApkAfterInstall: true,
  updateCheckHours: 12,
  githubToken: "",
};

export const settingsEvents = createEmitter();

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await readKv<Partial<Settings>>("settings", {})) };
}

export async function updateSettings(patch: Partial<Settings>) {
  await writeKv("settings", { ...(await getSettings()), ...patch });
  settingsEvents.emit();
}
