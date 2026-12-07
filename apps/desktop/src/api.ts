import { invoke } from "@tauri-apps/api/core";

export type InstallMethod = "winget" | "scoop" | "homebrew" | "standalone" | "unknown";

export interface MiseInfo {
  binaryPath: string;
  version: string;
  platform: string | null;
  installMethod: InstallMethod;
  selfUpdateAvailable: boolean;
  dataDir: string | null;
  configDir: string | null;
  cacheDir: string | null;
  shimsOnPath: boolean;
  activated: boolean;
  configFiles: string[];
}

export interface ToolSource {
  type: string;
  path: string;
}

export interface ToolVersion {
  version: string;
  requestedVersion: string | null;
  installPath: string | null;
  source: ToolSource | null;
  installed: boolean;
  active: boolean;
}

export interface ToolInstall {
  name: string;
  versions: ToolVersion[];
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function detectMise(): Promise<MiseInfo> {
  return invoke<MiseInfo>("detect_mise");
}

export async function listTools(): Promise<ToolInstall[]> {
  return invoke<ToolInstall[]>("list_tools");
}

export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

export function isMiseMissing(error: unknown): boolean {
  return /not found|not installed|找不到|未安装|未检测/i.test(errorText(error));
}
