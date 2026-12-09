import { useMemo, useRef, useState } from "react";
import type { Basket, BasketItem } from "../api";
import type { ReadyState } from "../appTypes";
import { ToolDetailDrawer } from "../features/tools/ToolDetailDrawer";
import { UninstallDialog } from "../features/install/UninstallDialog";
import {
  installedFilterCounts,
  installedFilterOptions,
  installedGroupNote,
  installedGroups,
  installedStatus,
  installedVersionNotes,
  type InstalledFilter
} from "../viewModel";
import { Hint } from "../components/Hint";
import { ToolIcon } from "../components/ToolIcon";
import { toolDescription, useToolDescriptions } from "../features/tools/useToolDescriptions";

/**
 * 已安装工具（M7-11 / M7-16）。
 *
 * 一个工具一张卡片：卡片头是工具名与版本数，卡身是版本清单，卡脚是「管理版本」。
 * 这一页回答三个问题，按优先级：**装了什么工具 → 哪个版本在生效 → 还有哪些版本**。
 *
 * 选中态按设计系统 §3.2 表达：`--accent` 表面 + 字重 + 状态点，不用彩色填充。
 * 版本号本身已含发行版前缀，所以不再单独显示发行版。
 */
export function InstalledPage({
  state,
  basket,
  basketWritable,
  onSetDefault,
  onInstallVersion,
  onAddToBasket,
  onBrowseRegistry,
  onReload,
  onOpenSettings,
  onEnableMirror
}: {
  state: ReadyState;
  basket: Basket;
  basketWritable: boolean;
  /** 已安装版本 → 切换默认版本（出计划再执行）。 */
  onSetDefault: (item: BasketItem) => void;
  /** 配置里请求了但本机没装的版本 → 安装它。 */
  onInstallVersion: (item: BasketItem) => void;
  onAddToBasket: (item: BasketItem) => void;
  onBrowseRegistry: () => void;
  /** 卸载成功后重新读取快照。 */
  onReload: () => void;
  onOpenSettings?: () => void;
  onEnableMirror?: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<InstalledFilter>("all");
  const [detail, setDetail] = useState<string | null>(null);
  // `version: null` = 卸载该工具的全部版本。
  const [uninstall, setUninstall] = useState<{ tool: string; version: string | null } | null>(null);
  // 卸载成功后才刷新：刷新会让 state 进入 loading，本页（连同弹层）会短暂卸载，
  // 结果面板就看不到了。改为关闭弹层时再刷新。
  const uninstallChanged = useRef(false);

  const groups = useMemo(
    () => installedGroups(state.tools, query, filter),
    [state.tools, query, filter]
  );
  const counts = useMemo(() => installedFilterCounts(state.tools), [state.tools]);
  const filterOptions = useMemo(() => installedFilterOptions(counts), [counts]);
  const descriptions = useToolDescriptions();

  return (
    <>
      {state.tools.length > 0 && (
        <div className="installed-toolbar">
          <div className="seg" role="group" aria-label="按用途筛选已安装工具">
            {filterOptions.map((option) => (
              <button
                key={option.key}
                className={filter === option.key ? "on" : ""}
                data-installed-filter={option.key}
                aria-pressed={filter === option.key}
                onClick={() => setFilter(option.key)}
              >
                {option.label}
                <span className="seg-count">{option.count}</span>
              </button>
            ))}
          </div>
          <Hint label="版本与分类">
            默认指 mise 当前解析到的版本。切换会先展示计划，确认后写入配置。
            分类与安装页一致，按工具用途划分；精选目录外的工具归入「其他」。
          </Hint>
          <input
            className="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索工具或版本"
            aria-label="过滤已安装工具"
          />
        </div>
      )}

      {state.toolsError && <p className="warning">工具列表读取失败：{state.toolsError}</p>}

      {!state.toolsError && state.tools.length === 0 && (
        <div className="basket-empty">
          <b>还没有安装任何工具</b>
          <p>在「安装」页选择工具，加入清单统一安装，或直接安装。</p>
          <button className="btn" onClick={onBrowseRegistry}>前往安装</button>
        </div>
      )}

      {state.tools.length > 0 && groups.length === 0 && (
        <div className="actions">
          <span className="muted">
            {query.trim() ? `没有匹配「${query.trim()}」的工具。` : "这个筛选下没有工具。"}
          </span>
          <button
            className="btn sm ghost"
            onClick={() => {
              setQuery("");
              setFilter("all");
            }}
          >
            清空筛选
          </button>
        </div>
      )}

      {groups.length > 0 && (
        <div className="tool-grid">
          {groups.map((group) => (
            <article className="tool-card" key={group.tool} data-tool-group={group.tool}>
              <div className="tool-card-head">
                <ToolIcon tool={group.tool} />
                <div className="tool-card-title">
                  <span className="tool-name" title={group.tool}>{group.tool}</span>
                  {toolDescription(descriptions, group.tool) && (
                    <span className="tool-desc" title={toolDescription(descriptions, group.tool) ?? undefined}>
                      {toolDescription(descriptions, group.tool)}
                    </span>
                  )}
                </div>
                {installedGroupNote(group) && (
                  <span className="tool-card-meta">{installedGroupNote(group)}</span>
                )}
              </div>

              <ul className="card-versions">
                {group.versions.map((version) => {
                  const status = installedStatus(version);
                  const notes = installedVersionNotes(version);
                  const spec = { tool: group.tool, version: version.version, edition: version.edition };
                  return (
                    <li
                      className={`card-version${status === "default" ? " is-default" : ""}`}
                      key={`${version.version}-${version.edition ?? ""}`}
                      data-installed-version={`${group.tool}@${version.version}`}
                      data-installed-status={status}
                    >
                      <div className="card-version-main">
                        <span
                          className="card-version-name mono"
                          title={version.installPath ?? version.version}
                        >
                          {version.version}
                        </span>
                        {notes.length > 0 && (
                          <span className="card-version-notes">
                            {notes.map((note) => (
                              <span className={`installed-note ${note.tone}`} key={note.text}>
                                {note.text}
                              </span>
                            ))}
                          </span>
                        )}
                      </div>

                      <span className="card-version-action">
                        {status === "default" ? (
                          <span className="installed-default">默认</span>
                        ) : status === "installed" ? (
                          <button
                            className="btn sm ghost"
                            data-set-default={`${group.tool}@${version.version}`}
                            onClick={() =>
                              onSetDefault({ ...spec, scope: "global", sources: ["installed"] })
                            }
                          >
                            设为默认
                          </button>
                        ) : (
                          <button
                            className="btn sm"
                            data-install-version={`${group.tool}@${version.version}`}
                            onClick={() =>
                              onInstallVersion({ ...spec, scope: "global", sources: ["installed"] })
                            }
                          >
                            安装
                          </button>
                        )}
                        {version.installed && (
                          <button
                            className="btn sm ghost card-version-remove"
                            data-uninstall={`${group.tool}@${version.version}`}
                            onClick={() => setUninstall({ tool: group.tool, version: version.version })}
                          >
                            卸载
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <div className="tool-card-foot">
                {group.versions.filter((item) => item.installed).length > 1 && (
                  <button
                    className="btn sm ghost"
                    data-uninstall-all={group.tool}
                    onClick={() => setUninstall({ tool: group.tool, version: null })}
                  >
                    卸载全部
                  </button>
                )}
                <button
                  className="btn sm ghost"
                  data-tool-detail-open={group.tool}
                  onClick={() => setDetail(group.tool)}
                >
                  管理版本 ›
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {uninstall && (
        <UninstallDialog
          key={`${uninstall.tool}:${uninstall.version ?? "all"}`}
          tool={uninstall.tool}
          version={uninstall.version}
          onClose={() => {
            setUninstall(null);
            if (uninstallChanged.current) {
              uninstallChanged.current = false;
              onReload();
            }
          }}
          onDone={() => {
            uninstallChanged.current = true;
          }}
        />
      )}

      {detail && (
        <ToolDetailDrawer
          key={detail}
          name={detail}
          versions={state.tools.find((tool) => tool.name === detail)?.versions ?? []}
          basket={basket}
          writable={basketWritable}
          onAdd={onAddToBasket}
          onSetDefault={onSetDefault}
          onOpenSettings={onOpenSettings}
          onEnableMirror={onEnableMirror}
          onClose={() => setDetail(null)}
        />
      )}
    </>
  );
}
