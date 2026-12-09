import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  errorText,
  listRegistry,
  type Basket,
  type BasketItem,
  type RegistryTool
} from "../../api";
import { ToolIcon } from "../../components/ToolIcon";
import {
  REGISTRY_LIMIT,
  TOOL_CATEGORY_LABEL,
  browseNote,
  catalogGroups,
  catalogNote,
  filterCatalog,
  findItem,
  registryMatchNote,
  registryMatchReason,
  registryMatches,
  registrySummary,
  type ToolCategory
} from "../../viewModel";

type RegistryState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; tools: RegistryTool[] };

/** 全量浏览与搜索每次追加多少条。 */
const PAGE = 40;

/**
 * registry 挑选列表（M7-04 / M7-18）。
 *
 * 数据来自 `mise registry --json`（本机 1084 条）。安装页分三层：
 * - **分类入口**：精选 80 个常用工具分五类（语言 / 工具链 / 实用工具 / 数据 / 基础设施），
 *   每张卡列出代表工具与数量。分类是**入口**，点进去才展开该类的完整清单——
 *   不做标签栏，也不用吸顶标题：前者像照搬别人的分类条，后者滚动时会让人以为列表卡住。
 * - **全量浏览**：按字母序列出 registry 全部工具，每次 40 条。
 * - **搜索**：始终跨全量 registry，不受分类限制——「想装啥就能装」靠这条兜底。
 *
 * 首启没有分类入口（空间小、只做快速带入），空查询按精选顺序列出前 `limit` 条。
 *
 * 加入清单的版本是「未指定」——由 mise 解析最新版；具体版本与发行版在工具详情里定。
 * 这里**不塞版本选择**，避免出现第二套版本逻辑。
 */
