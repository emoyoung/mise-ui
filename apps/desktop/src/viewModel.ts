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
  LineCandidate,
  LifecycleElevation,
  LifecycleOutcome,
  LifecyclePlan,
  LifecycleStatus,
  LifecycleStrategy,
  PreflightItem,
  SourceRow,
  PreflightKind,
  PreflightReason,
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
  ToolVersion,
  UpdatePolicy,
  UpdateReport,
  UpgradeEvent,
  UpgradePlan,
  UpgradePlanItem,
  UpgradeSelection,
  ToolUpdate,
  ConfigChangeReport,
  IgnoredUpdate
} from "./api";
import type { UpdateState, UpgradeFocus } from "./appTypes";

/**
 * 术语表（M7-01）：界面文案的唯一事实源。
 *
 * 同一概念在界面里只能有一种写法。改词只改这里，不在各页面各写一套——
 * 之前「清单 / 安装清单」「安装这一项 / 批量安装」并存，用户读不出区别。
 */
/**
 * 一次下载用的是什么源（M8-03）。
 *
 * 下载过程必须能回答「这个包从哪来」，否则用户无法判断慢是因为镜像还是官方源。
 * 规则与设置页同源：用后端算好的 `SourceRow`，前端不重新推导哪些工具有镜像。
 *
 * 工具名不在能力表里时退回 GitHub 行：mise 的 ubi / aqua / http 后端大多从
 * GitHub Release 取产物，这是最常见的默认，但**不声称**对所有后端都准确——
 * 文案只写源的名字，不写具体 URL。
 */
export function toolSourceNote(rows: SourceRow[], tool: string): string | null {
  if (rows.length === 0) return null;
  const exact = rows.find((row) => row.id === tool);
  const row = exact ?? rows.find((item) => item.id === "github");
  if (!row) return null;
  if (!row.url) return exact ? row.effective : `${row.effective}（未单独配置）`;
  let host = row.url;
  try {
    host = new URL(row.url).host;
  } catch {
    // 地址不是合法 URL 时原样显示：用户至少能看到自己填了什么。
    return `${row.effective}（${row.url}）`;
  }
  // 预设名与域名常常同源（npmmirror / npmmirror.com），再写一遍是噪音。
  const label = host.split(".")[0];
  if (label && row.effective.toLowerCase().includes(label.toLowerCase())) {
    return row.effective;
  }
  return `${row.effective}（${host}）`;
}

/**
 * 判断一条错误是否「像网络问题」（M8-02）。
 *
 * 只用于决定要不要在错误旁边给「启用国内镜像」的入口，不用于改变错误本身。
 * 版本不存在、校验失败、权限不足都不应命中——给错建议比不给更浪费时间。
 */
export function looksLikeNetworkError(text: string): boolean {
  return /error sending request|tcp connect|connection (closed|refused|reset)|timed out|timeout|dns|failed to connect|network is unreachable|HTTP 5\d\d|proxy|代理/i.test(
    text
  );
}

export const TERMS = {
  basket: "安装清单",
  addToBasket: "加入清单",
  batchInstall: "统一安装",
  singleInstall: "只装这一项",
  edition: "发行版",
  requested: "配置请求"
} as const;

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
  if (selfUpdateAvailable) return "独立安装；允许 mise self-update，由 mise 自己完成更新。";
  return "未识别安装方式；只展示只读信息，不猜测更新命令。";
}

/**
 * 「更新走哪条路」的一句话（诊断页「更新」行）。
 *
 * 与 `methodNote` 的分工：`methodNote` 解释边界（为什么不能 self-update），
 * 这里只给结论——一行里放不下第二句，解释留给展开区。
 */
export function updatePathNote(method: InstallMethod, selfUpdateAvailable: boolean): string {
  if (method === "winget") return "由 WinGet 更新";
  if (method === "scoop") return "由 Scoop 更新";
  if (method === "homebrew") return "由 Homebrew 更新";
  if (selfUpdateAvailable) return "由 self-update 更新";
  return "安装方式未识别，只能手动更新";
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

/**
 * 状态点（事实行）：已生效绿、未生效黄；`shimsOnly` 与 `unknown` 保持中性。
 * 不用徽章——行里已经把状态名写全，再放一个同义徽章就是重复。
 */
export const SHELL_MODE_DOT: Record<ShellMode, "" | "green" | "amber"> = {
  activated: "green",
  shimsOnly: "",
  neither: "amber",
  unknown: ""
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
      return `doctor 检测到 activate 钩子已生效：${target}中 mise 会调整 PATH，安装的工具命令可直接使用。`;
    case "shimsOnly":
      return "没有检测到 activate 钩子；命令靠 shims 目录在 PATH 上转发（shims 只代理 mise 装的工具，不改变其它 PATH 顺序）。";
    case "neither":
      return "既没有 activate 钩子，shims 目录也不在 PATH：mise 装的工具命令可能找不到。";
    case "unknown":
      return `doctor 没有给出足够信息（${shell ? `shell 报为 ${shell}，` : ""}activated / shims_on_path 缺失或与 paths 矛盾），因此不判定状态。`;
  }
}

/**
 * 一行结论（诊断页事实行）：只写「这意味着什么」。
 *
 * 完整解释在 `shellModeNote`，进折叠区；事实行里第二句会把行撑成段落。
 */
export function shellModeBrief(mode: ShellMode): string {
  switch (mode) {
    case "activated":
      return "安装的工具命令可直接使用";
    case "shimsOnly":
      return "命令靠 shims 转发";
    case "neither":
      return "工具命令可能找不到";
    case "unknown":
      return "信息不足，无法判定";
  }
}

/** doctor 可能把未识别写成 `(unknown)`；界面统一显示「未报告」，不把占位符当值。 */
export function shellNameValue(shell: string | null): string {
  const name = (shell ?? "").trim();
  return name && name !== "(unknown)" ? name : "未报告";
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
  return `共 ${total} 条证据（${counts}），结论为 ${SHELL_MODE_LABEL[report.mode]}。`;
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
  return `共 ${total} 条证据（${counts}），结论为 ${METHOD_LABEL[report.kind]}。`;
}

/**
 * doctor 的告警常带数十行 PATH 列表；概览只显示标题行，全文留在诊断页。
 * 超长标题按字符截断，避免单行撑破卡片。
 */
export function warningHeadline(warning: string, limit = 160): string {
  const [headline = ""] = warning.split("\n");
  return headline.length > limit ? `${headline.slice(0, limit)}…` : headline;
}

/** 概览「需要处理」里已知的两类告警；其余归 `other`，原样截断不猜含义。 */
export type WarningKind = "mise-update" | "path-order" | "other";

export interface WarningSummary {
  kind: WarningKind;
  /** 一句结论，说明发生了什么。 */
  title: string;
  /** 一句后果，说明为什么要在意。 */
  note: string;
}

/**
 * 把 `mise doctor` 的告警翻成中文摘要（M7-20）。
 *
 * 原文是给终端看的：`mise tool paths are not first in PATH` 后面跟 40 行路径，
 * 直接摆到概览上，用户读到的是路径清单，读不出「这会影响什么」。已知两类给
 * 结论 + 后果；未知告警只截首行并指向诊断页——不替 mise 猜它想表达什么。
 *
 * PATH 顺序只描述当前进程（`isAdvisoryWarning`），所以 note 指向「你的终端」：
 * 启动器带来的目录会遮蔽本应用进程里的命令，但不等于你日常终端里也一样。
 */
export function warningSummary(warning: string): WarningSummary {
  const text = warning.trim();
  const update = /new mise version\s+([\w.+-]+)\s+available,\s*currently on\s+([\w.+-]+)/i.exec(text);
  if (update) {
    return {
      kind: "mise-update",
      title: `mise 有新版本 ${update[1]}`,
      note: `当前 ${update[2]}；升级方式取决于安装方式，见诊断页。`
    };
  }
  if (/tool paths are not first in PATH/i.test(text)) {
    const paths = text
      .split("\n")
      .slice(1)
      .map((line) => line.trim())
      .filter(Boolean);
    return {
      kind: "path-order",
      title: "PATH 顺序提示",
      note:
        paths.length > 0
          ? `有 ${paths.length} 个目录排在 mise 的 shims 之前；这只说明启动本应用的进程 PATH，不代表你的终端。`
          : "有目录排在 mise 的 shims 之前；这只说明启动本应用的进程 PATH，不代表你的终端。"
    };
  }
  const [raw = ""] = text.split("\n");
  // `mise WARN ` / `mise ERROR ` 是日志前缀，不是信息；去掉前缀，正文仍是原文。
  const headline = raw.replace(/^mise\s+(WARN|WARNING|ERROR|INFO)\s+/i, "").trim();
  return {
    kind: "other",
    title: headline.length > 44 ? `${headline.slice(0, 44)}…` : headline,
    note: "完整内容见诊断页。"
  };
}

/**
 * PATH 顺序是「可能」不是「已发生」（M7-23）。
 *
 * `mise doctor` 只比较**当前进程** PATH 里 shims 的位置，并不知道用户的 shell
 * 是否用 activate 在启动时重排 PATH。把它当故障，会让每个从图形界面启动的
 * 应用都报一次假警：进程 PATH 里常带启动器的构建目录、node_modules 与自带运行时。
 * 因此它只作为提示展示，不进「需要处理」。
 */
