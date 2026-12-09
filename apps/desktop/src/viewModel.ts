// 只读页面里与渲染无关的纯逻辑，单独放这里以便用 node:test 直接跑（无需 DOM）。
import type {
  Basket,
  BasketItem,
  BatchEvent,
  BatchPlan,
  EvidenceKind,
  HistoryEvent,
  InstallMethod,
  InstallMethodReport,
  InstallOutcome,
  InstallPlan,
  InstallStatus,
  LifecycleAction,
  LifecycleElevation,
  LifecycleOutcome,
  LifecyclePlan,
  LifecycleStatus,
  LifecycleStrategy,
  PreflightItem,
  PreflightKind,
  PreflightReport,
  Preset,
  PresetCategory,
  PresetIssue,
  PresetIssueKind,
  ProjectDiff,
  ProjectDiffState,
  ProjectRequest,
  ProjectScan,
  ProjectSourceKind,
  RegistryTool,
  RemoteVersion,
  Scope,
  ShellEvidenceKind,
  ShellIntegrationReport,
  ShellMode,
  ToolInstall,
  ToolVersion
} from "./api";

export const METHOD_LABEL: Record<InstallMethod, string> = {
  winget: "WinGet",
  scoop: "Scoop",
  homebrew: "Homebrew",
  standalone: "独立安装",
  unknown: "不确定"
};

/** 安装方式决定更新路径；不确定时不猜测命令。 */
export function methodNote(method: InstallMethod, selfUpdateAvailable: boolean): string {
  if (method === "winget") return "由 WinGet 管理；更新由 WinGet 完成，不使用 mise self-update。";
  if (method === "scoop") return "由 Scoop 管理；更新由 Scoop 完成。";
  if (method === "homebrew") return "由 Homebrew 管理；更新由 Homebrew 完成。";
  if (selfUpdateAvailable) return "独立安装；允许 mise self-update，更新入口在诊断页「更新 mise 本身」。";
  return "未识别安装方式；只展示只读信息，不猜测更新命令。";
}

export function shellSummary(activated: boolean, shimsOnPath: boolean): string {
  if (activated) return "activate 已启用";
  if (shimsOnPath) return "Shims 模式";
  return "未激活";
}

// ---------------------------------------------------------------------------
// shell 集成诊断（M4-04）
//
// 四态判定与证据在 Rust（`crates/mise-core/src/shell_integration.rs`，ADR-0027）。
// 这里只负责：状态用词、一句结论、证据标签、手动修复说明。
// **界面不执行 `mise activate`、不写任何 shell profile**，修复命令只以文本出现。
// ---------------------------------------------------------------------------

export const SHELL_MODE_LABEL: Record<ShellMode, string> = {
  activated: "activate 已启用",
  shimsOnly: "Shims 模式",
  neither: "未激活",
  unknown: "无法判定"
};

/** 徽标文本：比标题短，放在卡片右上角。 */
export const SHELL_MODE_PILL: Record<ShellMode, string> = {
  activated: "已生效",
  shimsOnly: "仅 shims",
  neither: "未生效",
  unknown: "信息不足"
};

/** 语气：已生效是成功色；未生效要提醒；`unknown` 保持中性（红色留给错误）。 */
export const SHELL_MODE_TONE: Record<ShellMode, string> = {
  activated: "green",
  shimsOnly: "accent",
  neither: "amber",
  unknown: "out"
};

/**
 * 一句结论：说清「这意味着什么」，而不只是给一个状态词。
 *
 * `activated` 是 shell 钩子；`shimsOnly` 是退路；`neither` 才会真的找不到命令；
 * `unknown` 说明缺什么，不假装知道。
 */
export function shellModeNote(mode: ShellMode, shell: string | null): string {
  const target = shell ? `${shell} ` : "当前 shell ";
  switch (mode) {
    case "activated":
      return `doctor 检测到 activate 钩子已生效：${target}里 mise 会自己调整 PATH，mise 装的工具命令直接可用。`;
    case "shimsOnly":
      return "没有检测到 activate 钩子；命令靠 shims 目录在 PATH 上转发（shims 只代理 mise 装的工具，不改变其它 PATH 顺序）。";
    case "neither":
      return "既没有 activate 钩子，shims 目录也不在 PATH：mise 装的工具命令可能找不到。";
    case "unknown":
      return `doctor 没有给出足够信息（${shell ? `shell 报为 ${shell}，` : ""}activated / shims_on_path 缺失或与 paths 矛盾），因此不判定状态。`;
  }
}

/** 证据来源的标签（M4-04）：四类证据各自可解释，不合并成一句结论。 */
export const SHELL_EVIDENCE_KIND_LABEL: Record<ShellEvidenceKind, string> = {
  activated: "activate 状态",
  shimsOnPath: "shims 字段",
  shimsPath: "paths 对照",
  shellName: "shell 名"
};

/** 证据链摘要：说清「有几条证据、覆盖哪几类、结论是什么」。 */
export function shellEvidenceSummary(report: ShellIntegrationReport): string {
  const total = report.evidence.length;
  if (total === 0) return "没有拿到任何证据，因此不判定 shell 集成状态。";
  const counts = (["activated", "shimsOnPath", "shimsPath", "shellName"] as const)
    .map((kind) => ({ kind, count: report.evidence.filter((item) => item.kind === kind).length }))
    .filter((entry) => entry.count > 0)
    .map((entry) => `${SHELL_EVIDENCE_KIND_LABEL[entry.kind]} ${entry.count}`)
    .join(" · ");
  if (report.mode === "unknown") {
    return `共 ${total} 条证据（${counts}）：证据不足或互相矛盾，因此不判定 shell 集成状态。`;
  }
  return `共 ${total} 条证据（${counts}），结论为${SHELL_MODE_LABEL[report.mode]}。`;
}

export interface ShellRepairStep {
  /** shell 名，例如 `PowerShell`。 */
  shell: string;
  /** 要改的 profile 文件。 */
  profile: string;
  /** 追加到 profile 的命令文本；**不执行**。 */
  command: string;
}

const SHELL_REPAIR_STEPS = {
  pwsh: {
    shell: "PowerShell",
    profile: "$PROFILE（Microsoft.PowerShell_profile.ps1）",
    command: "Add-Content $PROFILE '(&mise activate pwsh | Out-String) | Invoke-Expression'"
  },
  zsh: {
    shell: "zsh",
    profile: "~/.zshrc",
    command: `echo 'eval "$(mise activate zsh)"' >> ~/.zshrc`
  },
  bash: {
    shell: "bash",
    profile: "~/.bashrc",
    command: `echo 'eval "$(mise activate bash)"' >> ~/.bashrc`
  },
  fish: {
    shell: "fish",
    profile: "~/.config/fish/config.fish",
    command: "echo 'mise activate fish | source' >> ~/.config/fish/config.fish"
  }
} satisfies Record<string, ShellRepairStep>;

type ShellFamily = keyof typeof SHELL_REPAIR_STEPS;

