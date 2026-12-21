import type {
  Basket,
  InstallPlan,
  InstallResult,
  MiseInfo,
  NetworkView,
  PreflightReport,
  SettingsView,
  ToolInstall,
  UpdateReport,
  UpdateSettingsView
} from "./api";

export type View =
  | "overview"
  | "tools"
  | "installed"
  | "presets"
  | "diagnostics"
  | "project"
  | "settings";

/**
 * 首启引导的状态。`null` = 不显示（已完成引导或仍在读取）。
 *
 * 这与「mise 是否安装」是两件事：未装 mise 时首屏仍由检测态负责，
 * 所以即使标记为已完成，缺 mise 的用户依然看得到完整引导（ADR-0020）。
 */
export type OnboardingStep = "detect" | "pick" | "done";
export type OnboardingState = { step: OnboardingStep; recovered: boolean } | null;

export type ReadyState = { info: MiseInfo; tools: ToolInstall[]; toolsError: string | null };

/** 打开升级弹层时的预选焦点：卡片上的单工具入口。 */
export type UpgradeFocus = {
  tool: string;
  /** 指定跨版本线候选的 targetLine；省略表示默认升级项。 */
  candidateLine?: string;
};

/** 网络设置的读取状态。设置页在 mise 缺失时也必须可用（装 mise 本身就要用代理/镜像）。 */
/** 位置设置的读取状态。与网络分开：两者失败互不影响。 */
export type MiseLocationState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; view: SettingsView };

export type NetworkState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; view: NetworkView };

/**
 * 工具更新检查状态（M11）。启动后台检查与手动检查共用这一份状态：
 * `ready` 里保留上次结果和时间，检查中不把旧结果清掉导致界面闪烁。
 */
export type UpdateState =
  | { status: "idle" }
  | { status: "checking"; previous?: UpdateReport; checkedAt?: string }
  | { status: "ready"; report: UpdateReport; checkedAt: string; trigger: "startup" | "manual" }
  | {
      status: "error";
      message: string;
      previous?: UpdateReport;
      checkedAt?: string;
      /** 保留触发来源：启动失败静默降级，只有手动检查失败才在页面上报错（ADR-0052）。 */
      trigger: "startup" | "manual";
    };

/** 工具更新设置（`config/updates.json`）的读取状态。 */
export type UpdateSettingsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; view: UpdateSettingsView };

export type LoadState =
  | { status: "loading" }
  | { status: "browser" }
  | { status: "missing"; message: string }
  | { status: "error"; message: string }
  | ({ status: "ready" } & ReadyState);

/**
 * 清单草稿状态。`blocked` 表示草稿无法读取（多为损坏）：
 * 此时必须保留原文件并停用写入，不能静默重置（ADR-0012）。
 */
export type BasketState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; path: string; basket: Basket }
  | { status: "blocked"; path: string; kind: string; message: string };

/**
 * 预检状态。分类在 Rust 侧完成（只读、离线），这里只保留结果；
 * 重新计算时保留上一份结果，避免徽标闪成占位。
 */
export type PreflightState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; report: PreflightReport };

/**
 * 单项安装的界面状态。顺序固定：计划 → 确认 → 执行 → 结果。
 * 计划由 Rust 生成（只读），确认后才允许执行；「需确认」的项由核心层再兜一次底。
 */
export type InstallPanel =
  | { status: "planning"; key: string }
  | { status: "confirm"; key: string; plan: InstallPlan }
  | { status: "running"; key: string; plan: InstallPlan }
  | { status: "done"; key: string; plan: InstallPlan; result: InstallResult }
  | { status: "error"; key: string; message: string; plan: InstallPlan | null };

/**
 * 界面展示的版本号（M7-01）。
 *
 * 侧栏脚注原来放的是里程碑编号（「M3 · 推荐组合」），那是内部信息，用户读不懂，
 * 还和页面右上角的 `status-pill` 构成两套互不相干的徽章。现在只留一个版本徽标。
 * 发版时与 `apps/desktop/package.json` 的 `version` 一起改。
 */
export const APP_VERSION = "0.1.0";

/**
 * 侧栏分组：页面的注册顺序与分组在这一处决定。
 *
 * 分组按用户任务划分，不按技术层次：
 * - 首项「概览」不挂标签，直接跟在品牌下（Notion / WorkBuddy 的做法），
 *   避免出现「工作台」组里只有一个「概览」的同义反复；
 * - 「工具」是装与管的闭环（找工具 → 看已装 → 批量带入）；
 * - 「环境」是只读的对照与解释（项目请求、安装方式与 shell）。
 *
 * 新增页面时：先加进 `View`，再挂到某个组；不要为单项新开一组。
 */
export type NavGroup = { label: string | null; items: View[] };

export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: ["overview"] },
  { label: "工具", items: ["tools", "installed", "presets"] },
  { label: "环境", items: ["project", "diagnostics"] },
  // 设置单独放在最后并靠底：它是全局配置，不属于任何一条任务流。
  { label: null, items: ["settings"] }
];

/** 当前页面所属的分组名；首项返回 `null`（顶栏面包屑据此决定是否显示上级）。 */
export function navGroupOf(view: View): string | null {
  return NAV_GROUPS.find((group) => group.items.includes(view))?.label ?? null;
}

export const VIEW_META: Record<View, { label: string; title: string; lead: string; badge: string }> = {
  overview: {
    label: "概览",
    title: "本机 mise",
    lead: "运行时、已安装工具与待处理事项。",
    badge: "只读检测"
  },
  tools: {
    label: "浏览",
    title: "浏览工具",
    lead: "搜索并安装工具，或加入清单统一安装。",
    badge: "按需安装"
  },
  installed: {
    label: "已安装",
    title: "已安装工具",
    lead: "按工具查看版本，切换默认版本。",
    badge: "本机版本"
  },
  presets: {
    label: "组合模板",
    title: "组合模板",
    lead: "一次配置多个工具，逐项加入清单。",
    badge: "内置数据"
  },
  diagnostics: {
    label: "诊断",
    title: "诊断与环境",
    lead: "检查 mise、shell 与配置。",
    badge: "本机环境"
  },
  project: {
    label: "项目",
    title: "项目配置",
    lead: "对照项目请求与本机激活版本。",
    badge: "只读项目"
  },
  settings: {
    label: "设置",
    title: "本机设置",
    lead: "位置、网络与下载源。",
    badge: "仅本机"
  }
};
