import type {
  Basket,
  InstallPlan,
  InstallResult,
  MiseInfo,
  PreflightReport,
  ToolInstall
} from "./api";

export type View = "overview" | "tools" | "presets" | "diagnostics" | "project";

/**
 * 首启引导的状态。`null` = 不显示（已完成引导或仍在读取）。
 *
 * 这与「mise 是否安装」是两件事：未装 mise 时首屏仍由检测态负责，
 * 所以即使标记为已完成，缺 mise 的用户依然看得到完整引导（ADR-0020）。
 */
export type OnboardingStep = "detect" | "pick" | "done";
export type OnboardingState = { step: OnboardingStep; recovered: boolean } | null;

export type ReadyState = { info: MiseInfo; tools: ToolInstall[]; toolsError: string | null };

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
 * 顶栏徽标与侧栏脚注的阶段文案，集中一处。
 *
 * M2 完成后这两处仍写着 M2，是并行开发时最容易漏改的地方：文案分散在两个文件里，
 * 谁都不觉得自己该改。收敛成常量后，过里程碑只动这里。
 */
export const APP_PHASE = {
  badge: "M3 · 推荐组合"
};

export const VIEW_META: Record<View, { label: string; title: string; lead: string; badge: string }> = {
  overview: {
    label: "概览",
    title: "本机 mise",
    lead: "先确认 mise 在哪、什么版本、怎么装的；挑好工具后，统一安装会先出计划、再执行，执行中有真实日志且可取消。",
    badge: "只读检测"
  },
  tools: {
    label: "工具",
    title: "已安装工具",
    lead: "来自 mise ls --json 的真实清单。「加入清单」只把选择写进本机草稿，不执行安装。",
    badge: "只读 mise"
  },
  presets: {
    label: "推荐组合",
    title: "推荐组合",
    lead: "按分类浏览可编辑的组合模板；逐项挑选后进同一份清单，不会自动安装，也不要求装完。",
    badge: "内置数据"
  },
  diagnostics: {
    label: "诊断",
    title: "诊断与环境",
    lead: "安装方式、shell 集成与配置来源都只做解释；更新 mise 会先出计划、确认后才执行，不写 shell profile。",
    badge: "只读 + 按需执行"
  },
  project: {
    label: "项目",
    title: "项目配置",
    lead: "读取项目根的 mise.toml 与 .tool-versions，对照当前激活的版本；只读、不写文件，命令只可复制。",
    badge: "只读项目"
  }
};