/** doctor 的 shell 名优先；拿不到时按平台给最常见的 shell，不猜「一定就是这个」。 */
export function shellFamily(shell: string | null, platform: string | null): ShellFamily | null {
  const name = (shell ?? "").trim().toLowerCase();
  if (name.includes("pwsh") || name.includes("powershell")) return "pwsh";
  if (name.includes("zsh")) return "zsh";
  if (name.includes("fish")) return "fish";
  if (name.includes("bash")) return "bash";

  const target = (platform ?? "").toLowerCase();
  if (target.includes("windows")) return "pwsh";
  if (target.includes("darwin") || target.includes("mac")) return "zsh";
  if (target.includes("linux")) return "bash";
  return null;
}

/**
 * 手动修复说明（只给命令文本，不可点击执行）。
 *
 * 这是「用户自己改 profile」的说明，不是应用的写入能力：本应用从不写
 * `.bashrc` / `.zshrc` / `Microsoft.PowerShell_profile.ps1`（ADR-0027）。
 * shell 与平台都识别不出时返回全部常见 shell，让用户自己对号入座，而不是编一个。
 */
export function shellRepairGuide(shell: string | null, platform: string | null): ShellRepairStep[] {
  const family = shellFamily(shell, platform);
  if (family) return [SHELL_REPAIR_STEPS[family]];
  return Object.values(SHELL_REPAIR_STEPS);
}

/** 修复说明的边界：无论哪种模式都要讲清「应用不写 profile」。 */
export function shellRepairNote(mode: ShellMode): string {
  if (mode === "activated") {
    return "activate 已生效，无需修改 shell profile。";
  }
  return "这些命令只作说明：本应用不会执行，也不会修改你的 shell profile；请确认 shell 后自行添加。另一条路是把 shims 目录加入 PATH。";
}

/** 证据来源的标签（M4-01）。三类证据各自可解释，不合并成一句结论。 */
export const EVIDENCE_KIND_LABEL: Record<EvidenceKind, string> = {
  path: "路径",
  doctor: "doctor 字段",
  selfUpdate: "自更新"
};

/**
 * 证据链摘要：说清「有几条证据、覆盖哪几类」。
 *
 * `unknown` 时不假装有答案——只说明证据不足以定案，不猜更新命令（ADR-0006）。
 */
export function evidenceSummary(report: InstallMethodReport): string {
  const total = report.evidence.length;
  if (total === 0) return "没有拿到任何证据，因此不判定安装方式。";
  const counts = (["path", "doctor", "selfUpdate"] as const)
    .map((kind) => ({ kind, count: report.evidence.filter((item) => item.kind === kind).length }))
    .filter((entry) => entry.count > 0)
    .map((entry) => `${EVIDENCE_KIND_LABEL[entry.kind]} ${entry.count}`)
    .join(" · ");
  if (report.kind === "unknown") {
    return `共 ${total} 条证据（${counts}）：证据不足或互相矛盾，因此不判定安装方式，也不猜更新命令。`;
  }
  return `共 ${total} 条证据（${counts}），结论为${METHOD_LABEL[report.kind]}。`;
}

/**
 * doctor 的告警常带数十行 PATH 列表；概览只显示标题行，全文留在诊断页。
 * 超长标题按字符截断，避免单行撑破卡片。
 */
export function warningHeadline(warning: string, limit = 160): string {
  const [headline = ""] = warning.split("\n");
  return headline.length > limit ? `${headline.slice(0, limit)}…` : headline;
}

export type ToolRow = { tool: string; version: ToolVersion };

/** 一个版本一行，按工具名与版本号排序，便于逐行核对安装路径。 */
export function flattenTools(tools: ToolInstall[]): ToolRow[] {
  return tools
    .flatMap((tool) => tool.versions.map((version) => ({ tool: tool.name, version })))
    .sort((a, b) => a.tool.localeCompare(b.tool) || a.version.version.localeCompare(b.version.version));
}

/** 匹配工具名、版本号或来源路径；空查询返回全部。 */
export function filterTools(rows: ToolRow[], query: string): ToolRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter(
    (row) =>
      row.tool.toLowerCase().includes(needle) ||
      row.version.version.toLowerCase().includes(needle) ||
      (row.version.source?.path ?? "").toLowerCase().includes(needle)
  );
}

// ---------------------------------------------------------------------------
// 安装清单（basket）
//
// 这里只做「用户选了哪些工具、什么版本、什么范围」的本地推演，
// 与 `crates/mise-core/src/basket.rs` 的规则保持一致（ADR-0012）：
// 判重键 = tool + version + edition；重复加入合并来源，范围以最后一次选择为准。
// 落盘后的最终事实以 Rust 侧归一结果为准，前端只负责即时反馈。
// ---------------------------------------------------------------------------

export const SCOPES: Scope[] = ["global", "installOnly"];

export const SCOPE_LABEL: Record<Scope, string> = {
  global: "安装并设为全局默认",
  installOnly: "仅安装"
};

export const EMPTY_BASKET: Basket = { schemaVersion: 1, items: [] };

/** 范围说明：切换范围后立即更新，让用户清楚会不会写配置（ADR-0005）。 */
export function scopeNote(scope: Scope, configDir: string | null): string {
  if (scope === "installOnly") {
    return "仅安装：只把版本下载到 mise 数据目录，不修改任何配置文件。";
  }
  return configDir
    ? `安装并设为全局默认：由 mise 写入全局配置（配置目录 ${configDir}）。`
    : "安装并设为全局默认：由 mise 写入全局配置；当前未报告配置目录。";
}

function trimmed(value: string | null): string | null {
  const text = value?.trim() ?? "";
  return text === "" ? null : text;
}

/** 判重键与 React key：同工具、同版本、同发行版视为同一项。 */
export function basketKey(item: Pick<BasketItem, "tool" | "version" | "edition">): string {
  const tool = item.tool.trim();
  const version = trimmed(item.version) ?? "latest";
  const edition = trimmed(item.edition);
  return edition ? `${tool}@${version}#${edition}` : `${tool}@${version}`;
}

/** 展示用的工具规格，例如 `node@24.21.0`；未指定版本时标注由 mise 解析。 */
export function itemSpec(item: Pick<BasketItem, "tool" | "version" | "edition">): string {
  const tool = item.tool.trim();
  const version = trimmed(item.version);
  const edition = trimmed(item.edition);
  const base = version ? `${tool}@${version}` : `${tool}@latest`;
  return edition ? `${base}（${edition}）` : base;
}

export function findItem(
  basket: Basket,
  item: Pick<BasketItem, "tool" | "version" | "edition">
): BasketItem | undefined {
  const key = basketKey(item);
  return basket.items.find((entry) => basketKey(entry) === key);
}

function normalizeItem(item: BasketItem): BasketItem {
  const sources = [...new Set(item.sources.map((source) => source.trim()).filter(Boolean))].sort();
  return {
    tool: item.tool.trim(),
    version: trimmed(item.version),
    edition: trimmed(item.edition),
    scope: item.scope,
    sources
  };
}

/** 与 Rust 一致的排序：工具名不区分大小写，其次版本、发行版（按字节序，不用 locale）。 */
function sortItems(items: BasketItem[]): BasketItem[] {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...items].sort((a, b) => {
    return (
      compare(a.tool.toLowerCase(), b.tool.toLowerCase()) ||
      compare(a.version ?? "", b.version ?? "") ||
      compare(a.edition ?? "", b.edition ?? "")
    );
  });
}

