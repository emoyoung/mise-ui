// 只读页面里与渲染无关的纯逻辑，单独放这里以便用 node:test 直接跑（无需 DOM）。
import type {
  Basket,
  BasketItem,
  InstallMethod,
  RemoteVersion,
  Scope,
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

