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
  /** 与 `RemoteVersion.edition` 同一规则派生（ADR-0016）；`null` = 无发行版前缀。 */
  edition: string | null;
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

/**
 * 可安装版本。`edition` 不是 mise 的字段，由 Rust 侧从版本字符串前缀解析（ADR-0016）；
 * `null` 表示没有发行版前缀，按工具默认发行版理解。
 */
export interface RemoteVersion {
  version: string;
  edition: string | null;
  /** 该版本对应的版本线请求（M11），例如 node `24.21.0` → `24`；无规则时为 null。 */
  lineRequest?: string | null;
  createdAt: string | null;
}

/** 工具更新检查结果（M11）。 */
export type UpdatePolicy = "latest" | "line" | "channel" | "exact";

export interface ToolUpdate {
  tool: string;
  current: string;
  target: string;
  requested: string;
  policy: UpdatePolicy;
  /** 精确 pin 可迁移到的版本线（例如 `24` / `temurin-25` / `3.9`）。 */
  lineRequest: string | null;
  releaseUrl: string | null;
  source: ToolSource | null;
}

/** 跨版本线候选：默认不选中，需用户明确选择（例如 Maven 3.9 → 3.10）。 */
export interface LineCandidate {
  tool: string;
  current: string;
  target: string;
  requested: string;
  currentLine: string;
  targetLine: string;
  releaseUrl: string | null;
  source: ToolSource | null;
}

export interface UpdateReport {
  items: ToolUpdate[];
  lineCandidates: LineCandidate[];
  warnings: string[];
}

export type UpgradeMode = "request" | "line" | "exact";

/** 前端选中的升级项；核心层会重新解析并校验 current / expectedTarget 未过期。 */
export interface UpgradeSelection {
  tool: string;
  mode: UpgradeMode;
  lineRequest?: string | null;
  current?: string | null;
  expectedTarget?: string | null;
}

export interface UpgradePlanItem {
  tool: string;
  current: string;
  target: string;
  requested: string;
  nextRequest: string | null;
  policy: UpdatePolicy;
  mode: UpgradeMode;
  lineRequest: string | null;
  args: string[];
  display: string;
  writesConfig: boolean;
  targetConfig: string | null;
}

export interface UpgradePlan {
  items: UpgradePlanItem[];
  writesConfig: number;
}

/** 写配置项在失败/取消后的配置状态（与 Rust `ConfigChangeState` 对应）。 */
export type ConfigChangeState = "written" | "restored" | "restoreFailed" | "notBackedUp";

/** 单个写配置项的备份/恢复报告，随 done 事件返回。 */
export interface ConfigChangeReport {
  tool: string;
  targetConfig: string | null;
  backupPath: string | null;
  state: ConfigChangeState;
  message: string | null;
}

/** 升级推送事件（Tauri `upgrade://batch`）。 */
export type UpgradeEvent =
  | {
      kind: "started";
      index: number;
      total: number;
      tool: string;
      current: string;
      target: string;
      command: string;
    }
  | { kind: "line"; index: number; stream: "stdout" | "stderr"; line: string; transient: boolean }
  | {
      kind: "finished";
      index: number;
      tool: string;
      current: string;
      target: string;
      status: InstallStatus;
      exitCode: number | null;
      durationMs: number;
    }
  | {
      kind: "done";
      cancelled: boolean;
      succeeded: number;
      failed: number;
      cancelledItems: number;
      skipped: number;
      configReports: ConfigChangeReport[];
    }
  | { kind: "failed"; message: string };

/** 被忽略的升级提示类型：同线补丁（`item`）或跨版本线候选（`line`）。 */
export type IgnoredUpdateKind = "item" | "line";

/**
 * 一条已忽略的升级提示。隐藏只在目标仍一致时成立（版本线候选还要求版本线一致）：
 * 出现新版本或新版本线后自动恢复提醒。
 */
export interface IgnoredUpdate {
  tool: string;
  kind: IgnoredUpdateKind;
  target: string;
  targetLine: string | null;
}

/** 工具更新设置（`config/updates.json`），默认开启启动检查。 */
export interface UpdateSettings {
  schemaVersion: number;
  checkOnStartup: boolean;
  ignoredUpdates: IgnoredUpdate[];
}

export interface UpdateSettingsView {
  path: string;
  settings: UpdateSettings;
  recovered: boolean;
}

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = {
  schemaVersion: 2,
  checkOnStartup: true,
  ignoredUpdates: []
};

/**
 * registry 里的一条工具（`mise registry --json`）。
 *
 * `short` 是可以直接交给 `mise` 的名字；`backends` / `bins` / `aliases` 只用于解释与搜索，
 * 界面不据此推断安装方式。
 */