export function addItem(basket: Basket, item: BasketItem): Basket {
  const next = normalizeItem(item);
  // 空工具名属于无效输入：Rust 侧会报错，这里直接忽略，不让错误数据进入界面。
  if (!next.tool) return basket;

  const key = basketKey(next);
  const existing = basket.items.find((entry) => basketKey(entry) === key);
  const items = existing
    ? basket.items.map((entry) =>
        basketKey(entry) === key
          ? { ...entry, scope: next.scope, sources: [...new Set([...entry.sources, ...next.sources])].sort() }
          : entry
      )
    : [...basket.items, next];

  return { ...basket, items: sortItems(items) };
}

/**
 * 批量加入清单：逐项套用同一套判重规则（`addItem`），一次产出结果。
 *
 * 存在的意义不只是省几次写盘：它保证「从组合一次加入多项」与「逐项点加入」
 * 走的是**同一个**归并实现，不会出现两套去重（ADR-0012 的教训）。
 */
export function addItems(basket: Basket, items: BasketItem[]): Basket {
  return items.reduce((current, item) => addItem(current, item), basket);
}

/** 来源码 → 人话。清单里只展示这个，不直接暴露 `preset:java-backend` 这类内部值。 */
export function sourceLabel(source: string): string {
  const value = source.trim();
  if (!value) return "未知来源";
  if (value === "tools") return "工具页";
  if (value === "onboarding") return "首启引导";
  if (value === "tray") return "托盘";
  if (value.startsWith("preset:")) return `推荐组合 · ${value.slice("preset:".length)}`;
  return value;
}

/** 清单项的来源摘要；没有来源时给占位符，不留空。 */
export function sourcesNote(sources: string[]): string {
  const labels = [...new Set(sources.map(sourceLabel).filter(Boolean))];
  return labels.length > 0 ? labels.join(" · ") : "—";
}

export function removeItem(basket: Basket, key: string): Basket {
  return { ...basket, items: basket.items.filter((entry) => basketKey(entry) !== key) };
}

export function setItemScope(basket: Basket, key: string, scope: Scope): Basket {
  return {
    ...basket,
    items: basket.items.map((entry) => (basketKey(entry) === key ? { ...entry, scope } : entry))
  };
}

export function clearBasket(basket: Basket): Basket {
  return { ...basket, items: [] };
}

/** 摘要：数量 + 范围分布；范围决定会不会写全局配置，必须一眼可见。 */
export function basketSummary(basket: Basket): string {
  if (basket.items.length === 0) return "还没有选择工具";
  const global = basket.items.filter((item) => item.scope === "global").length;
  const installOnly = basket.items.length - global;
  return `${basket.items.length} 个工具 · ${global} 个写入全局配置 · ${installOnly} 个仅安装`;
}

// ---------------------------------------------------------------------------
// 预检（M2-03）
//
// 分类规则在 Rust（`crates/mise-core/src/preflight.rs`，ADR-0017），这里只负责文案：
// 徽标用词、逐项说明、整单汇总。**界面不执行任何 mise 命令**，命令文本只作预览。
// ---------------------------------------------------------------------------

/** 预检徽标：复用 / 新装 / 升级 / 需确认（`verify` 是第四态，不并进其他三态）。 */
export const PREFLIGHT_LABEL: Record<PreflightKind, string> = {
  reuse: "复用",
  new: "新装",
  upgrade: "升级",
  verify: "需确认"
};

/**
 * 语气：复用没有动作、新装是主动下载、升级是中性变更、需确认必须提醒。
 * 红色留给错误与阻塞态，不用于「需要用户判断」。
 */
export const PREFLIGHT_TONE: Record<PreflightKind, string> = {
  reuse: "green",
  new: "accent",
  upgrade: "out",
  verify: "amber"
};

export const EMPTY_PREFLIGHT: PreflightReport = {
  items: [],
  summary: { total: 0, reuse: 0, new: 0, upgrade: 0, verify: 0, configWrites: 0 }
};

/** 按清单判重键索引预检结果，界面逐项取用。 */
export function preflightIndex(report: PreflightReport): Map<string, PreflightItem> {
  const index = new Map<string, PreflightItem>();
  for (const item of report.items) index.set(basketKey(item), item);
  return index;
}

function versionList(versions: string[], limit = 3): string {
  const shown = versions.slice(0, limit).join("、");
  return versions.length > limit ? `${shown} 等` : shown;
}

/**
 * 逐项说明：把「为什么是这个结论」讲清楚，而不是只给一个颜色。
 * 事实来自 Rust 的 `reason` + `installedVersions`，这里不重新判定。
 */
export function preflightNote(item: PreflightItem): string {
  const installed = versionList(item.installedVersions);
  const target = item.version ?? "latest";

  switch (item.reason) {
    case "alreadyInstalled":
      return "本机已安装该版本，不会重新下载；范围只决定是否写入配置。";
    case "toolNotInstalled":
      return `本机还没有 ${item.tool}，会下载该版本。`;
    case "presentButNotDownloaded":
      return "配置里已请求该版本，但没有下载到本机；安装时会补下载。";
    case "otherVersionInstalled":
      return `本机已装 ${installed}；${target} 会作为另一个版本新增，不覆盖已装版本。`;
    case "versionRegression":
      return `本机已装 ${item.relatedVersion ?? installed}，${target} 更低；确认这是有意的版本回退再执行。`;
    case "editionDiffers":
      return `同版本已有其他发行版（已装 ${item.relatedVersion ?? installed}）；继续会在同一工具下并存两个实现。`;
    case "editionUnknown":
      return `本机同版本装的是 ${item.relatedVersion ?? installed}，但清单项没有发行版信息；先确认发行版再执行。`;
    case "versionUnspecified":
      return `未指定版本，由 mise 解析 latest；本机已有 ${installed}，无法离线判断是否会新增。`;
  }
}

/** 整单汇总：数量 + 需要下载 + 会写配置的项数；预检的价值就在于执行前能看懂这些。 */
export function preflightSummary(report: PreflightReport): string {
  const { total, reuse, upgrade, verify, configWrites } = report.summary;
  const fresh = report.summary.new;
  if (total === 0) return "清单为空，没有可预检的项。";

  const counts: string[] = [];
  if (reuse > 0) counts.push(`复用 ${reuse}`);
  if (fresh > 0) counts.push(`新装 ${fresh}`);
  if (upgrade > 0) counts.push(`升级 ${upgrade}`);
  if (verify > 0) counts.push(`需确认 ${verify}`);

  return `共 ${total} 项 · ${counts.join(" · ")}；需要下载 ${fresh + upgrade} 项，写入全局配置 ${configWrites} 项。`;
}

// ---------------------------------------------------------------------------
// 安装（M2-04）
//
// 计划的构造与执行在 Rust（`crates/mise-core/src/install.rs`，ADR-0018）。
// 这里只把「跑什么、改哪里、结果如何」讲明白：写在配置文件的哪一份、退出码是多少。
// ---------------------------------------------------------------------------

export const INSTALL_STATUS_LABEL: Record<InstallStatus, string> = {
  succeeded: "安装成功",
  failed: "安装失败",
  cancelled: "已取消"
};