export function isAdvisoryWarning(kind: WarningKind): boolean {
  return kind === "path-order";
}

/** 告警与提示分开计数：配置行不该把「顺序提示」写成「N 条告警」。 */
export interface WarningCounts {
  issues: number;
  advisories: number;
}

export function warningCounts(warnings: string[]): WarningCounts {
  let issues = 0;
  let advisories = 0;
  for (const warning of warnings) {
    if (isAdvisoryWarning(warningSummary(warning).kind)) advisories += 1;
    else issues += 1;
  }
  return { issues, advisories };
}

/**
 * 诊断页「需要处理」的条目（M7-22）。
 *
 * 只收确定的问题：doctor 的实质告警、shell 完全未生效。
 * PATH 顺序是提示（`isAdvisoryWarning`）；`shimsOnly` 能用，不算问题；
 * 读取中或读取失败时不猜，避免把「未知」渲染成故障。
 */
export interface EnvironmentIssue {
  kind: "shell" | WarningKind;
  /** 一句结论。 */
  title: string;
  /** 一句后果。 */
  note: string;
  /** 行动作文案，2–4 字。 */
  action: string;
  /** 动作跳到哪块证据。 */
  target: "shell" | "update" | "warnings";
}

export function environmentIssues(warnings: string[], shellMode: ShellMode | null): EnvironmentIssue[] {
  const issues: EnvironmentIssue[] = [];
  if (shellMode === "neither") {
    issues.push({
      kind: "shell",
      title: "shell 未生效",
      note: "终端里可能找不到 mise 装好的工具命令。",
      action: "查看修复",
      target: "shell"
    });
  }
  for (const warning of warnings) {
    const summary = warningSummary(warning);
    if (isAdvisoryWarning(summary.kind)) continue;
    if (summary.kind === "mise-update") {
      issues.push({
        kind: summary.kind,
        title: summary.title,
        note: "有新版本可用；更新方式取决于安装方式。",
        action: "查看更新",
        target: "update"
      });
      continue;
    }
    issues.push({
      kind: summary.kind,
      title: summary.title,
      note: summary.kind === "other" ? "展开证据可看原文。" : summary.note,
      action: "查看告警",
      target: "warnings"
    });
  }
  return issues;
}

/**
 * 路径最后一段。概览只显示 `config.toml`，整条路径放 `title`：
 * 一眼能认出是哪个文件，需要细节时再悬停。
 */
export function fileName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

/** 父目录：给「打开目录」用。没有分隔符时返回空串，让调用方禁用按钮而不是打开文件。 */
export function parentPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  return cut > 0 ? trimmed.slice(0, cut) : "";
}

/** 概览工具卡的展示数据：一个工具一行，只留「哪个版本在生效」。 */
export interface ToolBrief {
  tool: string;
  /** 生效版本；没有激活版本时退回第一个已安装版本。 */
  version: string | null;
  versionCount: number;
  active: boolean;
}

/**
 * 概览的工具摘要（M7-20）。
 *
 * 与已安装页同源：激活版本优先，其次第一个已安装版本。排序沿用 `mise ls` 的字母序，
 * 不按「最近使用」重排——本机没有可靠的最近使用时间，编一个只会误导。
 */
export function toolBriefs(tools: ToolInstall[], limit = Number.POSITIVE_INFINITY): ToolBrief[] {
  return tools.slice(0, limit).map((tool) => {
    const active = tool.versions.find((version) => version.active);
    const installed = tool.versions.filter((version) => version.installed);
    const head = active ?? installed[0] ?? tool.versions[0] ?? null;
    return {
      tool: tool.name,
      version: head?.version ?? null,
      versionCount: tool.versions.length,
      active: Boolean(active)
    };
  });
}

/**
 * 工具用途分类（M7-18）。安装页用它做入口，已安装页用它做筛选——同一套词，
 * 两个页面才能对上；分类目录数据在文件后面的「精选目录」一节。
 *
 * 顺序按「装一个项目时的决策顺序」：先选语言，再配工具链，
 * 然后是日常命令、数据与部署目标。与常见的「按软件品类平铺」不同，
 * 这也是它不长的原因——五个词各自回答一个具体问题。
 */
export type ToolCategory = "runtime" | "package" | "database" | "infra" | "cli";

export const TOOL_CATEGORY_ORDER: ToolCategory[] = [
  "runtime",
  "package",
  "cli",
  "database",
  "infra"
];

export const TOOL_CATEGORY_LABEL: Record<ToolCategory, string> = {
  runtime: "语言",
  package: "工具链",
  cli: "实用工具",
  database: "数据",
  infra: "基础设施"
};

export interface InstalledGroup {
  tool: string;
  versions: ToolVersion[];
  /** 组内处于激活状态的版本数；用来在组标题上说明「有几个全局默认」。 */
  activeCount: number;
}

/**
 * 已安装页每行的状态，只有三档。
 *
 * 「默认」= mise 当前解析到的版本；「已安装」= 下载了但没生效；
 * 「未安装」= 配置里请求了却没下载。更细的差别（请求的是范围、没有配置引用）
 * 放进行内说明，不扩成第四种状态：这一页要回答的是「哪个在生效」，
 * 不是把 `mise ls` 的每个字段都摆出来。
 */
export type InstalledStatus = "default" | "installed" | "missing";

export function installedStatus(version: ToolVersion): InstalledStatus {
  if (version.active) return "default";
  return version.installed ? "installed" : "missing";
}

/**
 * 行内说明：只写「版本号本身看不出来」的信息。
 *
 * 三条规则：
 * - 请求值与版本号相同（`1.4.5` 请求 `1.4.5`）不重复显示；
 * - 请求的是范围（`12`）或 `latest` 才值得写出来，它解释了版本号是怎么来的；
 * - 已下载但没有配置引用，要单独点出来——否则用户不知道这个版本为什么存在。
 */
export interface InstalledNote {
  text: string;
  tone: "muted" | "warning";
}

export function installedVersionNotes(version: ToolVersion): InstalledNote[] {
  const notes: InstalledNote[] = [];
  if (!version.installed) {
    notes.push({ text: "未安装", tone: "warning" });
  } else if (!version.source) {
    notes.push({ text: "无配置引用", tone: "muted" });
  }
  const requested = version.requestedVersion?.trim();
  if (requested && requested !== version.version) {
    notes.push({ text: `配置请求 ${requested}`, tone: "muted" });
  }
  return notes;
}

/**
 * 工具卡片右上角的副文案：只有多版本才需要说。
 *
 * 卡片里已经显示了当前生效的那一行与它的「默认」徽标，这里只补「还有几个」——
 * 再写「1 个默认」是把同一件事说两遍。未设默认时才点出异常。
 */
export function installedGroupNote(group: InstalledGroup): string | null {
  if (group.versions.length <= 1) return null;
  const count = `${group.versions.length} 个版本`;
  return group.activeCount > 0 ? count : `${count} · 未设默认`;
}

/**
 * 已安装版本的排序：默认在前，其余按版本号从新到旧。
 *
 * 页面分组与工具详情共用同一条规则——两处顺序不一致时，用户会以为看错了。
 */
export function compareInstalledVersions(a: ToolVersion, b: ToolVersion): number {
  return (
    Number(b.active) - Number(a.active) ||
    b.version.localeCompare(a.version, undefined, { numeric: true })
  );
}

/**
 * 已安装工具按名字分组（M7-11）。
 *
 * `mise ls --json` 本来就是 per-tool 结构，直接沿用即可；这里只做两件事：
 * 组内排序（激活的在前，其余按版本号从新到旧）与查询过滤。
 * 查询命中工具名时保留该工具的全部版本——用户搜的是工具，不是某个版本。
 */
export function installedGroups(
  tools: ToolInstall[],
  query = "",
  filter: InstalledFilter = "all"
): InstalledGroup[] {
  const needle = query.trim().toLowerCase();

  const groups: InstalledGroup[] = [];
  for (const tool of tools) {
    const nameHit = tool.name.toLowerCase().includes(needle);
    const versions = tool.versions
      .filter((version) => {
        if (needle === "") return true;
        if (nameHit) return true;
        return (
          version.version.toLowerCase().includes(needle) ||
          (version.installPath ?? "").toLowerCase().includes(needle) ||
          (version.source?.path ?? "").toLowerCase().includes(needle)
        );
      })
      .sort(compareInstalledVersions);

    if (versions.length === 0) continue;
    groups.push({
      tool: tool.name,
      versions,
      activeCount: versions.filter((version) => version.active).length
    });
  }

  return groups
    .filter((group) => matchesInstalledFilter(group, filter))
    .sort((a, b) => a.tool.localeCompare(b.tool));
}

/**
 * 已安装页的筛选档位：按**工具用途**分类，与安装页同一套分类（ADR-0040）。
 *
 * 之前按「多版本 / 无配置引用 / 未安装」分档，那是 mise 的内部状态，不是用户的分类：
 * 本机 7 个工具里「多版本」只有 1 个、「未安装」是 0 个，点进去不是空页就是只有一项。
 * 用户在这一页想知道的是「我装了哪些语言、哪些工具链」，所以档位改成用途分类；
 * 精选目录外的工具归入「其他」，不硬猜。
 *
 * 筛选作用在**工具**上，命中后仍显示该工具的全部版本——只留一行会让用户以为其它版本没了。
 */
