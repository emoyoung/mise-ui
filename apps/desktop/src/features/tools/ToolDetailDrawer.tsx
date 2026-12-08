import { useCallback, useRef, useState } from "react";
import {
  errorText,
  listRemoteVersions,
  type Basket,
  type BasketItem,
  type RemoteVersion,
  type ToolInstall
} from "../../api";
import {
  editionGroups,
  editionLabel,
  editionSummary,
  findItem,
  needsEditionChoice
} from "../../viewModel";
import { useDialogFocus } from "../../focus";

const REMOTE_ROW_LIMIT = 40;
/** 下拉框里「默认发行版」选项的值：`<option value="">` 已被「请选择」占用。 */
const DEFAULT_EDITION_KEY = "__default__";

type RemoteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; versions: RemoteVersion[] };

/**
 * 工具详情：已安装版本 + 按需加载的可安装版本。
 *
 * 发行版不在 mise 的 JSON 里，由版本前缀派生（ADR-0016）。是否给下拉框由
 * 「实际存在几个发行版」决定：只有一个时按默认处理；多个时**必须让用户明确选择**，
 * 不允许静默替他挑一个实现——装成 PyPy 还是 CPython 是用户的决定，不是产品的默认。
 */
export function ToolDetailDrawer({
  tool,
  basket,
  writable,
  onAdd,
  onClose
}: {
  tool: ToolInstall;
  basket: Basket;
  writable: boolean;
  onAdd: (item: BasketItem) => void;
  onClose: () => void;
}) {
  const [remote, setRemote] = useState<RemoteState>({ status: "idle" });
  // undefined = 还没选；null = 默认发行版（无前缀）。
  const [edition, setEdition] = useState<string | null | undefined>(undefined);
  const panelRef = useRef<HTMLElement | null>(null);
  useDialogFocus(panelRef, { onEscape: onClose });

  const load = useCallback(async () => {
    setRemote({ status: "loading" });
    try {
      const versions = await listRemoteVersions(tool.name);
      setRemote({ status: "ready", versions });
    } catch (error) {
      setRemote({ status: "error", message: errorText(error) });
    }
  }, [tool.name]);

  const groups = remote.status === "ready" ? editionGroups(remote.versions) : [];
  const choiceNeeded = needsEditionChoice(groups);
  const activeEdition = choiceNeeded ? edition : (groups[0]?.edition ?? null);
  const activeGroup = groups.find((group) => group.edition === (activeEdition ?? null)) ?? null;
  const blocked = choiceNeeded && edition === undefined;
  const rows = activeGroup ? activeGroup.versions.slice(0, REMOTE_ROW_LIMIT) : [];
  const total = activeGroup ? activeGroup.versions.length : 0;

  return (
    <div
      className="overlay side"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        tabIndex={-1}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="toolTitle"
        aria-describedby="toolSub"
      >
        <div className="drawer-head">
          <div>
            <div className="drawer-title" id="toolTitle">
              <span className="mono">{tool.name}</span>
            </div>
            <div className="drawer-sub" id="toolSub">
              {tool.versions.length} 个已安装版本；可安装版本按需请求，不自动访问远端。
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭工具详情">×</button>
        </div>

        <div className="drawer-body">
          <section className="detail-section">
            <div className="detail-head">
              <h3>已安装</h3>
              <span className="muted">来自 mise ls --json</span>
            </div>
            <ul className="version-list">
              {tool.versions.map((version) => {
                const spec = { tool: tool.name, version: version.version, edition: version.edition };
                const inBasket = Boolean(findItem(basket, spec));
                return (
                  <li className="version-row" key={version.version}>
                    <div className="version-main">
                      <span className="mono strong">{version.version}</span>
                      {version.edition && <span className="pill">{editionLabel(version.edition)}</span>}
                      <span className="muted">
                        {version.active ? "激活" : version.installed ? "已安装" : "未安装"}
                      </span>
                    </div>
                    {inBasket ? (
                      <span className="muted">已在清单</span>
                    ) : (
                      <button
                        className="btn sm"
                        data-basket-add={`${tool.name}@${version.version}`}
                        disabled={!writable}
                        onClick={() => onAdd({ ...spec, scope: "global", sources: ["tools"] })}
                      >
                        加入清单
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="detail-section">
            <div className="detail-head">
              <h3>可安装版本</h3>
              {remote.status === "ready" && <span className="muted">{remote.versions.length} 个版本</span>}
            </div>

            {remote.status === "idle" && (
              <>
                <p className="muted note-line">
                  读取 mise 的远端版本列表会访问外网，所以不自动请求；加载后才知道这个工具到底有几个发行版。
                </p>
                <button className="btn" data-load-remote onClick={() => void load()}>
                  加载可安装版本
                </button>
              </>
            )}

            {remote.status === "loading" && <p className="muted">正在读取可安装版本…</p>}

            {remote.status === "error" && (
              <>
                <p className="error-text">{remote.message}</p>
                <button className="btn" onClick={() => void load()}>重试</button>
              </>
            )}

            {remote.status === "ready" && (
              <>
                <p className="muted note-line" data-edition-summary>
                  {editionSummary(groups)}
                </p>

                {choiceNeeded && (
                  <label className="field">
                    <span className="field-label">发行版</span>
                    <select
                      className="input"
                      data-edition-select
                      value={edition === undefined ? "" : (edition ?? DEFAULT_EDITION_KEY)}
                      onChange={(event) => {
                        const value = event.target.value;
                        setEdition(value === "" ? undefined : value === DEFAULT_EDITION_KEY ? null : value);
                      }}
                    >
                      <option value="">请选择发行版</option>
                      {groups.map((group) => (
                        <option key={group.label} value={group.edition ?? DEFAULT_EDITION_KEY}>
                          {group.label}（{group.versions.length} 个版本）
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {blocked ? (
                  <p className="warning note-line">
                    同名工具下有多个实现；先选发行版，才能确定要装哪一个。
                  </p>
                ) : null}

                {!blocked && (
                  <>
                    <ul className="version-list" data-remote-list>
                      {rows.map((entry) => {
                        const spec = { tool: tool.name, version: entry.version, edition: activeEdition ?? null };
                        const inBasket = Boolean(findItem(basket, spec));
                        return (
                          <li className="version-row" key={entry.version}>
                            <div className="version-main">
                              <span className="mono">{entry.version}</span>
                              {entry.createdAt && <span className="muted">{entry.createdAt.slice(0, 10)}</span>}
                            </div>
                            {inBasket ? (
                              <span className="muted">已在清单</span>
                            ) : (
                              <button
                                className="btn sm"
                                data-basket-add={`${tool.name}@${entry.version}`}
                                disabled={!writable}
                                onClick={() => onAdd({ ...spec, scope: "global", sources: ["tools"] })}
                              >
                                加入清单
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {total > rows.length && (
                      <p className="muted note-line">
                        共 {total} 个版本，只显示最新 {rows.length} 个；换成其他发行版可看到对应的版本。
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>

        <div className="drawer-foot">
          <span className="muted">加入清单只记录选择；清单里的复用 / 新装 / 升级由预检算出，安装要再点一次并确认计划。</span>
        </div>
      </aside>
    </div>
  );
}