/** 执行前的一句话计划：命令 + 影响范围。范围必须说清，不能只说「安装」。 */
export function installPlanNote(plan: InstallPlan): string {
  const target = plan.writesConfig
    ? plan.targetConfig
      ? `写入全局配置 ${plan.targetConfig}`
      : "写入全局配置（配置文件路径未报告）"
    : "不写配置：只下载到 mise 数据目录";
  return `将执行 ${plan.display}；${target}。`;
}

/** 结果：退出码与用时都要给，失败时不能只说「失败」。 */
export function installOutcomeNote(outcome: InstallOutcome): string {
  const code = outcome.exitCode === null ? "退出码未报告" : `退出码 ${outcome.exitCode}`;
  return `${INSTALL_STATUS_LABEL[outcome.status]} · ${code} · 用时 ${(outcome.durationMs / 1000).toFixed(1)}s`;
}

// ---------------------------------------------------------------------------
// 批量安装（M2-05）
//
// 编排与取消在 Rust（`crates/mise-core/src/{batch,stream}.rs`，ADR-0019）。
// 这里把推送事件折成界面状态：计划 → 确认 → 运行（滚动日志）→ 汇总。
// ---------------------------------------------------------------------------

export type BatchLogLine = { stream: "stdout" | "stderr"; line: string };

export type BatchDone = {
  cancelled: boolean;
  succeeded: number;
  failed: number;
  cancelledItems: number;
  skipped: number;
  /** 失败项的计划，用于「重试失败项」——重试仍走同一条计划/执行路径。 */
  failedPlans: InstallPlan[];
};

export type BatchState =
  | { status: "idle" }
  | { status: "planning" }
  | { status: "confirm"; plan: BatchPlan }
  | {
      status: "running";
      plans: InstallPlan[];
      total: number;
      /** 当前（或最近）一项的下标与规格。 */
      index: number;
      spec: string;
      logs: BatchLogLine[];
      failedPlans: InstallPlan[];
      cancelRequested: boolean;
    }
  | { status: "done"; result: BatchDone }
  | { status: "error"; message: string };

export const EMPTY_BATCH: BatchState = { status: "idle" };
/** 日志只保留尾部：安装输出可能是几百行下载进度。 */
export const MAX_BATCH_LOG_LINES = 300;

export function batchStarted(plan: BatchPlan): BatchState {
  return {
    status: "running",
    plans: plan.plans,
    total: plan.plans.length,
    index: 0,
    spec: "",
    logs: [],
    failedPlans: [],
    cancelRequested: false
  };
}

function appendLog(logs: BatchLogLine[], entry: BatchLogLine): BatchLogLine[] {
  const next = [...logs, entry];
  return next.length > MAX_BATCH_LOG_LINES ? next.slice(next.length - MAX_BATCH_LOG_LINES) : next;
}

/** 事件 → 状态。未知阶段或未在运行时收到行事件，都不改写状态（防乱序事件把界面带偏）。 */
export function applyBatchEvent(state: BatchState, event: BatchEvent): BatchState {
  if (event.kind === "failed") {
    return { status: "error", message: event.message };
  }
  if (event.kind === "done") {
    const failedPlans = state.status === "running" ? state.failedPlans : [];
    return {
      status: "done",
      result: {
        cancelled: event.cancelled,
        succeeded: event.succeeded,
        failed: event.failed,
        cancelledItems: event.cancelledItems,
        skipped: event.skipped,
        failedPlans
      }
    };
  }
  if (state.status !== "running") return state;

  if (event.kind === "started") {
    return {
      ...state,
      index: event.index,
      total: event.total,
      spec: event.spec,
      logs: appendLog(state.logs, { stream: "stdout", line: `▶ ${event.command}` })
    };
  }

  if (event.kind === "line") {
    return { ...state, logs: appendLog(state.logs, { stream: event.stream, line: event.line }) };
  }

  const plan = state.plans[event.index];
  const failedPlans =
    event.status === "failed" && plan ? [...state.failedPlans, plan] : state.failedPlans;
  const label =
    event.status === "succeeded"
      ? `✓ ${event.spec} 完成`
      : event.status === "cancelled"
        ? `■ ${event.spec} 已取消`
        : `✗ ${event.spec} 失败（退出码 ${event.exitCode ?? "未报告"}）`;
  return {
    ...state,
    failedPlans,
    logs: appendLog(state.logs, {
      stream: event.status === "failed" ? "stderr" : "stdout",
      line: label
    })
  };
}

/** 确认前的汇总：数量、下载与写配置次数必须一眼可见。 */
export function batchPlanNote(plan: BatchPlan): string {
  const { summary } = plan;
  const parts = [`共 ${summary.total} 项`];
  if (summary.reuse) parts.push(`复用 ${summary.reuse}`);
  if (summary.new) parts.push(`新装 ${summary.new}`);
  if (summary.upgrade) parts.push(`升级 ${summary.upgrade}`);
  if (summary.verify) parts.push(`需确认 ${summary.verify}`);
  return `${parts.join(" · ")}；需要下载 ${plan.downloads} 项，写入全局配置 ${plan.configWrites} 项。`;
}

/** 需确认项在这批里必须被讲明白，不能让它混在「开始执行」里。 */
export function batchConfirmNote(plan: BatchPlan): string {
  if (plan.requiresConfirmation === 0) {
    return "确认后开始执行；执行中可随时取消。";
  }
  return `其中 ${plan.requiresConfirmation} 项的预检结论是「需确认」；确认后整批执行，执行中可随时取消。`;
}

export function batchResultNote(result: BatchDone): string {
  const head = result.cancelled ? "已取消" : result.failed > 0 ? "部分完成" : "全部完成";
  const parts = [`成功 ${result.succeeded}`];
  if (result.failed) parts.push(`失败 ${result.failed}`);
  if (result.cancelledItems) parts.push(`取消 ${result.cancelledItems}`);
  if (result.skipped) parts.push(`未执行 ${result.skipped}`);
  return `${head}：${parts.join(" · ")}。`;
}

// ---------------------------------------------------------------------------
// 发行版（edition）
//
// mise 的 `ls-remote --json` 没有发行版字段，edition 由 Rust 侧从版本前缀解析（ADR-0016）。
// 这里只做分组与文案：**是否需要下拉框由「真实存在几个发行版」决定**，不维护工具白名单。
// 因此 node 这类单发行版工具不会出现下拉框，python / jdk 这类会自动出现。
// ---------------------------------------------------------------------------

export interface EditionGroup {
  /** `null` = 版本字符串没有发行版前缀，按该工具的默认发行版理解。 */
  edition: string | null;
  label: string;
  versions: RemoteVersion[];
}

export const DEFAULT_EDITION_LABEL = "默认发行版";

export function editionLabel(edition: string | null): string {
  return trimmed(edition) ?? DEFAULT_EDITION_LABEL;
}

/** 版本号按数值比较并倒序：`10.0.0` 排在 `9.1.0` 之前。 */
function compareVersionDesc(a: string, b: string): number {
  return b.localeCompare(a, undefined, { numeric: true });
}