export type InstalledFilter = "all" | ToolCategory | "other";

export const INSTALLED_FILTER_ORDER: InstalledFilter[] = ["all", ...TOOL_CATEGORY_ORDER, "other"];

export const INSTALLED_FILTER_LABEL: Record<InstalledFilter, string> = {
  all: "全部",
  ...TOOL_CATEGORY_LABEL,
  other: "其他"
};

function matchesInstalledFilter(group: InstalledGroup, filter: InstalledFilter): boolean {
  if (filter === "all") return true;
  const category = toolCategory(group.tool);
  return filter === "other" ? category === null : category === filter;
}

/** 每个档位的工具数，直接写在筛选按钮上，避免点进去才发现是空的。 */
export function installedFilterCounts(tools: ToolInstall[]): Record<InstalledFilter, number> {
  const groups = installedGroups(tools);
  const counts = Object.fromEntries(INSTALLED_FILTER_ORDER.map((key) => [key, 0])) as Record<
    InstalledFilter,
    number
  >;
  counts.all = groups.length;
  for (const group of groups) {
    counts[toolCategory(group.tool) ?? "other"] += 1;
  }
  return counts;
}

export interface InstalledFilterOption {
  key: InstalledFilter;
  label: string;
  count: number;
}

/**
 * 筛选按钮：`全部` 常驻，分类只在真有工具时出现。
 * 「数据 0」这类按钮除了说明自己没有数据，不提供任何信息，不占位置。
 */