export function RegistryPicker({
  basket,
  writable,
  onAdd,
  onInstallNow,
  onOpenDetail,
  limit = REGISTRY_LIMIT,
  focusKey = 0,
  source = "tools"
}: {
  basket: Basket;
  writable: boolean;
  onAdd: (item: BasketItem) => void;
  /** 「安装」：直接对最新版出计划并执行；缺省时只提供加入清单。 */
  onInstallNow?: (item: BasketItem) => void;
  onOpenDetail?: (tool: string) => void;
  limit?: number;
  /** 变化且大于 0 时聚焦搜索框（概览「安装新工具」跳转过来时用）。 */
  focusKey?: number;
  /** 清单项来源码；首启传 `onboarding`，让清单里能看出是从哪加入的。 */
  source?: string;
}) {
  const [registry, setRegistry] = useState<RegistryState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [browseAll, setBrowseAll] = useState(false);
  /** 当前打开的分类；`null` = 分类入口总览。 */
  const [group, setGroup] = useState<ToolCategory | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  /** 分类入口只在安装页出现；首启保持「搜索 + 少量精选」的轻量形态。 */
  const showCatalog = Boolean(onOpenDetail);

  const load = useCallback(async () => {
    setRegistry({ status: "loading" });
    try {
      const tools = await listRegistry();
      setRegistry({ status: "ready", tools });
    } catch (error) {
      setRegistry({ status: "error", message: errorText(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (focusKey > 0) searchRef.current?.focus();
  }, [focusKey]);

  const groups = useMemo(
    () => (registry.status === "ready" ? catalogGroups(registry.tools) : []),
    [registry]
  );
  const catalogRows = useMemo(() => filterCatalog(groups, "all"), [groups]);
  const allRows = useMemo(
    () =>
      registry.status === "ready"
        ? registryMatches(registry.tools, "", Number.MAX_SAFE_INTEGER)
        : [],
    [registry]
  );
  const registryTotal = registry.status === "ready" ? registry.tools.length : 0;

  const searching = query.trim() !== "";
  const matched = useMemo(() => {
    if (registry.status !== "ready" || !searching) return [];
    return registryMatches(registry.tools, query, Number.MAX_SAFE_INTEGER);
  }, [registry, query, searching]);

  const opened = group ? groups.find((entry) => entry.category === group) ?? null : null;
  const rows = searching
    ? matched.slice(0, visible)
    : browseAll
      ? allRows.slice(0, visible)
      : opened
        ? opened.tools
        : catalogRows.slice(0, showCatalog ? catalogRows.length : limit);

  /** 换分类、进出全量、改查询都回到列表顶部，否则会停在上一份结果的滚动位置。 */
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [group, browseAll, query]);

  const search = (value: string) => {
    setQuery(value);
    setBrowseAll(false);
    setGroup(null);
    setVisible(PAGE);
  };

  const browse = () => {
    setQuery("");
    setGroup(null);
    setBrowseAll(true);
    setVisible(PAGE);
  };

  const renderRow = (tool: RegistryTool) => {
    const inBasket = Boolean(
      findItem(basket, { tool: tool.short, version: null, edition: null })
    );
    const note = registryMatchNote(registryMatchReason(tool, query));
    const latestItem: BasketItem = {
      tool: tool.short,
      version: null,
      edition: null,
      scope: "global",
      sources: [source]
    };
    return (
      <li className="picker-row" key={tool.short}>
        <ToolIcon tool={tool.short} size={24} />
        <div className="picker-row-main">
          <div className="picker-row-title">
            <span className="mono strong picker-name" title={tool.short}>
              {tool.short}
            </span>
            <span className="pill out" title="默认安装最新版，具体版本由 mise 解析。">
              最新版
            </span>
          </div>
          {tool.description && (
            <span className="picker-desc" title={tool.description}>
              {tool.description}
            </span>
          )}
          {note && <span className="match-note">{note}</span>}
        </div>
        <div className="picker-actions">
          {inBasket ? (
            <span className="muted">已在清单</span>
          ) : (
            <>
              {onInstallNow && (
                <button
                  className="btn sm"
                  data-registry-install={tool.short}
                  disabled={!writable}
                  onClick={() => onInstallNow(latestItem)}
                >
                  安装
                </button>
              )}
              <button
                className="btn sm ghost"
                data-registry-add={tool.short}
                disabled={!writable}
                onClick={() => onAdd(latestItem)}
              >
                加入清单
              </button>
            </>
          )}
          {onOpenDetail && (
            <button
              className="btn sm ghost"
              data-registry-detail={tool.short}
              onClick={() => onOpenDetail(tool.short)}
            >
              选择版本
            </button>
          )}
        </div>
      </li>
    );
  };

  const more = (total: number) =>
    rows.length < total ? (
      <button
        className="btn sm ghost"
        data-registry-more
        onClick={() => setVisible((current) => current + PAGE)}
      >
        加载更多
      </button>
    ) : null;

  /** 分类总览：只有安装页、且不在搜索 / 全量浏览时出现。 */
  const showGroups = showCatalog && !searching && !browseAll && group === null;

  return (
    <>
      {showCatalog ? (
        <div className="picker-toolbar">
          <span className="muted note-line">按分类浏览，或搜索全部工具</span>
          <input
            ref={searchRef}
            className="search"
            data-registry-search
            value={query}
            onChange={(event) => search(event.target.value)}
            placeholder="搜索全部工具"
            aria-label="搜索工具"
          />
        </div>
      ) : (
        <label className="field">
          <span className="field-label">搜索工具</span>
          <input
            ref={searchRef}
            className="search picker-search"
            data-registry-search
            value={query}
            onChange={(event) => search(event.target.value)}
            placeholder="例如 node、python、java"
            aria-label="搜索工具"
          />
        </label>
      )}

      {registry.status === "loading" && <p className="muted">正在读取 mise registry…</p>}

      {registry.status === "error" && (
        <>
          <p className="error-text">{registry.message}</p>
          <div className="actions">
            <button className="btn" onClick={() => void load()}>
              重试
            </button>
          </div>
        </>
      )}

      {registry.status === "ready" && showGroups && (
        <>
          <div className="catalog-grid">
            {groups.map((entry) => (
              <button
                className="catalog-card"
                key={entry.category}
                data-catalog-group={entry.category}
                onClick={() => setGroup(entry.category)}
              >
                <span className="catalog-card-head">
                  <span className="catalog-card-name">{entry.label}</span>
                  <span className="catalog-card-count">{entry.tools.length}</span>
                </span>
                <span className="catalog-card-tools">
                  {entry.tools
                    .slice(0, 3)
                    .map((tool) => tool.short)
                    .join(" · ")}
                  {entry.tools.length > 3 ? " …" : ""}
                </span>
              </button>
            ))}
          </div>

          <div className="picker-foot">
            <span className="muted note-line">
              {catalogNote(catalogRows.length, registryTotal)}
            </span>
            <button className="btn sm ghost" data-registry-browse onClick={browse}>
              浏览全部
            </button>
          </div>
        </>
      )}

      {registry.status === "ready" && !showGroups && (
        <>
          {opened && (
            <div className="picker-subhead">
              <button className="btn sm ghost" data-registry-back onClick={() => setGroup(null)}>
                ← 全部分类
              </button>
              <span className="picker-subhead-name">{TOOL_CATEGORY_LABEL[opened.category]}</span>
              <span className="muted">{opened.tools.length} 个工具</span>
            </div>
          )}

          <ul className="picker-list" data-registry-list ref={listRef}>
            {rows.map(renderRow)}
          </ul>

          {searching && matched.length === 0 && (
            <p className="muted note-line">没有匹配「{query.trim()}」的工具。</p>
          )}

          {!searching && !browseAll && !opened && catalogRows.length === 0 && (
            <p className="muted">registry 没有返回精选目录里的工具，可用搜索查找。</p>
          )}

          <div className="picker-foot">
            <span className="muted note-line">
              {searching
                ? registrySummary(matched.length, rows.length, query)
                : browseAll
                  ? browseNote(rows.length, registryTotal)
                  : ""}
            </span>
            {searching && (
              <button className="btn sm ghost" data-registry-clear onClick={() => search("")}>
                清空搜索
              </button>
            )}
            {searching
              ? more(matched.length)
              : browseAll
                ? more(allRows.length)
                : showCatalog && (
                    <button className="btn sm ghost" data-registry-browse onClick={browse}>
                      浏览全部
                    </button>
                  )}
            {browseAll && (
              <button className="btn sm ghost" onClick={() => setBrowseAll(false)}>
                返回精选
              </button>
            )}
          </div>

          <p className="muted note-line">加入清单只记录选择，安装前会展示计划。</p>
        </>
      )}
    </>
  );
}