/** 按发行版分组，组内版本从新到旧；默认发行版排在最后，避免抢在最前面误导用户。 */
export function editionGroups(versions: RemoteVersion[]): EditionGroup[] {
  const buckets = new Map<string, RemoteVersion[]>();
  for (const version of versions) {
    const edition = trimmed(version.edition);
    const key = edition ?? "";
    const bucket = buckets.get(key) ?? [];
    bucket.push({ ...version, edition });
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .map(([key, bucket]) => {
      const edition = key === "" ? null : key;
      return {
        edition,
        label: editionLabel(edition),
        versions: [...bucket].sort((a, b) => compareVersionDesc(a.version, b.version))
      };
    })
    .sort((a, b) => {
      if (a.edition === null) return 1;
      if (b.edition === null) return -1;
      return a.edition.localeCompare(b.edition);
    });
}

/** 出现多个发行版才需要让用户明确选择；只有一个时按默认处理，不打扰。 */
export function needsEditionChoice(groups: EditionGroup[]): boolean {
  return groups.length > 1;
}

/**
 * 把发行版差异讲清楚：这是产品要传达的信息，不是要隐藏的技术细节（ADR-0016）。
 *
 * 发行版可能很多（实测 java 有 53 个），全部铺开会变成一堵墙，所以只列前几个并给出总数。
 */
export function editionSummary(groups: EditionGroup[], limit = 6): string {
  if (groups.length === 0) return "尚未加载可安装版本";
  if (groups.length === 1) return `该工具只有 1 个发行版：${groups[0].label}`;

  const names = groups.slice(0, limit).map((group) => group.label).join("、");
  const more = groups.length > limit ? ` 等（共 ${groups.length} 个）` : "";
  return `该工具有 ${groups.length} 个发行版：${names}${more}；选一个后才会列出对应版本。`;
}

// ---------------------------------------------------------------------------
// 首次启动（M2-06）
//
// 首启的三步是「检测 → 挑选 → 完成」，这里只放与渲染无关的判断与文案：
// - 平台分派决定给哪条安装命令（本应用**不执行**这条命令，一键安装属 M4-02）；
// - registry 过滤决定「挑工具」列什么，全部数据来自 `mise registry --json`；
// - 文案必须说明「加入清单不等于安装」，否则首启会被理解成装完即用。
// ---------------------------------------------------------------------------

export type PlatformFamily = "windows" | "macos" | "linux" | "unknown";

/** 从 WebView 的 userAgent 判断平台，只用于选择安装指引，不参与任何能力判断。 */
export function platformFamily(userAgent: string): PlatformFamily {
  const value = userAgent.toLowerCase();
  if (value.includes("windows")) return "windows";
  if (value.includes("mac os") || value.includes("macintosh") || value.includes("macos")) return "macos";
  if (value.includes("linux") || value.includes("x11")) return "linux";
  return "unknown";
}

export interface InstallGuidance {
  platform: PlatformFamily;
  /** 推荐方式的名字，例如 `WinGet`。 */
  method: string;
  /** 展示给用户复制的命令；`unknown` 平台为空，不猜测命令。 */
  command: string;
  note: string;
}

/**
 * 当前平台的 mise 安装指引（**只展示与复制，不执行**）。
 *
 * Windows 走 WinGet；macOS 走 Homebrew；Linux 给官方脚本。未知平台不给命令，
 * 只指向官方文档——猜一条命令比不给更糟。
 *
 * M4-02 起真正的安装计划由核心层生成（`lifecycle.rs` 的 `plan_install`，含探测与回滚），
 * 界面用 `LifecycleGuide` 展示；本函数只保留作未知平台/无核心层时的兜底与文案参考，
 * 新代码不要再从这里取命令。
 */
export function installGuidance(family: PlatformFamily): InstallGuidance {
  switch (family) {
    case "windows":
      return {
        platform: family,
        method: "WinGet",
        command: "winget install --id jdx.mise -e",
        note: "会调用系统包管理器，可能弹出 UAC；装完请新开一个终端，让 PATH 生效。"
      };
    case "macos":
      return {
        platform: family,
        method: "Homebrew",
        command: "brew install mise",
        note: "Homebrew 安装后 mise 由 brew 管理，后续升级也走 brew。"
      };
    case "linux":
      return {
        platform: family,
        method: "官方安装脚本",
        command: "curl https://mise.run | sh",
        note: "官方脚本把 mise 装到用户目录；装完按脚本提示启用 shell 集成。"
      };
    default:
      return {
        platform: family,
        method: "未知平台",
        command: "",
        note: "没有识别出当前平台，请参考 mise 官方安装文档：https://mise.jdx.dev/getting-started.html"
      };
  }
}

/** 「挑工具」一次最多列多少条：registry 有上千条，全铺出来等于没有列表。 */
export const REGISTRY_LIMIT = 24;

/**
 * 过滤 registry：名字直接命中优先，其次是别名 / 可执行文件命中，最后按字母序。
 *
 * 空查询不做「随机热门」——产品还没有热度数据，假装有排序会误导（M3 才做推荐组合）。
 */
export function registryMatches(
  tools: RegistryTool[],
  query: string,
  limit = REGISTRY_LIMIT
): RegistryTool[] {
  const needle = query.trim().toLowerCase();
  const sorted = [...tools].sort((a, b) => a.short.localeCompare(b.short));
  if (needle === "") return sorted.slice(0, limit);

  const hit = (values: string[]) => values.some((value) => value.toLowerCase().includes(needle));
  const ranked: { tool: RegistryTool; rank: number }[] = [];
  for (const tool of sorted) {
    const short = tool.short.toLowerCase();
    let rank = Number.POSITIVE_INFINITY;
    if (short === needle) rank = 0;
    else if (short.startsWith(needle)) rank = 1;
    else if (hit(tool.aliases) || hit(tool.bins)) rank = 2;
    else if (short.includes(needle)) rank = 3;
    if (rank !== Number.POSITIVE_INFINITY) ranked.push({ tool, rank });
  }

  return ranked
    .sort((a, b) => a.rank - b.rank || a.tool.short.localeCompare(b.tool.short))
    .slice(0, limit)
    .map((entry) => entry.tool);
}

/** 挑选步骤的计数文案：说清「匹配到多少、只显示多少」，不让用户以为列表到底了。 */
export function registrySummary(matched: number, shown: number, query: string): string {
  const needle = query.trim();
  if (needle === "") {
    return matched === 0
      ? "mise registry 没有返回任何工具。"
      : `共 ${matched} 个可安装工具，先显示 ${shown} 个；输入名字可以更快定位。`;
  }
  if (matched === 0) return `没有匹配「${needle}」的工具，换个名字试试。`;
  if (matched <= shown) return `匹配「${needle}」的 ${matched} 个工具。`;
  return `匹配「${needle}」的 ${matched} 个工具，先显示 ${shown} 个；再加几个字缩小范围。`;
}

/** 首启结束时的清单提示：加入清单 ≠ 安装，这句话必须在完成页出现。 */
export function onboardingBasketNote(count: number): string {
  if (count === 0) return "清单还是空的：随时可以在工具页继续挑选。";
  return `清单里已有 ${count} 项；安装还需要你在安装清单里看一次计划并确认。`;
}

/** 组合分类的展示顺序。`other` 不进筛选条，但在「全部」里仍然可见。 */
export const PRESET_CATEGORY_ORDER: (PresetCategory | "all")[] = [
  "all",
  "web",
  "java",
  "python",
  "rust"
];

export const PRESET_CATEGORY_LABEL: Record<PresetCategory | "all", string> = {
  all: "全部",
  web: "Web",
  java: "Java",
  python: "Python",
  rust: "Rust",
  other: "其他"
};

/** 按分类过滤；`all` 返回原顺序（数据顺序即产品顺序，不在这里重排）。 */
export function filterPresets(presets: Preset[], category: PresetCategory | "all"): Preset[] {
  if (category === "all") return presets;
  return presets.filter((preset) => preset.category === category);
}

/** 卡片副标题：分类 + 可选数量。不得出现「未完成 / 必须安装」（PRODUCT 原则 3）。 */
export function presetCardNote(preset: Preset): string {
  const count = preset.items.length;
  return `${PRESET_CATEGORY_LABEL[preset.category]} · ${count} 个可选`;
}

/**
 * 组合里的一项在界面上的写法。
 *
 * 复用清单项的**显示**规则（`itemSpec` 是给人看的标签，例如
 * `java@21.0.1（temurin）`）；真正执行用的 `tool@edition-version` 由核心层
 * `preflight::spec` 生成，两边不能合并成一个函数，否则界面文案会混进命令语义。
 */
export function presetItemNote(item: Pick<Preset["items"][number], "tool" | "version" | "edition">): string {
  return itemSpec(item);
}

/** 校验问题码 → 中文原因。核心层只给码与上下文，文案在这里。 */
export function presetIssueNote(issue: PresetIssue): string {
  const labels: Record<PresetIssueKind, string> = {
    duplicateId: "组合 id 重复",
    emptyPreset: "组合没有可选项",
    emptyTool: "工具名为空",
    versionHasSpace: "版本号含空白",
    editionWithoutVersion: "指定了发行版却没有版本",
    duplicateItem: "同一组合内重复",
    unknownTool: "工具不在 registry 快照里"
  };
  return `${labels[issue.kind]}：${issue.detail}`;
}

/** 数据校验的总说明。有问题才显示，没有问题不占位置。 */
export function presetIssuesHeadline(issues: PresetIssue[]): string {
  if (issues.length === 0) return "";
  return `内置组合数据有 ${issues.length} 处问题，加入清单前请先看清单提示。`;
}

/**
 * 组合数据的校验边界说明。
 *
 * 版本是否真实存在、工具是否在 registry 里，都必须联网或读快照才能确定，
 * 而分类列表要能离线打开（ADR-0011）。所以这里如实说明「未校验」，不假装已验证。
 */
export const PRESETS_UNVERIFIED_NOTE =
  "组合只做结构校验：工具与版本是否真实可用，加入清单后由预检按本机快照判断。";

/** 详情抽屉里的选中摘要。删到只剩一项也要说明「可以加入」。 */
export function presetSelectionNote(selected: number, total: number): string {
  if (total === 0) return "这个组合没有可加入的项。";
  if (selected === 0) return "还没有选中任何项：至少选一项才能加入清单。";
  return `已选 ${selected} / ${total} 项；只选一项也能加入清单。`;
}

/** 加入清单后的提示：组合不是套餐，也不代表已经安装。 */
export function presetAddedNote(preset: Preset, added: number, skipped: number): string {
  if (added === 0) {
    return skipped > 0
      ? `「${preset.name}」的 ${skipped} 项都已在清单里，没有重复加入。`
      : `「${preset.name}」没有可加入的项。`;
  }
  const tail = skipped > 0 ? `，已有 ${skipped} 项跳过` : "";
  return `已从「${preset.name}」加入 ${added} 项${tail}；清单不会自动安装。`;
}

// ---------------------------------------------------------------------------
// 首启快速带入组合（M3-05）
//
// 首启的主动作仍是「挑单个工具」，组合是**并行的次要路径**（ADR-0003 / ADR-0031）：
// 不经过组合也必须能走完首启，组合也不能自动安装或自动跳确认。
// ---------------------------------------------------------------------------

/** 首启里最多列几个组合：首启是快速带入，不是组合目录。 */
export const ONBOARDING_PRESET_LIMIT = 3;

/** 取前 N 个组合；顺序就是数据顺序，不在首启里重排或按「热门」排序。 */
export function onboardingPresets(
  presets: Preset[],
  limit = ONBOARDING_PRESET_LIMIT
): Preset[] {
  return presets.slice(0, limit);
}

/** 组合入口的标题与边界说明：组合只是起点，加入后还要自己确认安装。 */
export const ONBOARDING_PRESET_INTRO =
  "或者从推荐组合开始：组合只是起点，加入清单后还要你自己确认安装。";

/** 组合读不出来时的说明：区块隐藏，但不阻塞首启（首启核心是挑单个工具）。 */
export const ONBOARDING_PRESET_UNAVAILABLE = "推荐组合暂时读不出来；不影响挑单个工具。";

/** 组合按钮文案：写明「带入几项」，避免被读成一键装好。 */
export function presetBringInLabel(preset: Preset): string {
  return `带入「${preset.name}」（${preset.items.length} 项）`;
}

/** 首启完成页：带了哪一组、几项，以及仍然要自己在清单里确认安装。 */
export function onboardingPresetNote(name: string, added: number, skipped: number): string {
  if (added === 0) {
    return skipped > 0
      ? `「${name}」的 ${skipped} 项都已在清单里，没有重复加入。`
      : `「${name}」没有可加入的项。`;
  }
  const tail = skipped > 0 ? `，另有 ${skipped} 项已在清单里跳过` : "";
  return `已从「${name}」带入 ${added} 项${tail}；组合只是起点，还要你在安装清单里确认安装。`;
}



// ---------------------------------------------------------------------------
// 项目扫描（M5-01）
//
// 识别与差异判定都在 Rust（`crates/mise-core/src/project.rs`，ADR-0007 / ADR-0023）。
// 这里只负责：四态用词、逐项说明、汇总文案，以及「复制不等于执行」的边界说明。
// **界面不写项目配置、不执行任何 mise 命令**。
// ---------------------------------------------------------------------------

export const PROJECT_SOURCE_LABEL: Record<ProjectSourceKind, string> = {
  miseToml: "mise.toml",
  toolVersions: ".tool-versions"
};

/** 四态徽标：已满足 / 有差异 / 未安装 / 不确定（`unknown` 是独立出口，不并进其它三态）。 */
export const PROJECT_STATE_LABEL: Record<ProjectDiffState, string> = {
  satisfied: "已满足",
  mismatch: "有差异",
  missing: "未安装",
  unknown: "不确定"
};

/**
 * 语气：已满足是成功色；差异与未安装提示要动作；`unknown` 保持中性——
 * 它表达「我们不知道」，不应看起来像错误（红色留给错误与阻塞态）。
 */
export const PROJECT_STATE_TONE: Record<ProjectDiffState, string> = {
  satisfied: "green",
  mismatch: "amber",
  missing: "accent",
  unknown: "out"
};

/** 复制区域的固定说明（ADR-0013）：复制不等于执行，且影响范围是项目级。 */
export const PROJECT_COPY_NOTE =
  "复制不等于执行：这些命令要在项目根目录手动运行；它们是项目级写入（改项目自己的 mise.toml），不会动全局配置。";

/** 命令必须说清在哪执行，否则用户会在错误的目录里写错配置。 */
export function projectRootHint(root: string): string {
  return `建议命令需在项目根目录执行：${root}`;
}

function installedList(versions: string[], limit = 3): string {
  if (versions.length === 0) return "无";
  const shown = versions.slice(0, limit).join("、");
  return versions.length > limit ? `${shown} 等` : shown;
}

/**
 * 逐项说明：把「为什么是这个结论」讲清楚，而不是只给一个颜色。
 * 事实来自 Rust 的 `reason` + `activeVersion` / `installedVersions`，这里不重新判定。
 */
export function projectDiffNote(diff: ProjectDiff): string {
  const wanted = diff.requestedVersion ?? "（不可解析）";
  const active = diff.activeVersion;

  switch (diff.reason) {
    case "activeVersionMatches":
      return `当前激活的 ${active ?? wanted} 就是项目要求的版本，无需处理。`;
    case "otherVersionActive":
      return `项目要求 ${wanted}，当前激活的是 ${active ?? "另一个版本"}；需要时可在项目根目录切换。`;
    case "notActivated":
      return `本机已装 ${installedList(diff.installedVersions)}，但没有激活；在项目根目录执行一次 mise use 后才会生效。`;
    case "notInstalled":
      return `本机还没有 ${diff.tool}；项目要求 ${wanted}。`;
    case "notDownloaded":
      return `配置里写过 ${wanted}，但没有下载到本机；先安装再谈是否生效。`;
    case "editionDiffers":
      return `同版本已有其它发行版（已装 ${installedList(diff.installedVersions)}）；请求没写发行版或发行版不同，无法确认是否满足。`;
    case "unsupportedValue":
      return `配置值无法解析成版本字符串，这里不猜：${diff.requestRaw}`;
    case "versionAlias":
      return `版本是别名（${wanted}），离线无法判断本机是否已满足；请以 mise 的实际解析结果为准。`;
  }
}

/** 需要复制命令的项：有可执行建议的不含已满足项，避免用户做无意义操作。 */
export function projectActionable(diffs: ProjectDiff[]): ProjectDiff[] {
  return diffs.filter((diff) => diff.state !== "satisfied" && Boolean(diff.command));
}

/** 整页汇总：数量与四态分布；有差异 / 未安装才是要处理的项。 */
export function projectSummaryText(scan: ProjectScan): string {
  const { total, satisfied, mismatch, missing, unknown } = scan.summary;
  if (total === 0) return "配置里没有读到任何工具请求（可能没有 [tools] 段，或 .tool-versions 为空）。";

  const counts: string[] = [];
  if (satisfied > 0) counts.push(`已满足 ${satisfied}`);
  if (mismatch > 0) counts.push(`有差异 ${mismatch}`);
  if (missing > 0) counts.push(`未安装 ${missing}`);
  if (unknown > 0) counts.push(`不确定 ${unknown}`);

  return `共 ${total} 项 · ${counts.join(" · ")}；需要处理 ${mismatch + missing} 项。`;
}

/** 请求列表的展示值：能解析就显示版本，不能解析就显示原因与原值。 */
export function projectRequestLabel(request: ProjectRequest): string {
  if (request.state === "unknown") return request.note ?? "无法解析";
  return request.version ?? "未指定版本";
}

// ---------------------------------------------------------------------------
// 操作历史（M4-05）
//
// 记录与导出都在 Rust（`crates/mise-core/src/history.rs`，ADR-0026 / ADR-0030）。
// 这里只负责：动作/结果用词、时间展示、空态与不可用文案、导出提示。
// 历史只含本应用发起的安装动作，且**不上报**——文案必须说清这两点。
// ---------------------------------------------------------------------------

export const HISTORY_NOTE =
  "只记录本应用发起的安装动作，保存在应用数据目录的 history.sqlite3；不上报，也不读取 mise 的其它使用。";

/** 空态必须说明「为什么是空的」，而不是只显示一行占位。 */
export const HISTORY_EMPTY_TEXT = "还没有操作记录。完成一次安装后，这里会显示时间、动作、结果与退出码。";

/** 导出前提示：内容含本机工具名与版本，分享前必须自查（ADR-0030）。 */
export const HISTORY_EXPORT_WARNING = "导出前提示：会包含本机工具名与路径，请自行检查。";

/** 动作类型：只有「本应用发起的安装」这两种，未知类型如实显示原值。 */
export function historyKindLabel(kind: string): string {
  if (kind === "install") return "单项安装";
  if (kind === "batch") return "批量安装";
  return kind;
}

export function historyOutcomeLabel(outcome: InstallStatus | null): string {
  if (outcome === "succeeded") return "成功";
  if (outcome === "failed") return "失败";
  if (outcome === "cancelled") return "已取消";
  return "未知";
}

/** 语气：取消不是失败（ADR-0019），保持中性；未知也不要染成红色。 */
export function historyOutcomeTone(outcome: InstallStatus | null): string {
  if (outcome === "succeeded") return "green";
  if (outcome === "failed") return "red";
  return "out";
}

/** 一行动作文本：工具 + 版本（+ 发行版）；缺版本时如实写「未指定版本」。 */
export function historyActionText(event: Pick<HistoryEvent, "kind" | "tool" | "version" | "edition">): string {
  const kind = historyKindLabel(event.kind);
  if (!event.tool) return `${kind} · 工具未知`;
  const spec = [event.tool, event.version ?? "未指定版本", event.edition ? `（${event.edition}）` : ""].join("");
  return `${kind} · ${spec}`;
}

/** 界面用 UTC 并显式标注，避免把本机时区与导出文件里的时间混在一起。 */
export function historyTimestamp(at: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})Z$/.exec(at.trim());
  return match ? `${match[1]} ${match[2]} UTC` : at;
}