export function installedFilterOptions(
  counts: Record<InstalledFilter, number>
): InstalledFilterOption[] {
  return INSTALLED_FILTER_ORDER.filter((key) => key === "all" || counts[key] > 0).map((key) => ({
    key,
    label: INSTALLED_FILTER_LABEL[key],
    count: counts[key]
  }));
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

/**
 * 范围标签只说结果，不复述「安装」——清单里每一项都要装。
 * `global` 写全局配置并成为默认版本，`installOnly` 只下载。
 */
export const SCOPE_LABEL: Record<Scope, string> = {
  global: "设为默认",
  installOnly: "仅安装"
};

export const EMPTY_BASKET: Basket = { schemaVersion: 1, items: [] };

/**
 * 范围说明只出现一次（清单顶部），不逐项重复。
 * 逐项解释「会不会写配置」会让配置说明盖过「要装什么」，而这件事只有一个开关。
 */
export function basketScopeNote(configDir: string | null): string {
  const target = configDir ? `（${configDir}）` : "";
  return `「设为默认」会由 mise 写入全局配置${target}；关掉就只下载，不改任何配置。`;
}

/**
 * 同一工具被多个版本同时设为默认时的冲突。
 *
 * 批量执行是串行的，最后一个 `mise use --global` 赢；这里只把「谁会生效」说清楚，
 * **不做自动取舍**——装哪个版本是用户的决定，界面只负责别让他意外。
 */
export interface ScopeConflict {
  tool: string;
  /** 参与冲突的清单项键，按清单顺序。 */
  keys: string[];
  /** 最后执行、因而最终生效的那一项。 */
  winnerKey: string;
  winnerSpec: string;
}

interface ScopedEntry {
  tool: string;
  scope: Scope;
  key: string;
  spec: string;
}

/** 清单与批量计划共用同一套冲突判定，避免两处说法不一致。 */
function conflictsOf(entries: ScopedEntry[]): ScopeConflict[] {
  const byTool = new Map<string, ScopedEntry[]>();
  for (const entry of entries) {
    if (entry.scope !== "global") continue;
    byTool.set(entry.tool, [...(byTool.get(entry.tool) ?? []), entry]);
  }

  return [...byTool.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([tool, group]) => ({
      tool,
      keys: group.map((entry) => entry.key),
      winnerKey: group[group.length - 1].key,
      winnerSpec: group[group.length - 1].spec
    }))
    .sort((a, b) => a.tool.localeCompare(b.tool));
}

export function basketScopeConflicts(basket: Basket): ScopeConflict[] {
  return conflictsOf(
    basket.items.map((item) => ({
      tool: item.tool,
      scope: item.scope,
      key: basketKey(item),
      spec: itemSpec(item)
    }))
  );
}

/** 批量计划里的同一判定：确认执行前再提醒一次，最后一项才生效。 */
export function batchScopeConflicts(plan: BatchPlan): ScopeConflict[] {
  return conflictsOf(
    plan.plans.map((entry) => ({
      tool: entry.tool,
      scope: entry.scope,
      key: entry.spec,
      spec: entry.spec
    }))
  );
}

/** 冲突提示：一行说清「有几个在争、谁生效」。具体是哪个版本，看列表最后一行。 */
export function scopeConflictNotes(conflicts: ScopeConflict[]): string[] {
  return conflicts.map(
    (conflict) =>
      `${conflict.tool} 有 ${conflict.keys.length} 个版本都设为默认；安装后只有最后一项生效。`
  );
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

/**
 * 批量结束后从清单移除成功项；失败、取消与未执行项保留，供重试。
 * 用 `basketKey` 匹配，因为同一工具可以有多个版本/发行版。
 */
export function basketAfterBatch(basket: Basket, succeededKeys: string[]): Basket {
  if (succeededKeys.length === 0) return basket;
  const done = new Set(succeededKeys);
  const items = basket.items.filter((item) => !done.has(basketKey(item)));
  return items.length === basket.items.length ? basket : { ...basket, items };
}

/** 展示用的工具规格，例如 `node@24.21.0`；未指定版本时标注由 mise 解析。 */
export function itemSpec(item: Pick<BasketItem, "tool" | "version" | "edition">): string {
  const tool = item.tool.trim();
  const version = trimmed(item.version);
  const edition = trimmed(item.edition);
  const base = version ? `${tool}@${version}` : `${tool}@latest`;
  // 发行版通常是版本号前缀（`temurin-25.0.4`），已经写在版本里就不再重复一遍。
  if (!edition || (version ?? "").startsWith(edition)) return base;
  return `${base}（${edition}）`;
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
  if (value === "tools") return "安装页";
  if (value === "onboarding") return "首启引导";
  if (value === "tray") return "托盘";
  if (value.startsWith("preset:")) return `组合模板 · ${value.slice("preset:".length)}`;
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

/**
 * 原子替换清单项（M7-06 / ADR-0037）。
 *
 * 判重键包含 version 与 edition，所以「改版本」不能直接用 `addItem`——那会变成两项。
 * 这里先按旧键移除、再按新规格加入，并**强制保留**原来的 `scope`：改版本不该顺手改范围。
 * 来源取并集，保证「从工具页加入、又在清单里改过版本」的项仍能追溯。
 */
export function replaceItem(basket: Basket, oldKey: string, next: BasketItem): Basket {
  const previous = basket.items.find((entry) => basketKey(entry) === oldKey);
  if (!previous) return addItem(basket, next);

  const merged: BasketItem = {
    ...next,
    scope: previous.scope,
    sources: [...new Set([...previous.sources, ...next.sources])].sort()
  };
  return addItem(removeItem(basket, oldKey), merged);
}

export function clearBasket(basket: Basket): Basket {
  return { ...basket, items: [] };
}

/** 摘要：数量 + 范围分布；范围决定会不会写全局配置，必须一眼可见。 */
export function basketSummary(basket: Basket): string {
  const total = basket.items.length;
  if (total === 0) return "还没有选择工具";
  const global = basket.items.filter((item) => item.scope === "global").length;
  if (global === 0) return `${total} 项 · 全部仅安装`;
  if (global === total) return `${total} 项 · 全部设为默认`;
  return `${total} 项 · ${global} 项设为默认`;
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
      return `本机未安装 ${item.tool}，将下载该版本。`;
    case "presentButNotDownloaded":
      return "配置里已请求该版本，但没有下载到本机；安装时会补下载。";
    case "otherVersionInstalled":
      return `本机已装 ${installed}；${target} 会作为另一个版本新增，不覆盖已装版本。`;
    case "versionRegression":
      return `本机已装 ${item.relatedVersion ?? installed}，${target} 更低；确认这是有意的版本回退再执行。`;
    case "editionDiffers":
      return `同版本已有其他发行版（已装 ${item.relatedVersion ?? installed}）；继续会在同一工具下并存两个发行版。`;
    case "editionUnknown":
      return `本机同版本装的是 ${item.relatedVersion ?? installed}，但清单项没有发行版信息；先确认发行版再执行。`;
    case "versionUnspecified":
      return `未指定版本，由 mise 解析 latest；本机已有 ${installed}，无法离线判断是否会新增。`;
    case "versionLine":
      return `配置请求的是版本线 ${target}，由 mise 在线解析该线最新版本（可能高于列表中点击的版本）；本机已有 ${installed || "无已装版本"}，执行前请确认。`;
  }
}

/** 整单汇总：数量 + 需要下载 + 会写配置的项数；预检的价值就在于执行前能看懂这些。 */
export function preflightSummary(report: PreflightReport): string {
  const { total, reuse, upgrade, verify } = report.summary;
  const fresh = report.summary.new;
  if (total === 0) return "清单为空，没有可预检的项。";

  const counts: string[] = [];
  if (reuse > 0) counts.push(`复用 ${reuse}`);
  if (fresh > 0) counts.push(`新装 ${fresh}`);
  if (upgrade > 0) counts.push(`升级 ${upgrade}`);
  if (verify > 0) counts.push(`需确认 ${verify}`);

  const downloads = fresh + upgrade;
  const tail = downloads > 0 ? ` · 下载 ${downloads} 项` : "";
  return `${counts.join(" · ")}${tail}`;
}

/**
 * 清单项里的一行短说明：只补「徽标看不出来」的后果，长句留给计划弹层。
 * 列表密度高，每条超过一行就会把「要装什么」挤掉。
 */
export function preflightShortNote(item: PreflightItem): string {
  switch (item.reason) {
    case "alreadyInstalled":
      return "已安装，不会重新下载";
    case "toolNotInstalled":
      return "本机未安装，将下载";
    case "presentButNotDownloaded":
      return "配置已请求，尚未下载";
    case "otherVersionInstalled":
      return "将新增版本，不覆盖已装";
    case "versionRegression":
      return "低于已装版本，确认是有意回退";
    case "editionDiffers":
      return "同版本已有其他发行版";
    case "editionUnknown":
      return "发行版未知，需确认";
    case "versionUnspecified":
      return "版本未指定，由 mise 解析 latest";
    case "versionLine":
      return `版本线请求 ${item.version ?? ""}，由 mise 解析具体版本`;
    default:
      return "准备安装";
  }
}

/** 「需确认」的短原因（M7-06）：顶部风险条只放得下一行，长句留给逐项说明。 */
export const PREFLIGHT_REASON_LABEL: Record<PreflightReason, string> = {
  alreadyInstalled: "已安装",
  toolNotInstalled: "本机没有该工具",
  presentButNotDownloaded: "尚未下载",
  otherVersionInstalled: "会并存另一个版本",
  versionRegression: "版本回退",
  editionDiffers: "发行版不同",
  editionUnknown: "发行版未指定",
  versionUnspecified: "版本未指定",
  versionLine: "版本线未指定具体版本"
};

/**
 * 风险条（M7-06）：执行前必须让用户先看到「有几项需要他判断、为什么」。
 *
 * 没有需确认项时返回 `null`——空风险条会变成噪音，也违背「不撒谎」：
 * 全都可自动判断时不该占用视线。
 */
export function preflightRiskNote(report: PreflightReport): string | null {
  const risky = report.items.filter((item) => item.kind === "verify");
  if (risky.length === 0) return null;
  const reasons = [...new Set(risky.map((item) => PREFLIGHT_REASON_LABEL[item.reason]))];
  return `需确认 ${risky.length} 项：${reasons.join(" / ")}`;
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
  if (plan.prepareArgs && plan.prepareArgs.length > 0) {
    return `版本线安装：${plan.display}；${target}。具体版本由 mise 在执行时按该线最新解析。`;
  }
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

export type BatchLogLine = {
  stream: "stdout" | "stderr";
  line: string;
  /** 进度行：替换同 key 的上一条，不追加。 */
  transient?: boolean;
  /** 进度行所属任务（行首 token，如 `java@…`、`mise`）。 */
  key?: string;
  /** 从进度行解析出的字节进度；解析失败时为空，不影响日志本身。 */
  progress?: BatchProgress | null;
};

export interface BatchProgress {
  received: number;
  total: number;
  /** 原始速度文本（如 `116 kB/s`），直接显示，不做单位换算。 */
  speed: string | null;
}

export type BatchDone = {
  cancelled: boolean;
  succeeded: number;
  failed: number;
  cancelledItems: number;
  skipped: number;
  /** 失败项的计划，用于「重试失败项」——重试仍走同一条计划/执行路径。 */
  failedPlans: InstallPlan[];
  /** 成功项的清单键：批次结束后从清单移除，失败/取消/未执行项保留。 */
  succeededKeys: string[];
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
      /** 已成功项的清单键：批次结束后据此从清单移除。 */
      succeededKeys: string[];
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
    succeededKeys: [],
    cancelRequested: false
  };
}

function appendLog(logs: BatchLogLine[], entry: BatchLogLine): BatchLogLine[] {
  const key = entry.key ?? batchLogKey(entry.line);
  const progress = entry.transient ? parseBatchProgress(entry.line) : null;
  const next = { ...entry, key, progress };
  if (!entry.transient) return trimLogs([...logs, next]);
  // 进度行替换同任务的上一条，位置不动：日志不会每 100ms 长一行。
  const index = key
    ? logs.findIndex((candidate) => candidate.transient && candidate.key === key)
    : -1;
  if (index >= 0) {
    const merged = [...logs];
    merged[index] = next;
    return merged;
  }
  return trimLogs([...logs, next]);
}

/**
 * 从 `1.6/141.3 MB · 116 kB/s` 这类进度行解析字节进度。
 *
 * mise 的格式可能随版本变化，所以解析失败只返回 null，界面退回纯文本，
 * 不让进度条成为「必须解析成功」的脆弱依赖。
 */
export function parseBatchProgress(line: string): BatchProgress | null {
  const match = /([\d.]+)\s*\/\s*([\d.]+)\s*(B|KB|MB|GB)\b/i.exec(line);
  if (!match) return null;
  const unit = match[3].toUpperCase();
  const scale = unit === "GB" ? 1024 ** 3 : unit === "MB" ? 1024 ** 2 : unit === "KB" ? 1024 : 1;
  const received = Math.round(Number(match[1]) * scale);
  const total = Math.round(Number(match[2]) * scale);
  if (!Number.isFinite(received) || !Number.isFinite(total) || total <= 0) return null;
  const speed = /([\d.]+)\s*(?:KB|MB|GB)\/s/i.exec(line)?.[0] ?? null;
  return { received: Math.min(received, total), total, speed };
}

function trimLogs(logs: BatchLogLine[]): BatchLogLine[] {
  return logs.length > MAX_BATCH_LOG_LINES ? logs.slice(logs.length - MAX_BATCH_LOG_LINES) : logs;
}

/**
 * 进度行首行的任务名（`java@temurin-25.0.5+8.0.LTS`、`mise`）。
 * 续行与「1.6/141.3 MB」这类字节行没有任务名，返回空串——它们已经与主行合并。
 */
export function batchLogKey(line: string): string {
  const first = line.split("\n")[0]?.trim() ?? "";
  const match = /^([A-Za-z][A-Za-z0-9_.@/+-]*)/.exec(first);
  return match?.[1] ?? "";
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
      failedPlans,
      succeededKeys: state.status === "running" ? state.succeededKeys : []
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
    return {
      ...state,
      logs: appendLog(state.logs, {
        stream: event.stream,
        line: event.line,
        transient: event.transient,
        key: batchLogKey(event.line)
      })
    };
  }

  const plan = state.plans[event.index];
  const failedPlans =
    event.status === "failed" && plan ? [...state.failedPlans, plan] : state.failedPlans;
  const succeededKeys =
    event.status === "succeeded" && plan
      ? [...state.succeededKeys, basketKey(plan)]
      : state.succeededKeys;
  const label =
    event.status === "succeeded"
      ? `✓ ${event.spec} 完成`
      : event.status === "cancelled"
        ? `■ ${event.spec} 已取消`
        : `✗ ${event.spec} 失败（退出码 ${event.exitCode ?? "未报告"}）`;
  return {
    ...state,
    failedPlans,
    succeededKeys,
    // 该项已经结束：移除它的进度行，否则日志里会留下「还在下载」的假象。
    logs: appendLog(
      state.logs.filter((entry) => !(entry.transient && entry.key === event.spec)),
      {
        stream: event.status === "failed" ? "stderr" : "stdout",
        line: label
    })
  };
}

/** 确认前的汇总：数量、下载与写配置次数必须一眼可见。 */
export function batchPlanNote(plan: BatchPlan): string {
  const { summary } = plan;
  const parts = [`${summary.total} 项`];
  if (summary.reuse) parts.push(`复用 ${summary.reuse}`);
  if (summary.new) parts.push(`新装 ${summary.new}`);
  if (summary.upgrade) parts.push(`升级 ${summary.upgrade}`);
  if (summary.verify) parts.push(`需确认 ${summary.verify}`);
  if (plan.downloads) parts.push(`下载 ${plan.downloads} 项`);
  if (plan.configWrites) parts.push(`写入配置 ${plan.configWrites} 项`);
  return parts.join(" · ");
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
 * 版本通道（M7-19）：LTS / 稳定 / 预发布。
 *
 * `mise ls-remote` 只给版本号与日期，没有 LTS 字段；这里按各工具**公开的约定**推断，
 * 只对规则明确的工具给 LTS 标记。没有 LTS 概念的工具（python、go、rust…）不硬造一档，
 * 只区分「稳定」与「预发布」——否则用户会以为标出来的就是官方长期支持。
 */
export type VersionChannel = "lts" | "stable" | "prerelease";

export type VersionFilter = "all" | "stable" | "lts";

export interface LtsRule {
  /** 界面上解释判定依据，避免用户把「我们的推断」当成官方承诺。 */
  note: string;
  isLts: (major: number) => boolean;
}

const LTS_RULES: Record<string, LtsRule> = {
  node: {
    note: "Node.js 的偶数主版本进入 LTS（4、6、8…）",
    isLts: (major) => major >= 4 && major % 2 === 0
  },
  nodejs: {
    note: "Node.js 的偶数主版本进入 LTS（4、6、8…）",
    isLts: (major) => major >= 4 && major % 2 === 0
  },
  java: {
    note: "Java 的 LTS 为 8、11、17、21、25…（17 起每 4 个主版本一个）",
    isLts: (major) => major === 8 || major === 11 || (major >= 17 && (major - 17) % 4 === 0)
  },
  dotnet: {
    note: ".NET 的偶数主版本是 LTS（6、8、10…）",
    isLts: (major) => major >= 6 && major % 2 === 0
  }
};

/** 该工具有没有可依据的 LTS 约定；没有时界面不出现 LTS 筛选项。 */
export function ltsRule(tool: string): LtsRule | null {
  return LTS_RULES[tool.trim().toLowerCase()] ?? null;
}

/**
 * 从版本号取主版本。
 *
 * Java 8 的旧写法是 `1.8.0_292`，先处理这一种，否则会取到 1；
 * 带发行版前缀的 `temurin-21.0.5+11` 取第一个数字，即 21。
 */
export function majorVersion(version: string): number | null {
  const legacy = version.match(/^1\.(\d+)/);
  if (legacy) return Number(legacy[1]);
  const match = version.match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

/**
 * 预发布版本的命名：`-alpha.1`、`-beta2`、`-rc1`、`nightly-…`，
 * 以及 Python 的 `3.14.0a1`、Go 的 `1.24rc1` 这类无分隔符写法。
 */
const PRERELEASE_PATTERN =
  /(?:^|[.\-_])(alpha|beta|rc|pre|preview|dev|nightly|snapshot|canary|next|edge)(?:[.\-_]|\d|$)|(?:alpha|beta|rc)\d+$|^\d+\.\d+\.\d+[ab]\d+$/i;

export function isPrereleaseVersion(version: string): boolean {
  return PRERELEASE_PATTERN.test(version);
}

export function versionChannel(tool: string, version: string): VersionChannel {
  if (isPrereleaseVersion(version)) return "prerelease";
  const rule = ltsRule(tool);
  if (rule) {
    const major = majorVersion(version);
    if (major !== null && rule.isLts(major)) return "lts";
  }
  return "stable";
}

/**
 * 每个筛选项的数量。
 *
 * 「稳定版」是版本数（含 LTS）；「LTS」是**版本线数**（按主版本去重）——
 * 筛选后每个 LTS 线只列最新补丁，计数必须和列表条数一致，否则按钮写 470、列表只有 12 条。
 */
export function versionChannelCounts(
  versions: RemoteVersion[],
  tool: string
): Record<VersionFilter, number> {
  const counts: Record<VersionFilter, number> = { all: versions.length, stable: 0, lts: 0 };
  const ltsMajors = new Set<number>();
  for (const entry of versions) {
    const channel = versionChannel(tool, entry.version);
    if (channel !== "prerelease") counts.stable += 1;
    if (channel === "lts") {
      const major = majorVersion(entry.version);
      if (major !== null) ltsMajors.add(major);
    }
  }
  counts.lts = ltsMajors.size;
  return counts;
}

/**
 * LTS 筛选把每个主版本折叠成一条。
 *
 * `versions` 进这里之前已按版本倒序，所以每个主版本遇到的第一条就是该线最新补丁；
 * 用户要装 LTS 时关心的是「哪条线、装哪一版」，470 个补丁平铺只会让人继续翻。
 * 需要某个具体旧补丁时，用「全部」加版本号过滤。
 */
export function filterRemoteVersions(
  versions: RemoteVersion[],
  tool: string,
  filter: VersionFilter
): RemoteVersion[] {
  if (filter === "all") return versions;
  if (filter === "lts") {
    const latestByMajor = new Map<number, RemoteVersion>();
    for (const entry of versions) {
      if (versionChannel(tool, entry.version) !== "lts") continue;
      const major = majorVersion(entry.version);
      if (major === null || latestByMajor.has(major)) continue;
      latestByMajor.set(major, entry);
    }
    return [...latestByMajor.values()];
  }
  return versions.filter((entry) => versionChannel(tool, entry.version) !== "prerelease");
}

/**
 * 下拉框的选项顺序（M7-05）：版本多的发行版排前面，默认发行版始终垫底。
 *
 * `editionGroups` 的字母序对「找常用的那个实现」没有帮助——java 有 53 个发行版，
 * 用户最可能选的是版本最全的那几个。这里只排序，不改分组本身。
 *
 * 界面不再用一段话罗列「共有几个、分别是什么」（M7-21）：53 个发行版铺成文字是
 * 一堵墙。数量写在选择器旁，全部发行版在下拉里，选中后才列版本。
 */
export function editionOptions(groups: EditionGroup[]): EditionGroup[] {
  return [...groups].sort((a, b) => {
    if (a.edition === null) return 1;
    if (b.edition === null) return -1;
    return b.versions.length - a.versions.length || a.edition.localeCompare(b.edition);
  });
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
        note: "官方脚本会把 mise 安装到用户目录；完成后按提示启用 shell 集成。"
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
 * 安装页的精选分类（M7-18）。
 *
 * `mise registry` 有 1084 个工具，按字母序平铺等于没有列表：第一屏全是 `1password`、
 * `aapt2` 这类冷门项。分类只覆盖开发者常用的 80 个，顺序按常用度而不是字母；
 * 其余工具仍可通过搜索与「浏览全部」到达——**分类是入口，不是白名单**。
 *
 * 同一套分类也用于「已安装」页的筛选，所以枚举与顺序定义在上面的
 * `ToolCategory` 一节，这里只放目录数据。
 */
/** 精选目录：同一分类内常用的排前面，不按字母。 */
const CATALOG_BY_CATEGORY: Record<ToolCategory, string[]> = {
  runtime: [
    "node",
    "bun",
    "deno",
    "python",
    "java",
    "go",
    "rust",
    "ruby",
    "php",
    "dotnet",
    "kotlin",
    "scala",
    "elixir",
    "erlang",
    "zig",
    "lua",
    "julia",
    "swift",
    "dart",
    "flutter",
    "graalvm"
  ],
  package: [
    "pnpm",
    "npm",
    "yarn",
    "uv",
    "poetry",
    "pipx",
    "maven",
    "gradle",
    "cmake",
    "make",
    "ninja",
    "just",
    "bazel",
    "meson"
  ],
  database: ["postgres", "mysql", "redis", "sqlite", "mongodb", "clickhouse", "cockroach"],
  infra: [
    "terraform",
    "opentofu",
    "kubectl",
    "helm",
    "docker-cli",
    "docker-compose",
    "aws",
    "gcloud",
    "azure",
    "argocd",
    "k9s",
    "kind",
    "minikube",
    "podman",
    "lazydocker"
  ],
  cli: [
    "ripgrep",
    "fd",
    "bat",
    "fzf",
    "jq",
    "yq",
    "github-cli",
    "git-lfs",
    "tmux",
    "neovim",
    "vim",
    "age",
    "7z",
    "hugo",
    "typst",
    "pandoc",
    "ffmpeg",
    "imagemagick",
    "httpie-go",
    "shellcheck",
    "shfmt",
    "actionlint",
    "act"
  ]
};

export const TOOL_CATALOG: { tool: string; category: ToolCategory }[] = TOOL_CATEGORY_ORDER.flatMap(
  (category) => CATALOG_BY_CATEGORY[category].map((tool) => ({ tool, category }))
);

const CATALOG_CATEGORY = new Map(TOOL_CATALOG.map((entry) => [entry.tool, entry.category]));

/**
 * 工具名 → 分类。精选目录只覆盖常用工具，其余返回 `null`（已安装页归入「其他」）。
 *
 * 不做名字猜测：`github:owner/repo` 这类来源名无法从字面判断用途，
 * 猜错比不分类更糟——用户会以为「数据」里真的只有这些。
 */
export function toolCategory(tool: string): ToolCategory | null {
  return CATALOG_CATEGORY.get(tool) ?? null;
}

export interface CatalogGroup {
  category: ToolCategory;
  label: string;
  tools: RegistryTool[];
}

/**
 * 把精选目录对到 registry 的真实数据上。
 *
 * 目录里可能有不存在的工具（registry 随 mise 版本变化），直接跳过，不补造条目。
 */
export function catalogGroups(registry: RegistryTool[]): CatalogGroup[] {
  const byName = new Map(registry.map((tool) => [tool.short, tool]));
  return TOOL_CATEGORY_ORDER.map((category) => ({
    category,
    label: TOOL_CATEGORY_LABEL[category],
    tools: CATALOG_BY_CATEGORY[category]
      .map((name) => byName.get(name))
      .filter((tool): tool is RegistryTool => Boolean(tool))
  })).filter((group) => group.tools.length > 0);
}

/** 精选视图的条目：`all` 按分类顺序展开，其余只取该分类。 */
export function filterCatalog(
  groups: CatalogGroup[],
  category: ToolCategory | "all"
): RegistryTool[] {
  if (category === "all") return groups.flatMap((group) => group.tools);
  return groups.find((group) => group.category === category)?.tools ?? [];
}

/**
 * 精选视图的说明：既说清这里有多少，也说清 registry 里还有多少。
 *
 * `shown` 小于 `count` 时补一句「先显示 N 个」——首启只列前 24 条，
 * 不写清楚会让人以为精选只有这些。
 */
export function catalogNote(count: number, registryTotal: number, shown = count): string {
  const head =
    shown < count ? `精选 ${count} 个常用工具，先显示 ${shown} 个` : `精选 ${count} 个常用工具`;
  return `${head}；registry 共 ${registryTotal} 个，可搜索全部。`;
}

/** 全量浏览的说明：说清已显示多少、总数多少。 */
export function browseNote(shown: number, total: number): string {
  return shown >= total
    ? `registry 共 ${total} 个工具。`
    : `registry 共 ${total} 个工具，已显示 ${shown} 个。`;
}

/**
 * 过滤 registry：名字直接命中优先，其次是别名 / 可执行文件命中，最后按字母序。
 *
 * 空查询不做「随机热门」——产品还没有热度数据，假装有排序会误导。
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

/**
 * 命中原因（M7-04 / P2-6）：解释「为什么搜 python 会出来 pulumi」。
 *
 * `registryMatches` 会按别名与可执行文件匹配，但列表里不写原因时看起来像乱序。
 * 只做展示，不参与排序——排序仍由 `registryMatches` 决定，避免两套规则打架。
 */
export function registryMatchReason(
  tool: RegistryTool,
  query: string
): { kind: "name" | "alias" | "bin"; value: string } | null {
  const needle = query.trim().toLowerCase();
  if (needle === "") return null;

  if (tool.short.toLowerCase().includes(needle)) return { kind: "name", value: tool.short };

  const alias = tool.aliases.find((value) => value.toLowerCase().includes(needle));
  if (alias) return { kind: "alias", value: alias };

  const bin = tool.bins.find((value) => value.toLowerCase().includes(needle));
  if (bin) return { kind: "bin", value: bin };

  return null;
}

/** 命中原因的展示文案；`name` 命中不必解释（用户搜的就是名字）。 */
export function registryMatchNote(
  reason: ReturnType<typeof registryMatchReason>
): string | null {
  if (!reason || reason.kind === "name") return null;
  return reason.kind === "alias" ? `匹配：别名 ${reason.value}` : `匹配：可执行文件 ${reason.value}`;
}

/** 挑选步骤的计数文案：说清「匹配到多少、只显示多少」，不让用户以为列表到底了。 */
export function registrySummary(matched: number, shown: number, query: string): string {
  const needle = query.trim();
  if (needle === "") {
    return matched === 0
      ? "mise registry 没有返回任何工具。"
      : `共 ${matched} 个可安装工具，先显示 ${shown} 个。`;
  }
  if (matched === 0) return `没有匹配「${needle}」的工具。`;
  if (matched <= shown) return `匹配「${needle}」的 ${matched} 个工具。`;
  return `匹配「${needle}」的 ${matched} 个工具，先显示 ${shown} 个。`;
}

/** 首启结束时的清单提示：加入清单 ≠ 安装，这句话必须在完成页出现。 */
export function onboardingBasketNote(count: number): string {
  if (count === 0) return "清单还是空的：可在「安装」页继续选择。";
  return `清单已有 ${count} 项；安装前需要在清单里确认一次计划。`;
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
  "或从组合模板开始：它只是起点，加入清单后仍需确认安装。";

/** 组合读不出来时的说明：区块隐藏，但不阻塞首启（首启核心是挑单个工具）。 */
export const ONBOARDING_PRESET_UNAVAILABLE = "组合模板暂时不可用；不影响单独选择工具。";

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
  "复制不等于执行：这些命令需要在项目根目录手动运行，属于项目级写入（修改项目的 mise.toml），不影响全局配置。";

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
      return `项目要求 ${wanted}，当前激活 ${active ?? "另一个版本"}；可在项目根目录切换。`;
    case "notActivated":
      return `本机已安装 ${installedList(diff.installedVersions)}，但未激活；在项目根目录执行一次 mise use 后生效。`;
    case "notInstalled":
      return `本机未安装 ${diff.tool}；项目要求 ${wanted}。`;
    case "notDownloaded":
      return `配置请求了 ${wanted}，但本机未下载；安装后才能生效。`;
    case "editionDiffers":
      return `同版本已有其它发行版（已装 ${installedList(diff.installedVersions)}）；请求没写发行版或发行版不同，无法确认是否满足。`;
    case "unsupportedValue":
      return `配置值无法解析为版本字符串，不做推测：${diff.requestRaw}`;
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
  "只记录本应用发起的安装与工具升级动作，保存在应用数据目录的 history.sqlite3；不上报，也不读取 mise 的其他使用记录。";

/** 空态必须说明「为什么是空的」，而不是只显示一行占位。 */
export const HISTORY_EMPTY_TEXT = "还没有操作记录。完成一次安装后，这里会显示时间、动作、结果与退出码。";

/** 导出前提示：内容含本机工具名与版本，分享前必须自查（ADR-0030）。 */
export const HISTORY_EXPORT_WARNING = "导出前提示：会包含本机工具名与路径，请自行检查。";

/** 动作类型：只有「本应用发起的安装」这两种，未知类型如实显示原值。 */
export function historyKindLabel(kind: string): string {
  if (kind === "install") return "单项安装";
  if (kind === "batch") return "批量安装";
  if (kind === "upgrade") return "工具升级";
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
  "从 GitHub 官方发布下载 zip，校验 SHA-256 后解压到 %LOCALAPPDATA%\\mise\\bin，并加入用户 PATH。安装结果为独立安装，可用 mise self-update 升级；已有 mise 时不覆盖。";

/** 「自己装」的 `?` 说明：与一键安装同源，只是手动执行。 */
export const MISE_MANUAL_HINT =
  "该命令会查询最新版本、下载 windows-x64 zip 并解压到 %LOCALAPPDATA%，不执行远程脚本。解压后仍需把 %LOCALAPPDATA%\\mise\\bin 加入 PATH。";

/** 手动安装命令（PowerShell）。与一键安装取同一个官方产物。 */
export const MISE_MANUAL_COMMAND = [
  "$r = irm https://api.github.com/repos/jdx/mise/releases/latest",
  '$a = $r.assets | ? { $_.name -like "*windows-x64.zip" } | select -First 1',
  'irm $a.browser_download_url -OutFile "$env:TEMP\\mise.zip"',
  'Expand-Archive "$env:TEMP\\mise.zip" "$env:LOCALAPPDATA" -Force'
].join("\n");

/** 首启「未装 mise」的一句话：不再解释应用与 mise 的关系。 */
export const ONBOARDING_MISSING_LEAD = "本机尚未安装 mise。选择一种方式安装，完成后返回继续。";

// ---------------------------------------------------------------------------
// 工具更新与一键升级（M11）
//
// 检查与执行在 Rust（`crates/mise-core/src/updates.rs`）；这里只负责：
// 把“当前请求 / 目标版本 / 版本线”翻译成中文、把用户选择映射成升级选择，
// 以及把推送事件折成界面状态。
// ---------------------------------------------------------------------------

export const UPDATE_POLICY_LABEL: Record<UpdatePolicy, string> = {
  latest: "跟随最新版",
  line: "跟随版本线",
  channel: "跟随通道",
  exact: "精确锁定"
};

export function updatePolicyText(update: Pick<ToolUpdate, "policy" | "requested" | "lineRequest">): string {
  if (update.policy === "latest") return "跟随最新版";
  if (update.policy === "channel") return `跟随通道 ${update.requested}`;
  if (update.policy === "exact") {
    return update.lineRequest
      ? `精确锁定 ${update.requested}（可改为跟随 ${update.lineRequest} 线）`
      : `精确锁定 ${update.requested}`;
  }
  return `跟随 ${update.requested} 线`;
}

/** 卡片上的短策略标签：只补目标版本看不出来的升级范围，长说明留给详情与计划。 */
export function updatePolicyShort(update: Pick<ToolUpdate, "policy" | "requested" | "lineRequest">): string {
  if (update.policy === "latest") return "跟随最新版";
  if (update.policy === "exact") {
    return update.lineRequest ? `可改为跟随 ${update.lineRequest} 线` : "精确锁定";
  }
  if (update.policy === "channel") return `跟随 ${update.requested}`;
  return `跟随 ${update.requested} 线`;
}

export function updateTargetLabel(item: Pick<ToolUpdate | LineCandidate, "current" | "target">): string {
  return `${item.current} → ${item.target}`;
}

/** 当前状态的更新报告（检查中的旧结果 / 失败前的旧结果都算可用）。 */
export function currentUpdateReport(updates: UpdateState): UpdateReport | null {
  if (updates.status === "ready") return updates.report;
  if (updates.status === "checking" || updates.status === "error") {
    return updates.previous ?? null;
  }
  return null;
}

/** 只有手动检查失败才在页面展示更新检查错误；启动失败静默降级（ADR-0052）。 */
export function updateErrorVisible(updates: UpdateState): boolean {
  return updates.status === "error" && updates.trigger === "manual";
}

/**
 * 主次分离（ADR-0056）：主提示只数当前范围的升级项；
 * 新版本线属于可选升级，单独用次要提示呈现，不与补丁升级混成一个数字。
 */
export function updateSummaryText(report: UpdateReport): string {
  const items = report.items.length;
  const lines = report.lineCandidates.length;
  if (items > 0) return `${items} 项可升级`;
  if (lines > 0) return `${lines} 个新版本线可选`;
  return "所有工具都是最新版本";
}

/** 主提示的摘要：只列当前范围升级项，目标版本必须直接可见。 */
export function updateTodoNote(report: UpdateReport, limit = 2): string {
  if (report.items.length === 0) {
    return report.lineCandidates.length > 0
      ? "当前范围没有补丁升级；新版本线属于可选升级。"
      : "所有工具都是最新版本。";
  }
  const parts = report.items
    .slice(0, limit)
    .map((item) => `${item.tool} ${item.current} → ${item.target}`);
  if (report.items.length > limit) parts.push(`另有 ${report.items.length - limit} 项`);
  return `${parts.join(" · ")}。默认只升当前范围。`;
}

/** 次要提示的摘要：只列跨版本线候选，不进入主提醒计数。 */
export function updateLineSummary(report: UpdateReport, limit = 2): string | null {
  if (report.lineCandidates.length === 0) return null;
  const parts = report.lineCandidates
    .slice(0, limit)
    .map((candidate) => `${candidate.tool} ${candidate.targetLine} 线（${candidate.target}）`);
  if (report.lineCandidates.length > limit) {
    parts.push(`另有 ${report.lineCandidates.length - limit} 个新版本线`);
  }
  return parts.join("、");
}

/** 概览次要提示的完整句子；没有候选时返回空串。 */
export function updateLineNote(report: UpdateReport, limit = 2): string {
  const summary = updateLineSummary(report, limit);
  return summary ? `另有 ${report.lineCandidates.length} 个新版本线可选：${summary}。` : "";
}

const sameToolName = (left: string, right: string): boolean =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

/** 把升级项 / 跨线候选转成可持久化的忽略记录（只记录当前目标）。 */
export function ignoredEntryForUpdate(item: Pick<ToolUpdate, "tool" | "target">): IgnoredUpdate {
  return { tool: item.tool, kind: "item", target: item.target, targetLine: null };
}

export function ignoredEntryForCandidate(
  candidate: Pick<LineCandidate, "tool" | "target" | "targetLine">
): IgnoredUpdate {
  return {
    tool: candidate.tool,
    kind: "line",
    target: candidate.target,
    targetLine: candidate.targetLine
  };
}

export function ignoredUpdateMatchesItem(
  entry: IgnoredUpdate,
  item: Pick<ToolUpdate, "tool" | "target">
): boolean {
  return (
    entry.kind === "item" &&
    sameToolName(entry.tool, item.tool) &&
    entry.target.trim() === item.target.trim()
  );
}

export function ignoredUpdateMatchesCandidate(
  entry: IgnoredUpdate,
  candidate: Pick<LineCandidate, "tool" | "target" | "targetLine">
): boolean {
  return (
    entry.kind === "line" &&
    sameToolName(entry.tool, candidate.tool) &&
    entry.target.trim() === candidate.target.trim() &&
    (entry.targetLine ?? "").trim().toLowerCase() === candidate.targetLine.trim().toLowerCase()
  );
}

/** 从检查结果里去掉已忽略的提示：目标版本变化后匹配失效，提示重新出现。 */
export function filterUpdateReport(
  report: UpdateReport,
  ignored: readonly IgnoredUpdate[]
): UpdateReport {
  if (ignored.length === 0) return report;
  const items = report.items.filter(
    (item) => !ignored.some((entry) => ignoredUpdateMatchesItem(entry, item))
  );
  const lineCandidates = report.lineCandidates.filter(
    (candidate) => !ignored.some((entry) => ignoredUpdateMatchesCandidate(entry, candidate))
  );
  if (items.length === report.items.length && lineCandidates.length === report.lineCandidates.length) {
    return report;
  }
  return { ...report, items, lineCandidates };
}

/** 当前报告里确实被忽略的条目数（用于「已忽略 N 项」提示，不虚报陈旧记录）。 */
export function ignoredMatchesForReport(
  report: UpdateReport,
  ignored: readonly IgnoredUpdate[]
): IgnoredUpdate[] {
  return ignored.filter(
    (entry) =>
      (entry.kind === "item" &&
        report.items.some((item) => ignoredUpdateMatchesItem(entry, item))) ||
      (entry.kind === "line" &&
        report.lineCandidates.some((candidate) =>
          ignoredUpdateMatchesCandidate(entry, candidate)
        ))
  );
}

/** 把忽略记录应用到检查状态：保留错误、检查中与上次结果语义。 */
export function applyIgnoredUpdates(
  updates: UpdateState,
  ignored: readonly IgnoredUpdate[]
): UpdateState {
  if (ignored.length === 0) return updates;
  if (updates.status === "ready") {
    const report = filterUpdateReport(updates.report, ignored);
    return report === updates.report ? updates : { ...updates, report };
  }
  if (updates.status === "checking" || updates.status === "error") {
    if (!updates.previous) return updates;
    const previous = filterUpdateReport(updates.previous, ignored);
    return previous === updates.previous ? updates : { ...updates, previous };
  }
  return updates;
}

/** 设置页里展示一条忽略记录：`node 24.24.0` / `maven 3.10.3（3.10 线）`。 */
export function ignoredUpdateLabel(entry: IgnoredUpdate): string {
  const line = entry.kind === "line" && entry.targetLine ? `（${entry.targetLine} 线）` : "";
  return `${entry.tool} ${entry.target}${line}`;
}

/**
 * 单工具入口只返回该工具对应的升级指引（ADR-0056）：
 * - 指定 `candidateLine`：只留那条跨版本线候选；
 * - 未指定：有当前范围升级项就只留该项；没有时才回退到该工具的新版本线候选。
 */
export function scopeUpdateReport(
  report: UpdateReport,
  focus: UpgradeFocus | null | undefined
): UpdateReport {
  if (!focus) return report;
  const tool = focus.tool;
  const warnings = report.warnings.filter((warning) =>
    warning.toLowerCase().includes(tool.trim().toLowerCase())
  );
  if (focus.candidateLine) {
    const line = focus.candidateLine.trim().toLowerCase();
    return {
      items: [],
      lineCandidates: report.lineCandidates.filter(
        (candidate) =>
          sameToolName(candidate.tool, tool) &&
          candidate.targetLine.trim().toLowerCase() === line
      ),
      warnings
    };
  }
  const items = report.items.filter((item) => sameToolName(item.tool, tool));
  if (items.length > 0) {
    return { items, lineCandidates: [], warnings };
  }
  return {
    items: [],
    lineCandidates: report.lineCandidates.filter((candidate) =>
      sameToolName(candidate.tool, tool)
    ),
    warnings
  };
}

export function updateForTool(
  report: UpdateReport,
  tool: string
): { item: ToolUpdate | null; candidates: LineCandidate[] } {
  const key = tool.trim().toLowerCase();
  return {
    item: report.items.find((entry) => entry.tool.toLowerCase() === key) ?? null,
    candidates: report.lineCandidates.filter((entry) => entry.tool.toLowerCase() === key)
  };
}

export function updateKey(tool: string): string {
  return `item:${tool.toLowerCase()}`;
}

export function lineCandidateKey(candidate: Pick<LineCandidate, "tool" | "targetLine">): string {
  return `line:${candidate.tool.toLowerCase()}:${candidate.targetLine}`;
}

export type ExactUpgradeChoice = "line" | "keep";

export function upgradeKeyTool(key: string, report: UpdateReport): string | null {
  if (key.startsWith("item:")) {
    const item = report.items.find((entry) => updateKey(entry.tool) === key);
    return item?.tool ?? null;
  }
  if (key.startsWith("line:")) {
    const candidate = report.lineCandidates.find((entry) => lineCandidateKey(entry) === key);
    return candidate?.tool ?? null;
  }
  return null;
}

/** 默认只选中当前请求/同线可升级项；跨版本线候选默认不选中（M11）。 */
export function defaultUpgradeKeys(report: UpdateReport, focus?: { tool: string; candidateLine?: string } | null): Set<string> {
  if (focus) {
    const key = focus.candidateLine
      ? `line:${focus.tool.toLowerCase()}:${focus.candidateLine}`
      : updateKey(focus.tool);
    if (report.items.some((item) => updateKey(item.tool) === key) ||
        report.lineCandidates.some((item) => lineCandidateKey(item) === key)) {
      return new Set([key]);
    }
    // 卡片上的“有新版本线”入口没有同线更新时，直接选中该工具的新版本线。
    const fallback = report.lineCandidates.find((item) => item.tool.toLowerCase() === focus.tool.toLowerCase());
    return fallback ? new Set([lineCandidateKey(fallback)]) : new Set();
  }
  return new Set(report.items.map((item) => updateKey(item.tool)));
}

/** 同一工具只能选一个升级目标：跨线候选与同线升级互斥。 */
export function toggleUpgradeKey(report: UpdateReport, selected: Set<string>, key: string): Set<string> {
  const tool = upgradeKeyTool(key, report);
  const next = new Set(selected);
  if (next.has(key)) {
    next.delete(key);
    return next;
  }
  if (tool) {
    for (const existing of [...next]) {
      if (upgradeKeyTool(existing, report)?.toLowerCase() === tool.toLowerCase()) {
        next.delete(existing);
      }
    }
  }
  next.add(key);
  return next;
}

export function buildUpgradeSelections(
  report: UpdateReport,
  selected: Iterable<string>,
  exactChoice: Record<string, ExactUpgradeChoice> = {}
): UpgradeSelection[] {
  const keys = new Set(selected);
  const selections: UpgradeSelection[] = [];
  for (const item of report.items) {
    if (!keys.has(updateKey(item.tool))) continue;
    if (item.policy === "exact" && item.lineRequest) {
      const choice = exactChoice[item.tool.toLowerCase()] ?? "keep";
      selections.push({
        tool: item.tool,
        mode: choice === "keep" ? "exact" : "line",
        lineRequest: item.lineRequest,
        current: item.current,
        expectedTarget: item.target
      });
    } else {
      selections.push({
        tool: item.tool,
        mode: "request",
        lineRequest: null,
        current: item.current,
        expectedTarget: item.target
      });
    }
  }
  for (const candidate of report.lineCandidates) {
    if (!keys.has(lineCandidateKey(candidate))) continue;
    selections.push({
      tool: candidate.tool,
      mode: "line",
      lineRequest: candidate.targetLine,
      current: candidate.current,
      expectedTarget: candidate.target
    });
  }
  return selections;
}

export function upgradePlanNote(plan: UpgradePlan): string {
  const parts = [`${plan.items.length} 项升级`];
  if (plan.writesConfig > 0) {
    parts.push(`写入配置 ${plan.writesConfig} 项`);
  } else {
    parts.push("不改配置请求");
  }
  return parts.join(" · ");
}

export function upgradePlanItemNote(item: UpgradePlanItem): string {
  if (item.nextRequest) {
    return item.mode === "exact"
      ? `保持精确锁定：${item.requested} → ${item.nextRequest}`
      : `配置请求：${item.requested} → ${item.nextRequest}`;
  }
  return `配置请求不变（${item.requested}）`;
}

export function upgradePlanTargetLocation(item: UpgradePlanItem): string | null {
  if (!item.writesConfig) return null;
  return item.targetConfig ? `写入 ${item.targetConfig}` : "写入全局配置（路径未报告）";
}

export type UpgradeLogLine = {
  stream: "stdout" | "stderr";
  line: string;
  transient?: boolean;
  key?: string;
};

export type UpgradeResultSummary = {
  cancelled: boolean;
  succeeded: number;
  failed: number;
  cancelledItems: number;
  skipped: number;
  failedTools: string[];
  configReports: ConfigChangeReport[];
};

export type UpgradeState =
  | { status: "select" }
  | { status: "planning"; selections: UpgradeSelection[] }
  | { status: "confirm"; selections: UpgradeSelection[]; plan: UpgradePlan }
  | {
      status: "running";
      selections: UpgradeSelection[];
      plan: UpgradePlan;
      index: number;
      total: number;
      tool: string;
      current: string;
      target: string;
      logs: UpgradeLogLine[];
      failedTools: string[];
      succeededTools: string[];
      cancelRequested: boolean;
    }
  | { status: "done"; selections: UpgradeSelection[]; plan: UpgradePlan; result: UpgradeResultSummary }
  | { status: "error"; selections?: UpgradeSelection[]; plan?: UpgradePlan | null; message: string };

export function upgradeStarted(selections: UpgradeSelection[], plan: UpgradePlan): UpgradeState {
  return {
    status: "running",
    selections,
    plan,
    index: 0,
    total: plan.items.length,
    tool: "",
    current: "",
    target: "",
    logs: [],
    failedTools: [],
    succeededTools: [],
    cancelRequested: false
  };
}

export function applyUpgradeEvent(state: UpgradeState, event: UpgradeEvent): UpgradeState {
  if (event.kind === "failed") {
    return {
      status: "error",
      selections: state.status === "running" ? state.selections : undefined,
      plan: state.status === "running" ? state.plan : undefined,
      message: event.message
    };
  }
  if (event.kind === "done") {
    if (state.status !== "running") return state;
    return {
      status: "done",
      selections: state.selections,
      plan: state.plan,
      result: {
        cancelled: event.cancelled,
        succeeded: event.succeeded,
        failed: event.failed,
        cancelledItems: event.cancelledItems,
        skipped: event.skipped,
        failedTools: state.failedTools,
        configReports: event.configReports ?? []
      }
    };
  }
  if (state.status !== "running") return state;

  if (event.kind === "started") {
    return {
      ...state,
      index: event.index,
      total: event.total,
      tool: event.tool,
      current: event.current,
      target: event.target,
      logs: trimLogs([
        ...state.logs,
        { stream: "stdout", line: `▶ ${event.command}` }
      ])
    };
  }
  if (event.kind === "line") {
    const key = batchLogKey(event.line);
    const entry: UpgradeLogLine = {
      stream: event.stream,
      line: event.line,
      transient: event.transient,
      key
    };
    if (!entry.transient) {
      return { ...state, logs: trimLogs([...state.logs, entry]) };
    }
    const existingIndex = key
      ? state.logs.findIndex((candidate) => candidate.transient && candidate.key === key)
      : -1;
    if (existingIndex >= 0) {
      const next = [...state.logs];
      next[existingIndex] = entry;
      return { ...state, logs: next };
    }
    return { ...state, logs: trimLogs([...state.logs, entry]) };
  }

  const succeededTools =
    event.status === "succeeded" ? [...state.succeededTools, event.tool] : state.succeededTools;
  const failedTools =
    event.status === "failed" ? [...state.failedTools, event.tool] : state.failedTools;
  const label =
    event.status === "succeeded"
      ? `✓ ${event.tool} ${event.current} → ${event.target} 完成`
      : event.status === "cancelled"
        ? `■ ${event.tool} 已取消`
        : `✗ ${event.tool} 升级失败（退出码 ${event.exitCode ?? "未报告"}）`;
  return {
    ...state,
    succeededTools,
    failedTools,
    logs: trimLogs([
      ...state.logs.filter((entry) => !entry.transient),
      {
        stream: event.status === "failed" ? "stderr" : "stdout",
        line: label
      }
    ])
  };
}

export function upgradeResultNote(result: UpgradeResultSummary): string {
  const head = result.cancelled ? "已取消" : result.failed > 0 ? "部分完成" : "全部完成";
  const parts = [`成功 ${result.succeeded}`];
  if (result.failed) parts.push(`失败 ${result.failed}`);
  if (result.cancelledItems) parts.push(`取消 ${result.cancelledItems}`);
  if (result.skipped) parts.push(`未执行 ${result.skipped}`);
  return `${head}：${parts.join(" · ")}。`;
}

/**
 * 把后端返回的配置备份/恢复报告翻成界面提示：
 * - 成功项如实写「已改写配置」；
 * - 失败/取消项写清是否已恢复，以及原文件备份在哪；无法备份时明确提醒检查文件。
 */
export function upgradeConfigNotes(reports: ConfigChangeReport[]): string[] {
  return reports.map((report) => {
    const path = report.targetConfig ?? "全局配置（路径未报告）";
    const backup = report.backupPath ? `；原文件备份：${report.backupPath}` : "";
    const detail = report.message ? `（${report.message}）` : "";
    if (report.state === "written") {
      return `已改写配置：${report.tool} → ${path}${backup}`;
    }
    if (report.state === "restored") {
      return `涉及配置的项已恢复原配置：${report.tool}（${path}）${backup}${detail}`;
    }
    if (report.state === "restoreFailed") {
      return `涉及配置的项可能已写入：${report.tool}，请检查 ${path}${backup}${detail}`;
    }
    return `涉及配置的项可能已写入：${report.tool}，请检查 ${path}${detail}`;
  });
}

/** 首启「已装 mise」的一句话：状态 + 下一步。 */
export function onboardingReadyLead(version: string): string {
  return `mise ${version} 已就绪。选择工具加入清单，不会直接安装。`;
}

/** 目录对话框的参数（M7-24）：只选目录、单选。 */
export interface DirectoryDialogOptions {
  directory: true;
  multiple: false;
  title: string;
  defaultPath?: string;
}

/**
 * 当前值优先作为对话框起点；为空或只有空白时用兜底值。
 * 不传空字符串——那会让对话框把「当前目录」当成一个用户填进来的路径。
 */
export function directoryDialogOptions(
  label: string,
  value: string,
  fallback?: string
): DirectoryDialogOptions {
  const start = value.trim() || fallback?.trim();
  return {
    directory: true,
    multiple: false,
    title: `选择${label}`,
    ...(start ? { defaultPath: start } : {})
  };
}
