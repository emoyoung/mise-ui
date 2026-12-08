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
  shimsDir: string | null;
  shell: string | null;
  shimsOnPath: boolean;
  activated: boolean;
  configFiles: string[];
  ignoredConfigFiles: string[];
  warnings: string[];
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

export interface OutdatedTool {
  name: string;
  requested: string | null;
  current: string | null;
  latest: string | null;
  bump: string | null;
  releaseUrl: string | null;
  source: ToolSource | null;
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

/**
 * 只读的更新检查。`mise outdated` 会访问 registry 网络端点，
 * 因此只允许由用户显式触发，不在页面加载时自动执行。
 */
export async function checkOutdated(): Promise<OutdatedTool[]> {
  return invoke<OutdatedTool[]>("check_outdated");
}

export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

export function isMiseMissing(error: unknown): boolean {
  return /not found|not installed|找不到|未安装|未检测/i.test(errorText(error));
}