/** 总条数 + 显示条数：说清「只看到最近 N 条」而不是让用户以为没有更早的记录。 */
export function historySummaryText(total: number, shown: number): string {
  if (total === 0) return "共 0 条记录。";
  if (shown >= total) return `共 ${total} 条记录。`;
  return `共 ${total} 条记录，这里显示最近 ${shown} 条。`;
}

/** 库损坏或读写失败时的标题文案；原因来自 Rust，原文展示不重写。 */
export function historyUnavailableText(message: string): string {
  return `历史不可用：${message}`;
}

/** 不可用时的固定说明：文件保留、可以手工备份或删除。 */
export const HISTORY_UNAVAILABLE_NOTE =
  "本应用不会删除或重建这个数据库；需要时可先备份文件，再自行删除后重启应用重新生成。";

export function historyExportDone(path: string, count: number): string {
  return `已导出 ${count} 条记录到：${path}`;
}

/** 清空需要二次确认：第一次点击只改变文案，不执行删除。 */
export function historyClearLabel(confirming: boolean): string {
  return confirming ? "确认清空（不可撤销）" : "清空历史";
}

// ---------------------------------------------------------------------------
// mise 自身的安装与更新（M4-02 / M4-03）
//
// 分派、探测与执行都在 Rust（`crates/mise-core/src/lifecycle.rs`，ADR-0006 / ADR-0029）。
// 这里只负责：策略用词、可用性说明、权限语气、结果文案。
// 三条硬约束：
// 1. `available = false` 时**不给命令**，也不给执行按钮；
// 2. 结果必须如实说「仍找不到 mise」，不把「命令跑完」说成「装好了」；
// 3. 取消不是失败（沿用 ADR-0019 的记账方式）。
// ---------------------------------------------------------------------------

