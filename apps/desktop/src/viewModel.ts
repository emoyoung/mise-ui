// 只读页面里与渲染无关的纯逻辑，单独放这里以便用 node:test 直接跑（无需 DOM）。
import type { InstallMethod, ToolInstall, ToolVersion } from "./api";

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
  if (selfUpdateAvailable) return "独立安装；允许 mise self-update。M4 才提供执行入口。";
  return "未识别安装方式；只展示只读信息，不猜测更新命令。";
}

export function shellSummary(activated: boolean, shimsOnPath: boolean): string {
  if (activated) return "activate 已启用";
  if (shimsOnPath) return "Shims 模式";
  return "未激活";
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