export interface RegistryTool {
  short: string;
  description: string | null;
  backends: string[];
  bins: string[];
  aliases: string[];
}

/** 组合分类；`other` 兜住未来新增分类，不丢数据。 */
export type PresetCategory = "web" | "java" | "python" | "rust" | "other";

/** 组合里的一项：版本缺省表示交给 mise 解析 latest（与清单项同义）。 */
export interface PresetItem {
  tool: string;
  version: string | null;
  edition: string | null;
}

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory;
  summary: string;
  items: PresetItem[];
}

export interface PresetCatalog {
  schemaVersion: number;
  presets: Preset[];
}

/** 校验问题码；中文文案在 viewModel，核心层只给码与上下文。 */
export type PresetIssueKind =
  | "duplicateId"
  | "emptyPreset"
  | "emptyTool"
  | "versionHasSpace"
  | "editionWithoutVersion"
  | "duplicateItem"
  | "unknownTool";

export interface PresetIssue {
  presetId: string;
  itemIndex: number | null;
  kind: PresetIssueKind;
  detail: string;
}

export interface PresetCatalogDraft {
  catalog: PresetCatalog;
  issues: PresetIssue[];
}

/**
 * 安装方式证据的来源（M4-01）：路径命中包管理器目录、doctor 的安装方式字段、自更新可用性。
 *
 * 三类各自可解释，界面按 `kind` 分组展示，`detail` 是核心层观察到的事实原文。
 */
export type EvidenceKind = "path" | "doctor" | "selfUpdate";

export interface InstallEvidence {
  kind: EvidenceKind;
  detail: string;
}

/**
 * 安装方式检测结果：结论 + 证据链。
 *
 * `kind` 与 `MiseInfo.installMethod` 由同一个核心函数得出，不会互相矛盾；
 * 证据不足或冲突时 `kind = "unknown"`，界面不得据此猜更新命令（ADR-0006）。
 */
export interface InstallMethodReport {
  kind: InstallMethod;
  evidence: InstallEvidence[];
}

/**
 * shell 集成模式（M4-04）：四态，`unknown` 是独立出口。
 *
 * - `activated`：shell 钩子生效（`doctor.activated = true`）；
 * - `shimsOnly`：未激活，靠 shims 目录在 PATH 上工作；
 * - `neither`：两者都没有，mise 装的工具命令可能找不到；
 * - `unknown`：字段缺失或与 `paths` 矛盾，核心层不猜。
 */
export type ShellMode = "activated" | "shimsOnly" | "neither" | "unknown";

/** shell 证据来源：activate 状态 / shims 字段 / paths 对照 / shell 名。 */
export type ShellEvidenceKind = "activated" | "shimsOnPath" | "shimsPath" | "shellName";

export interface ShellEvidence {
  kind: ShellEvidenceKind;
  detail: string;
}

/**
 * shell 集成诊断结果（只读）。
 *
 * 与 `MiseInfo` 的 `activated` / `shimsOnPath`（缺省 `false`）不同，这里区分
 * 「观察到 false」与「字段缺失」，缺失时不判定模式。**不写任何 shell profile**。
 */
export interface ShellIntegrationReport {
  shell: string | null;
  mode: ShellMode;
  evidence: ShellEvidence[];
}

/** 安装还是更新；两者共用同一套计划/确认/执行语义。 */
export type LifecycleAction = "install" | "update";

/**
 * 执行策略（ADR-0006 / ADR-0029）。`manual` = 没有可执行命令，界面只给说明。
 * 中文标签在 `viewModel.ts`，核心层只给枚举。
 */
export type LifecycleStrategy = "selfUpdate" | "winget" | "scoop" | "homebrew" | "manual";

/** 是否需要提权；`maybe` = 由系统或安装器决定，不能承诺「一定不弹 UAC」。 */
export type LifecycleElevation = "none" | "maybe" | "unknown";

/**
 * 安装/更新计划：只描述「跑什么、改什么、有什么风险」，本身不执行（ADR-0018）。
 *
 * `available = false` 时 `display` 通常为空——**空就是不给命令**，
 * 避免用户去跑一条本机跑不通的命令（ADR-0029）。
 */
export interface LifecyclePlan {
  action: LifecycleAction;
  strategy: LifecycleStrategy;
  /** 程序名（`winget` / `scoop` / `brew` / `mise`）；手动策略为 null。 */
  program: string | null;
  /** 探测到的绝对路径；null = 不在 PATH。 */
  programPath: string | null;
  args: string[];
  display: string;
  available: boolean;
  blockedReason: string | null;
  effects: string[];
  elevation: LifecycleElevation;
  elevationNote: string;
  /** 安装是否可能改 PATH（WinGet 会加用户 PATH）。 */
  modifiesPath: boolean;
  rollback: string;
  risks: string[];
  docUrl: string;
  manualNote: string | null;
  currentVersion: string | null;
  /** 当前进程使用 MISE_UI_MISE_BIN（仅调试）：检测不看 PATH，文案必须避免误导。 */
  debugOverride: boolean;
}