export const LIFECYCLE_STRATEGY_LABEL: Record<LifecycleStrategy, string> = {
  selfUpdate: "mise self-update",
  winget: "WinGet",
  scoop: "Scoop",
  homebrew: "Homebrew",
  manual: "手动处理"
};

export const LIFECYCLE_ELEVATION_LABEL: Record<LifecycleElevation, string> = {
  none: "不需要提权",
  maybe: "可能提权（UAC）",
  unknown: "权限未知"
};

export const LIFECYCLE_STATUS_LABEL: Record<LifecycleStatus, string> = {
  succeeded: "命令执行成功",
  failed: "命令执行失败",
  cancelled: "已取消"
};

/** 卡片标题：说清「装」还是「更新」，以及走哪条路。 */
export function lifecycleHeadline(plan: LifecyclePlan): string {
  const verb = plan.action === "install" ? "安装 mise" : "更新 mise";
  if (plan.strategy === "manual") return `${verb} · 只能手动处理`;
  return `${verb} · 通过 ${LIFECYCLE_STRATEGY_LABEL[plan.strategy]}`;
}

/**
 * 可用性说明：可执行时给出探测到的路径，不可执行时说明原因。
 * 「不可执行」的文案必须让人明白：不是我们忘了给命令，而是本机跑不通。
 */
