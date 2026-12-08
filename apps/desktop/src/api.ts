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

/** `global` 写入全局配置；`installOnly` 只下载，不写配置（ADR-0005）。 */
export type Scope = "global" | "installOnly";

export interface BasketItem {
  tool: string;
  version: string | null;
  edition: string | null;
  scope: Scope;
  sources: string[];
}

export interface Basket {
  schemaVersion: number;
  items: BasketItem[];
}

/** 草稿路径与归一后的清单；路径用于向用户说明选择保存在哪里。 */
export interface BasketDraft {
  path: string;
  basket: Basket;
}

/** 草稿读写失败时的结构化错误，`kind` 用于区分「损坏」与「读写失败」。 */
export interface BasketFailure {
  path: string;
  kind: "corrupt" | "io" | "invalid" | "path" | "error";
  message: string;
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

/** 读取清单草稿；文件不存在返回空清单，损坏则抛出 `BasketFailure` 且不改文件。 */
export async function loadBasket(): Promise<BasketDraft> {
  return invoke<BasketDraft>("load_basket");
}

/** 保存清单草稿（原子写入），返回磁盘上归一后的结果。 */
export async function saveBasket(basket: Basket): Promise<BasketDraft> {
  return invoke<BasketDraft>("save_basket", { basket });
}

export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** 命令层返回的结构化错误；无法识别时返回 null。 */
export function basketFailure(error: unknown): BasketFailure | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as Partial<BasketFailure>;
  if (typeof candidate.message !== "string" || typeof candidate.kind !== "string") return null;
  return {
    path: typeof candidate.path === "string" ? candidate.path : "",
    kind: candidate.kind as BasketFailure["kind"],
    message: candidate.message
  };
}

export function isMiseMissing(error: unknown): boolean {
  return /not found|not installed|找不到|未安装|未检测/i.test(errorText(error));
}