export type LifecycleStatus = "succeeded" | "failed" | "cancelled";

/** 执行结果：退出码、输出尾部、用时，以及执行前后重新检测到的版本。 */
export interface LifecycleOutcome {
  status: LifecycleStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  /** 执行后是否检测到 mise；安装后 PATH 未刷新时为 false。 */
  detected: boolean;
  versionBefore: string | null;
  versionAfter: string | null;
}

export interface LifecycleResult {
  plan: LifecyclePlan;
  outcome: LifecycleOutcome;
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

/**
 * 首启状态：只记录「引导是否看过」，不代表 mise 是否安装。
 *
 * `recovered` 为真表示状态文件损坏、已按首次启动处理，原文件未被修改（ADR-0020）。
 */
export interface UiState {
  schemaVersion: number;
  onboardingDone: boolean;
}

export interface UiStateDraft {
  path: string;
  state: UiState;
  recovered: boolean;
}

/** 草稿读写失败时的结构化错误，`kind` 用于区分「损坏」与「读写失败」。 */
export interface BasketFailure {
  path: string;
  kind: "corrupt" | "io" | "invalid" | "path" | "error";
  message: string;
}

/**
 * 一条操作历史（M4-05）：本应用自己发起的安装动作，存应用数据目录的 `history.sqlite3`。
 *
 * `at` 是 RFC3339 UTC；未指定版本/发行版时如实为 `null`，不补 latest。
 * `outcome` 与 `InstallStatus` 同值：取消不是失败（ADR-0019）。
 */
export interface HistoryEvent {
  at: string;
  /** `install`（单项）、`batch`（批量中的一项）或 `upgrade`（工具升级）。 */
  kind: string;
  tool: string | null;
  version: string | null;
  edition: string | null;
  scope: Scope | null;
  outcome: InstallStatus | null;
  exitCode: number | null;
  /** 失败时保留的一行原因；成功与取消为空。 */
  message: string | null;
}

/** 最近若干条 + 总条数 + 库文件路径。 */
export interface HistoryView {
  path: string;
  total: number;
  events: HistoryEvent[];
}

/** 导出结果：Markdown 落点与条数（不导出数据库文件本身）。 */
export interface HistoryExport {
  path: string;
  count: number;
}

/** 历史不可用的结构化错误；`kind = corrupt` 时库已损坏且**未被改写**。 */
export interface HistoryFailure {
  path: string;
  kind: "corrupt" | "io" | "path" | "error";
  message: string;
}

/**
 * 预检结论。`verify` = 离线无法给出确定答案（发行版对不上、目标版本回退、未指定版本），
 * 必须由用户确认，不能塞进 `new`/`upgrade` 里假装确定（ADR-0017）。
 */
export type PreflightKind = "reuse" | "new" | "upgrade" | "verify";

export type PreflightReason =
  | "alreadyInstalled"
  | "toolNotInstalled"
  | "presentButNotDownloaded"
  | "otherVersionInstalled"
  | "versionRegression"
  | "editionDiffers"
  | "editionUnknown"
  | "versionUnspecified"
  | "versionLine";

/** 单个清单项的预检结果；`relatedVersion` 是与判定直接相关的已装版本。 */
export interface PreflightItem {
  tool: string;
  version: string | null;
  edition: string | null;
  scope: Scope;
  kind: PreflightKind;
  reason: PreflightReason;
  installedVersions: string[];
  relatedVersion: string | null;
  /** 仅供展示的命令文本；执行属于 M2-04，界面不执行任何 mise 命令。 */
  command: string;
}

export interface PreflightSummary {
  total: number;
  reuse: number;
  new: number;
  upgrade: number;
  verify: number;
  /** 会写入全局配置的项数（`scope = global`）。 */
  configWrites: number;
}

export interface PreflightReport {
  items: PreflightItem[];
  summary: PreflightSummary;
}

/**
 * 执行计划：只描述「将跑什么、会改哪里」，本身不执行（ADR-0018）。
 * `requiresConfirmation` 为真时，核心层会拒绝 `confirmed = false` 的执行请求。
 */
export interface InstallPlan {
  tool: string;
  version: string | null;
  edition: string | null;
  scope: Scope;
  spec: string;
  args: string[];
  /** 版本线安装的前置命令（M11）：先 `mise install` 再执行 `args`；普通安装为空。 */
  prepareArgs?: string[];
  display: string;
  writesConfig: boolean;
  /** 全局范围的目标配置文件；仅安装时为 null。 */
  targetConfig: string | null;
  preflight: PreflightItem;
  requiresConfirmation: boolean;
  /** 会把版本线请求改为精确版本时的提醒（设为默认时可能出现）。 */
  configNote?: string | null;
}

export type InstallStatus = "succeeded" | "failed" | "cancelled";

export interface InstallOutcome {
  status: InstallStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface InstallResult {
  plan: InstallPlan;
  outcome: InstallOutcome;
}

/** 批量计划：逐项计划 + 汇总；确认前只读。 */
export interface BatchPlan {
  plans: InstallPlan[];
  summary: PreflightSummary;
  requiresConfirmation: number;
  downloads: number;
  configWrites: number;
}

/**
 * 批量执行的推送事件（Tauri 事件 `install://batch`）。
 * 顺序固定：started → line* → finished，整批结束时 done；无法开始时只发 failed。
 */
export type BatchEvent =
  | { kind: "started"; index: number; total: number; spec: string; command: string }
  | { kind: "line"; index: number; stream: "stdout" | "stderr"; line: string; transient: boolean }
  | {
      kind: "finished";
      index: number;
      spec: string;
      status: InstallStatus;
      exitCode: number | null;
      durationMs: number;
    }
  | {
      kind: "done";
      cancelled: boolean;
      succeeded: number;
      failed: number;
      cancelledItems: number;
      skipped: number;
    }
  | { kind: "failed"; message: string };

/**
 * 项目扫描（M5-01）：`mise.toml` / `.tool-versions` 的来源文件。
 * 核心层只读这两个文件，不写、不调用 mise 子命令（ADR-0007 / ADR-0023）。
 */
export type ProjectSourceKind = "miseToml" | "toolVersions";

/** `unknown` = 原值不是可读的版本字符串（数组、布尔、无 version 的内联表等），必须如实展示。 */
export type ProjectRequestState = "known" | "unknown";

export interface ProjectRequest {
  tool: string;
  version: string | null;
  raw: string;
  source: ProjectSourceKind;
  state: ProjectRequestState;
  note: string | null;
}

export interface ProjectFile {
  path: string;
  kind: ProjectSourceKind;
}

/**
 * 「项目请求 vs 当前激活」四态：已满足 / 有差异 / 未安装 / 不确定。
 * `unknown` 承载离线无法判断的情况（别名、发行版对不上、值不可解析），不并进其它三态。
 */
export type ProjectDiffState = "satisfied" | "mismatch" | "missing" | "unknown";

export type ProjectDiffReason =
  | "activeVersionMatches"
  | "otherVersionActive"
  | "notActivated"
  | "notInstalled"
  | "notDownloaded"
  | "editionDiffers"
  | "unsupportedValue"
  | "versionAlias";

export interface ProjectDiff {
  tool: string;
  requestedVersion: string | null;
  requestRaw: string;
  source: ProjectSourceKind;
  activeVersion: string | null;
  installedVersions: string[];
  state: ProjectDiffState;
  reason: ProjectDiffReason;
  /** 供复制的建议命令（`mise use <tool>@<version>`）；不执行，版本不可解析时为 null。 */
  command: string | null;
}

export interface ProjectSummary {
  total: number;
  satisfied: number;
  mismatch: number;
  missing: number;
  unknown: number;
}

export interface ProjectScan {
  root: string;
  files: ProjectFile[];
  requests: ProjectRequest[];
  diffs: ProjectDiff[];
  summary: ProjectSummary;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function detectMise(): Promise<MiseInfo> {
  return invoke<MiseInfo>("detect_mise");
}

/**
 * 安装方式检测（只读）：结论 + 证据链。
 *
 * 会多跑一次 `mise doctor --json`（本机约 0.4s），不调用 winget/scoop/brew、不联网；
 * 只在诊断页挂载时调用，不在应用启动时批量预取。
 */
export async function detectInstallMethod(): Promise<InstallMethodReport> {
  return invoke<InstallMethodReport>("detect_install_method");
}

/** 把 shims 加入用户 PATH 的结果；`changed=false` 表示原本就在 PATH 里。 */
export interface ShimsPathOutcome {
  shims: string;
  changed: boolean;
}

/**
 * 把 mise 的 shims 目录加入**用户级** PATH（M7-29）。
 * 只影响之后新开的终端；不改系统 PATH，也不写 shell profile。
 */
export async function appendShimsToPath(): Promise<ShimsPathOutcome> {
  return invoke<ShimsPathOutcome>("append_shims_to_path");
}

/** 同步到用户环境的结果；`pathChanged` / `dataChanged` 表示这次真的写了什么。 */
export interface EnvSyncOutcome {
  binDir: string;
  dataDir: string | null;
  configDir: string | null;
  pathChanged: boolean;
  dataChanged: boolean;
  configChanged: boolean;
  /** 旧配置被复制到新目录时的来源路径。 */
  configCopied: string | null;
}

/**
 * 把应用正在使用的 mise 位置与数据目录写入**用户级**环境变量（M7-30）。
 * 终端与应用看到同一份数据后，PowerShell 的 `mise list` 才不会 `(missing)`，
 * cmd 也能找到 mise。只写 HKCU，不改系统环境；已打开的终端仍需新开。
 */
export async function syncUserEnvironment(): Promise<EnvSyncOutcome> {
  return invoke<EnvSyncOutcome>("sync_user_environment");
}

/**
 * shell 集成诊断（只读）：模式 + 证据链。
 *
 * 只读一次 `mise doctor --json`，不调用 `mise activate`、不写 profile、不联网；
 * 只在诊断页挂载时调用，失败由页面提供重试。
 */
export async function detectShellIntegration(): Promise<ShellIntegrationReport> {
  return invoke<ShellIntegrationReport>("detect_shell_integration");
}

export async function listTools(): Promise<ToolInstall[]> {
  return invoke<ToolInstall[]>("list_tools");
}

/**
 * 旧版只读更新检查（`mise outdated --json`），保留兼容；新界面使用 `checkToolUpdates`。
 */
export async function checkOutdated(): Promise<OutdatedTool[]> {
  return invoke<OutdatedTool[]>("check_outdated");
}

/**
 * 工具更新检查（M11）：默认升级项 + 跨版本线候选 + 非致命提示。
 *
 * 会访问网络；启动检查受 `updates.json` 开关控制，手动检查由用户点击触发。
 */
export async function checkToolUpdates(): Promise<UpdateReport> {
  return invoke<UpdateReport>("check_tool_updates");
}

export function getUpdateSettings(): Promise<UpdateSettingsView> {
  return invoke<UpdateSettingsView>("get_update_settings");
}

export function saveUpdateSettings(settings: UpdateSettings): Promise<UpdateSettingsView> {
  return invoke<UpdateSettingsView>("save_update_settings", { settings });
}

/** 忽略一组当前目标的升级提示；目标变化后会再次提醒。 */
export function ignoreToolUpdates(entries: IgnoredUpdate[]): Promise<UpdateSettingsView> {
  return invoke<UpdateSettingsView>("ignore_tool_updates", { entries });
}

/** 恢复所有已忽略的升级提示。 */
export function clearIgnoredToolUpdates(): Promise<UpdateSettingsView> {
  return invoke<UpdateSettingsView>("clear_ignored_tool_updates");
}

/** 生成升级计划（只读）：核心层重新读快照并解析目标。 */
export async function planUpgrade(selections: UpgradeSelection[]): Promise<UpgradePlan> {
  return invoke<UpgradePlan>("plan_upgrade", { selections });
}

/** 启动一键升级：立即返回，进度通过 `upgrade://batch` 事件推送。 */
export async function startUpgrade(selections: UpgradeSelection[], confirmed: boolean): Promise<void> {
  return invoke<void>("start_upgrade", { selections, confirmed });
}

export async function cancelUpgrade(): Promise<boolean> {
  return invoke<boolean>("cancel_upgrade");
}

/**
 * 按需读取可安装版本（`mise ls-remote --json <tool>`）。
 * 会访问远端且没有缓存，只能由用户在工具详情里显式触发（ADR-0016）。
 */
export async function listRemoteVersions(tool: string): Promise<RemoteVersion[]> {
  return invoke<RemoteVersion[]>("list_remote_versions", { tool });
}

/**
 * 读取 registry 快照（`mise registry --json`），用于首启挑工具。
 *
 * 只读；结果可能上千条，只在用户进入挑选步骤时调用一次，不在启动时自动请求。
 */
export async function listRegistry(): Promise<RegistryTool[]> {
  return invoke<RegistryTool[]>("list_registry");
}

/**
 * 读取推荐组合与结构校验结果（M3-01）。
 *
 * 内嵌数据，不发网络请求；版本可用性不在这里判断，交给加入清单后的预检。
 */
export async function listPresets(): Promise<PresetCatalogDraft> {
  return invoke<PresetCatalogDraft>("list_presets");
}

/** 读取首启状态；文件不存在或损坏都返回「未完成」，不阻塞应用。 */
export async function loadUiState(): Promise<UiStateDraft> {
  return invoke<UiStateDraft>("load_ui_state");
}

/** 记录「已看过引导」；只写应用数据目录下的 ui-state.json。 */
export async function markOnboardingDone(): Promise<UiStateDraft> {
  return invoke<UiStateDraft>("mark_onboarding_done");
}

/** 读取清单草稿；文件不存在返回空清单，损坏则抛出 `BasketFailure` 且不改文件。 */
export async function loadBasket(): Promise<BasketDraft> {
  return invoke<BasketDraft>("load_basket");
}

/** 保存清单草稿（原子写入），返回磁盘上归一后的结果。 */
export async function saveBasket(basket: Basket): Promise<BasketDraft> {
  return invoke<BasketDraft>("save_basket", { basket });
}

/**
 * 预检（只读、离线）：把清单与工具快照交给核心层分类，返回复用 / 新装 / 升级 / 需确认。
 *
 * 快照用已加载的 `mise ls` 结果显式传入，命令本身不调用任何 mise 子命令，
 * 因此不会触发网络请求，也不写配置（ADR-0017）。
 */
export async function preflightBasket(basket: Basket, tools: ToolInstall[]): Promise<PreflightReport> {
  return invoke<PreflightReport>("preflight_basket", { basket, tools });
}

/** 生成安装计划（只读）：读一次 doctor 与 `mise ls`，返回命令、范围与目标配置文件。 */
export async function planInstall(item: BasketItem): Promise<InstallPlan> {
  return invoke<InstallPlan>("plan_install", { item });
}

/**
 * 执行单个清单项。核心层执行前会重新读快照并重算预检；
 * 「需确认」的项必须传 `confirmed = true`，否则被拒绝。
 */
export async function installItem(item: BasketItem, confirmed = true): Promise<InstallResult> {
  return invoke<InstallResult>("install_item", { item, confirmed });
}

/** 批量计划（只读）：逐项命令 + 项数 / 需确认数 / 写配置次数。 */
export async function planBatch(items: BasketItem[]): Promise<BatchPlan> {
  return invoke<BatchPlan>("plan_batch", { items });
}

/** 启动批量安装：立即返回，进度与日志通过 Tauri 事件推送。 */
export async function startBatch(items: BasketItem[], confirmed: boolean): Promise<void> {
  return invoke<void>("start_batch", { items, confirmed });
}

/** 取消当前批次：核心层会终止整棵进程树，剩余项标为未执行。 */
export async function cancelBatch(): Promise<boolean> {
  return invoke<boolean>("cancel_batch");
}

/**
 * 项目扫描（只读）：从给定目录向上找项目根，解析 `mise.toml` / `.tool-versions`，
 * 与传入的 `mise ls` 快照对照。命令不调用 mise、不写文件；找不到配置时返回 null。
 */
export async function scanProject(path: string, tools: ToolInstall[]): Promise<ProjectScan | null> {
  return invoke<ProjectScan | null>("scan_project", { path, tools });
}

/**
 * 操作历史（M4-05）：最近 `limit` 条 + 总条数 + 库路径。
 *
 * 只读本机 SQLite；库损坏时抛出 `HistoryFailure`，且原文件未被改写（ADR-0012）。
 * 记录写入由命令层负责（单项安装返回后、批量每项 `finished`），这里只读。
 */
export async function listHistory(limit = 20): Promise<HistoryView> {
  return invoke<HistoryView>("list_history", { limit });
}

/** 清空操作历史（界面负责二次确认）；只删记录，不删库文件。 */
export async function clearHistory(): Promise<HistoryView> {
  return invoke<HistoryView>("clear_history");
}

/** 导出为 Markdown，固定落在应用数据目录并返回路径；不弹系统对话框。 */
export async function exportHistory(): Promise<HistoryExport> {
  return invoke<HistoryExport>("export_history");
}

/**
 * mise 安装计划（M4-02，只读）：探测 `winget` 是否在 PATH，按平台给出命令与影响说明。
 *
 * 只在「检测不到 mise」时调用；已装 mise 时不得调用，也不得出现安装入口（ADR-0020）。
 * 探测结果按需触发，不在应用启动时跑。
 */
export async function planMiseInstall(platform: string): Promise<LifecyclePlan> {
  return invoke<LifecyclePlan>("plan_mise_install", { platform });
}

/**
 * mise 更新计划（M4-03，只读）：按安装方式分派，并探测包管理器是否在 PATH。
 *
 * 会跑一次 `mise doctor --json`（约 0.4s）读安装方式与自更新标志；
 * 只在用户点击时调用，不在页面加载时执行。
 */
export async function planMiseUpdate(): Promise<LifecyclePlan> {
  return invoke<LifecyclePlan>("plan_mise_update");
}

/**
 * 执行安装/更新：命令层会**自己重新出计划**再执行，不接受前端传来的命令文本。
 * `confirmed = false` 会被核心层拒绝（计划先行）。
 */
export async function executeLifecycle(
  action: LifecycleAction,
  platform: string,
  confirmed: boolean
): Promise<LifecycleResult> {
  return invoke<LifecycleResult>("execute_lifecycle", { action, platform, confirmed });
}

/** 取消当前安装/更新：核心层终止整棵进程树；没有任务时返回 false。 */
export async function cancelLifecycle(): Promise<boolean> {
  return invoke<boolean>("cancel_lifecycle");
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

/** 命令层返回的历史错误；无法识别时返回 null。 */
export function historyFailure(error: unknown): HistoryFailure | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as Partial<HistoryFailure>;
  if (typeof candidate.message !== "string" || typeof candidate.kind !== "string") return null;
  return {
    path: typeof candidate.path === "string" ? candidate.path : "",
    kind: candidate.kind as HistoryFailure["kind"],
    message: candidate.message
  };
}

export function isMiseMissing(error: unknown): boolean {
  return /not found|not installed|找不到|未安装|未检测/i.test(errorText(error));
}

/** 一键安装 mise 的计划（M6-03 / ADR-0034）。 */
export interface MiseDownloadPlan {
  version: string;
  asset: { name: string; url: string; sha256: string; bytes: number };
  /** 实际使用的下载通道：官方 CDN 或 GitHub Release。 */
  source: "cdn" | "github";
  installRoot: string;
  binDir: string;
  exePath: string;
  /** 目标位置已有 mise.exe：此时执行会被拒绝，界面必须显示原因。 */
  alreadyInstalled: boolean;
  pathContainsBin: boolean;
  currentPath: string;
  /** mise 默认数据目录；未自定义时展示给用户看。 */
  defaultDataDir: string;
  /** mise 默认配置目录；未自定义时展示给用户看。 */
  defaultConfigDir: string;
}

/** 一键安装的推送事件（Tauri 事件 `mise-install://progress`）。 */
export type MiseInstallEvent =
  | { phase: "download"; received: number; total: number }
  | { phase: "extract" }
  | { phase: "path" }
  | {
      phase: "done";
      result: {
        version: string;
        exePath: string;
        binDir: string;
        pathChanged: boolean;
        dataDir: string | null;
        dataChanged: boolean;
        shimsChanged: boolean;
        configDir: string | null;
        configChanged: boolean;
        configCopied: string | null;
      };
    }
  | { phase: "failed"; message: string };

/**
 * `installRoot` 是一次性的覆盖；null / 省略时用已保存的位置，再退回平台默认。
 * 只有用户在向导里显式填过才传，避免把默认路径固化进配置。
 */
export function planMiseDownload(installRoot?: string | null): Promise<MiseDownloadPlan> {
  return invoke<MiseDownloadPlan>("plan_mise_download", { installRoot: installRoot ?? null });
}

export function installMiseFromGithub(
  confirmed: boolean,
  installRoot?: string | null,
  dataDir?: string | null,
  configDir?: string | null
): Promise<void> {
  return invoke<void>("install_mise_from_github", {
    confirmed,
    installRoot: installRoot ?? null,
    dataDir: dataDir ?? null,
    configDir: configDir ?? null
  });
}


// ---------------------------------------------------------------------------
// 网络配置（M8-01）
// ---------------------------------------------------------------------------

export type ProxyMode = "system" | "none" | "custom";
export type SourceMode = "direct" | "mirror";
export type OverrideMode = "inherit" | "direct" | "mirror" | "custom";

export interface ProxyConfig {
  mode: ProxyMode;
  /** `http://` 或 `https://`；不支持 socks。 */
  url: string;
  noProxy: string;
}

export interface SourceConfig {
  mode: SourceMode;
  /** 第三方 GitHub 加速前缀；空串表示不使用。 */
  githubPrefix: string;
}

export interface ToolOverride {
  mode: OverrideMode;
  url: string;
}

export interface NetworkConfig {
  schemaVersion: number;
  proxy: ProxyConfig;
  source: SourceConfig;
  /** 键是工具 id（node / go / python / rust / github），未出现即跟随全局。 */
  overrides: Record<string, ToolOverride>;
}

export interface SourceRow {
  id: string;
  label: string;
  mechanism: string;
  /** 是否支持镜像；false 时界面只显示「仅代理」。 */
  supported: boolean;
  effective: string;
  url: string | null;
  note: string;
}

export interface NetworkView {
  config: NetworkConfig;
  rows: SourceRow[];
  /** `network.json` 的完整路径，界面要说明「设置存在哪里」。 */
  path: string;
  /** 文件损坏后按默认值恢复；界面必须提示，不能假装没发生。 */
  recovered: boolean;
}

export interface ProbeResult {
  id: string;
  label: string;
  url: string;
  group: "current" | "mirror";
  ok: boolean;
  status: number | null;
  ms: number;
  error: string | null;
}

export const EMPTY_NETWORK_CONFIG: NetworkConfig = {
  schemaVersion: 1,
  proxy: { mode: "system", url: "", noProxy: "localhost,127.0.0.1,::1" },
  source: { mode: "direct", githubPrefix: "" },
  overrides: {}
};

export function getNetworkConfig(): Promise<NetworkView> {
  return invoke<NetworkView>("get_network_config");
}

/** 只算不存：用于「改选项时实时看每个工具会走哪个源」。 */
export function previewNetwork(config: NetworkConfig): Promise<SourceRow[]> {
  return invoke<SourceRow[]>("preview_network", { config });
}

export function saveNetworkConfig(config: NetworkConfig): Promise<NetworkView> {
  return invoke<NetworkView>("save_network_config", { config });
}

/** 连通性探测：会访问网络，只能由用户点击触发。 */
export function probeNetwork(config: NetworkConfig): Promise<ProbeResult[]> {
  return invoke<ProbeResult[]>("probe_network", { config });
}

// ---------------------------------------------------------------------------
// 卸载（M9-01）
// ---------------------------------------------------------------------------

export interface UninstallPlan {
  tool: string;
  /** `null` = 卸载该工具的全部已安装版本。 */
  version: string | null;
  spec: string;
  args: string[];
  display: string;
  /** 将删除的安装目录（来自快照，仅用于展示）。 */
  installPaths: string[];
  /** 是否包含当前默认版本。 */
  active: boolean;
  /** 声明了该版本的全局配置文件；`null` = 全局配置没有声明。 */
  globalConfig: string | null;
  canRemoveConfig: boolean;
  removeConfig: boolean;
  configArgs: string[] | null;
  configDisplay: string | null;
  /** 配置里写的原始请求（`22` / `latest`），`unuse` 按它匹配。 */
  requestedVersion: string | null;
  /** 仍请求该版本的其他配置（项目、config.override.toml 等）：只提示，不改。 */
  otherSources: string[];
}

export interface UninstallOutcome {
  status: "succeeded" | "failed";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface UninstallResult {
  plan: UninstallPlan;
  outcome: UninstallOutcome;
  configOutcome: UninstallOutcome | null;
}

export function planUninstall(
  tool: string,
  version: string | null,
  removeConfig: boolean
): Promise<UninstallPlan> {
  return invoke<UninstallPlan>("plan_uninstall", { tool, version, removeConfig });
}

export function executeUninstall(plan: UninstallPlan, confirmed: boolean): Promise<UninstallResult> {
  return invoke<UninstallResult>("execute_uninstall", { plan, confirmed });
}


// ---------------------------------------------------------------------------
// 位置：应用数据与 mise 目录（M10）
// ---------------------------------------------------------------------------

export interface MiseLocation {
  schemaVersion: number;
  /** 一键安装的解压根；空 = 平台默认。 */
  installRoot: string;
  /** 工具与下载数据目录（MISE_DATA_DIR）；空 = 跟随 mise 自身。 */
  dataDir: string;
  /** 全局配置目录（MISE_CONFIG_DIR，config.toml 所在）；空 = 跟随 mise 自身。 */
  configDir: string;
}

export interface Migration {
  from: string;
  to: string;
}

export interface SettingsView {
  location: MiseLocation;
  locationPath: string;
  /** 本应用的数据根；配置文件在 config/，运行记录在 state/。 */
  dataRoot: string;
  configDir: string;
  stateDir: string;
  /** 老版本文件刚被搬进子目录的记录（通常为空）。 */
  migrations: Migration[];
  /** 迁移失败的文件：界面必须提示。 */
  migrationFailures: string[];
  /** mise.json 损坏后按默认值恢复。 */
  recovered: boolean;
  /** 平台默认解压根，作为输入框占位；空 = 当前平台不支持一键安装。 */
  defaultInstallRoot: string;
  /** mise 默认数据目录。 */
  defaultDataDir: string;
  /** mise 默认配置目录。 */
  defaultMiseConfigDir: string;
}

export const EMPTY_MISE_LOCATION: MiseLocation = {
  schemaVersion: 1,
  installRoot: "",
  dataDir: "",
  configDir: ""
};

export function getSettings(): Promise<SettingsView> {
  return invoke<SettingsView>("get_settings");
}

export function saveMiseLocation(location: MiseLocation): Promise<SettingsView> {
  return invoke<SettingsView>("save_mise_location", { location });
}

/** 在文件管理器里打开一个已存在的绝对路径。 */
export function revealPath(path: string): Promise<void> {
  return invoke<void>("reveal_path", { path });
}