export function lifecycleAvailabilityNote(plan: LifecyclePlan): string {
  if (plan.available) {
    return plan.programPath
      ? `已在 PATH 找到 ${plan.program}：${plan.programPath}`
      : `已确认 ${plan.program} 可用`;
  }
  const reason = plan.blockedReason ?? "没有可执行的命令";
  return `不提供执行入口：${reason}。`;
}

/** 权限与 PATH 影响：更新不改 PATH，安装（WinGet）会加用户 PATH。 */
export function lifecycleScopeNote(plan: LifecyclePlan): string {
  const path =
    plan.action === "install"
      ? plan.modifiesPath
        ? "会把 mise 的链接目录加入用户 PATH（新终端生效）"
        : "不会改 PATH"
      : "不改 PATH";
  return `${LIFECYCLE_ELEVATION_LABEL[plan.elevation]} · ${path}`;
}

/** 命令是否可复制：手动策略下没有命令就不显示复制按钮。 */
export function lifecycleHasCommand(plan: LifecyclePlan): boolean {
  return plan.display.trim() !== "";
}

/**
 * 结果：状态 + 退出码 + 用时 + 版本变化。
 *
 * 安装后仍检测不到 mise 是常见情况（PATH 未刷新），必须说出来，
 * 不能因为退出码是 0 就写「安装成功」。
 */
export function lifecycleOutcomeNote(
  action: LifecycleAction,
  outcome: LifecycleOutcome
): string {
  const code = outcome.exitCode === null ? "退出码未报告" : `退出码 ${outcome.exitCode}`;
  const head = `${LIFECYCLE_STATUS_LABEL[outcome.status]} · ${code} · 用时 ${(outcome.durationMs / 1000).toFixed(1)}s`;

  if (action === "install") {
    if (outcome.detected) {
      return `${head}；已检测到 mise ${outcome.versionAfter ?? ""}`.trim();
    }
    return `${head}；仍检测不到 mise。PATH 变更要重启应用或新开终端后才生效，请以新终端里的 \`mise --version\` 为准。`;
  }

  if (!outcome.detected) {
    return `${head}；更新后检测不到 mise，请重启应用后再看版本。`;
  }
  const before = outcome.versionBefore;
  const after = outcome.versionAfter;
  if (before && after && before !== after) {
    return `${head}；版本 ${before} → ${after}`;
  }
  return `${head}；版本未变化（${after ?? "未知"}），可能已是最新版本或更新被跳过。`;
}

/** 调试覆盖变量的提醒：生效时检测不看 PATH，别把「未检测到」当成安装失败。 */
export function lifecycleDebugNote(plan: LifecyclePlan): string | null {
  return plan.debugOverride
    ? "当前进程设置了 MISE_UI_MISE_BIN（仅调试）：检测结果来自这个变量，安装/更新完成后本进程仍可能显示未检测到。"
    : null;
}

// ---------------------------------------------------------------------------
// 应用自身更新（M5-03）
//
// 状态机在 `features/updater/AppUpdateCard.tsx`，这里只放标签与语气：
// 「下载完成」必须说清是**已验签**，不是"已安装"。
// ---------------------------------------------------------------------------

export type AppUpdatePhase =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "installed"
  | "error";

export const APP_UPDATE_LABEL: Record<AppUpdatePhase, string> = {
  idle: "未检查",
  checking: "检查中",
  current: "已是最新",
  available: "有新版本",
  downloading: "下载中",
  downloaded: "已下载待安装",
  installing: "安装中",
  installed: "已安装",
  error: "失败"
};

/** 徽标语气：只有「有新版本 / 已下载」用 amber，失败用 red，其余中性。 */
export function appUpdateTone(phase: AppUpdatePhase): "" | "amber" | "red" {
  if (phase === "error") return "red";
  if (phase === "available" || phase === "downloaded") return "amber";
  return "";
}

/* ---------------------------------------------------------------------------
 * 首次使用（M6-02 / ADR-0035）：页面只留「做什么」，解释进 `?` 提示。
 * ------------------------------------------------------------------------- */

/** 字节数的短写法，用于「下载 92 MB」这类唯一需要用户理解的量。 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "未知大小";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** 一键安装的 `?` 说明：为什么是 GitHub、为什么校验、会不会覆盖。 */
export const MISE_INSTALL_HINT =
  "从 GitHub 官方发布下载 zip，校验 SHA-256 后解压到 %LOCALAPPDATA%\\mise\\bin，并把该目录加入你的用户 PATH。装完是独立安装，之后可以用 mise self-update 升级。已有 mise 时不会覆盖。";

/** 「自己装」的 `?` 说明：与一键安装同源，只是手动执行。 */
export const MISE_MANUAL_HINT =
  "这段命令只做三件事：查官方最新版本、下载对应的 windows-x64 zip、解压到 %LOCALAPPDATA%。它不会执行任何远程脚本；解压后仍需把 %LOCALAPPDATA%\\mise\\bin 加入 PATH。";

/** 手动安装命令（PowerShell）。与一键安装取同一个官方产物。 */
export const MISE_MANUAL_COMMAND = [
  "$r = irm https://api.github.com/repos/jdx/mise/releases/latest",
  '$a = $r.assets | ? { $_.name -like "*windows-x64.zip" } | select -First 1',
  'irm $a.browser_download_url -OutFile "$env:TEMP\\mise.zip"',
  'Expand-Archive "$env:TEMP\\mise.zip" "$env:LOCALAPPDATA" -Force'
].join("\n");

/** 首启「未装 mise」的一句话：不再解释应用与 mise 的关系。 */
export const ONBOARDING_MISSING_LEAD = "本机还没有 mise。选一种方式装好它，再回来挑工具。";

/** 首启「已装 mise」的一句话：状态 + 下一步。 */
export function onboardingReadyLead(version: string): string {
  return `mise ${version} 已就绪。下一步挑工具，加入清单不会直接安装。`;
}
