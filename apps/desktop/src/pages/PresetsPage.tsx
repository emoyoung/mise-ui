import { useCallback, useEffect, useMemo, useState } from "react";
import {
  errorText,
  isTauri,
  listPresets,
  type Basket,
  type BasketItem,
  type Preset,
  type PresetCategory,
  type PresetCatalogDraft,
  type PresetItem
} from "../api";
import { BrowserCard } from "../components/StateCards";
import { PresetDetailDrawer } from "../features/presets/PresetDetailDrawer";
import {
  PRESETS_UNVERIFIED_NOTE,
  PRESET_CATEGORY_LABEL,
  PRESET_CATEGORY_ORDER,
  filterPresets,
  findItem,
  presetAddedNote,
  presetCardNote,
  presetIssueNote,
  presetIssuesHeadline,
  presetItemNote
} from "../viewModel";

type PresetsState =
  | { status: "loading" }
  | { status: "browser" }
  | { status: "error"; message: string }
  | { status: "ready"; draft: PresetCatalogDraft };

/**
 * 推荐组合列表（M3-02）。
 *
 * 三条约束：组合是**可编辑模板**而不是套餐——所以每个组合都能逐项加入，
 * 没有「全部安装」；加入清单**不等于安装**；数据校验只覆盖结构，
 * 工具与版本是否真实可用由加入后的预检判断（ADR-0024）。
 */
export function PresetsPage({
  basket,
  basketWritable,
  onAdd,
  onAddMany,
  onOpenBasket
}: {
  basket: Basket;
  basketWritable: boolean;
  onAdd: (item: BasketItem) => void;
  onAddMany: (items: BasketItem[]) => void;
  onOpenBasket: () => void;
}) {
  const [state, setState] = useState<PresetsState>({ status: "loading" });
  const [category, setCategory] = useState<PresetCategory | "all">("all");
  /** 打开详情的组合；`null` = 不显示抽屉。 */
  const [detail, setDetail] = useState<Preset | null>(null);
  /** 上一次「加入清单」的结果说明，只在当前页面会话内保留。 */
  const [addedNote, setAddedNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri()) {
      setState({ status: "browser" });
      return;
    }
    setState({ status: "loading" });
    try {
      setState({ status: "ready", draft: await listPresets() });
    } catch (error) {
      setState({ status: "error", message: errorText(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const presets = state.status === "ready" ? state.draft.catalog.presets : [];
  const visible = useMemo(() => filterPresets(presets, category), [presets, category]);
  const issues = state.status === "ready" ? state.draft.issues : [];

  /** 详情抽屉的批量加入：已在清单里的跳过，其余逐项走同一条清单写入路径。 */
  const addMany = (preset: Preset) => (items: PresetItem[]) => {
    // 已在清单里的项不再加入（判重仍由 `addItems` 兜底），只统计给用户看。
    const fresh = items.filter((item) => !findItem(basket, item));
    if (fresh.length > 0) {
      onAddMany(
        fresh.map((item) => ({
          tool: item.tool,
          version: item.version,
          edition: item.edition,
          scope: "global",
          sources: [`preset:${preset.id}`]
        }))
      );
    }
    setAddedNote(presetAddedNote(preset, fresh.length, items.length - fresh.length));
    setDetail(null);
  };

  return (
    <div className="presets" data-presets-page={state.status}>
      {state.status === "loading" && (
        <section className="card centered">
          <span className="spinner" />
          <b>正在读取推荐组合…</b>
          <p>内置数据，不联网。</p>
        </section>
      )}

      {state.status === "browser" && <BrowserCard />}

      {state.status === "error" && (
        <section className="card">
          <div className="card-head">
            <div>
              <span className="card-kicker">推荐组合</span>
              <h2>读取组合失败</h2>
            </div>
            <span className="pill red">错误</span>
          </div>
          <p className="error-text">{state.message}</p>
          <div className="actions">
            <button className="btn primary" onClick={() => void load()}>
              重试
            </button>
          </div>
        </section>
      )}

      {state.status === "ready" && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <span className="card-kicker">可编辑模板</span>
                <h2>按需挑，不要求装完</h2>
              </div>
              <span className="pill">{presets.length} 个组合</span>
            </div>
            <p className="muted">{PRESETS_UNVERIFIED_NOTE}</p>
            <div className="seg" role="group" aria-label="按分类过滤推荐组合">
              {PRESET_CATEGORY_ORDER.map((key) => (
                <button
                  key={key}
                  className={category === key ? "on" : ""}
                  data-preset-filter={key}
                  aria-pressed={category === key}
                  onClick={() => setCategory(key)}
                >
                  {PRESET_CATEGORY_LABEL[key]}
                </button>
              ))}
            </div>
            {issues.length > 0 && (
              <p className="warning note-line" data-preset-issues={issues.length}>
                {presetIssuesHeadline(issues)}
              </p>
            )}
            {addedNote && (
              <p className="warning note-line" data-preset-added>
                {addedNote}
              </p>
            )}
            {issues.length > 0 && (
              <ul className="notes">
                {issues.map((issue) => (
                  <li key={`${issue.presetId}-${issue.itemIndex ?? "all"}-${issue.kind}`}>
                    {presetIssueNote(issue)}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {visible.length === 0 && (
            <section className="card centered" data-presets-empty>
              <span className="card-kicker">{PRESET_CATEGORY_LABEL[category]}</span>
              <h2>这个分类下还没有组合</h2>
              <p>切回「全部」看看；新增组合属于数据改动，不需要改页面。</p>
            </section>
          )}

          {visible.map((preset) => (
            <PresetCard
              key={preset.id}
              preset={preset}
              basket={basket}
              basketWritable={basketWritable}
              onAdd={onAdd}
              onOpen={setDetail}
              onOpenBasket={onOpenBasket}
            />
          ))}
        </>
      )}

      {detail && (
        <PresetDetailDrawer
          preset={detail}
          basket={basket}
          basketWritable={basketWritable}
          onClose={() => setDetail(null)}
          onAddMany={addMany(detail)}
        />
      )}
    </div>
  );
}

function PresetCard({
  preset,
  basket,
  basketWritable,
  onAdd,
  onOpen,
  onOpenBasket
}: {
  preset: Preset;
  basket: Basket;
  basketWritable: boolean;
  onAdd: (item: BasketItem) => void;
  onOpen: (preset: Preset) => void;
  onOpenBasket: () => void;
}) {
  return (
    <section className="card" data-preset-card={preset.id}>
      <div className="card-head">
        <div>
          <span className="card-kicker">{presetCardNote(preset)}</span>
          <h2>{preset.name}</h2>
        </div>
        <div className="actions">
          <button className="btn sm" data-preset-open={preset.id} onClick={() => onOpen(preset)}>
            详情 · 逐项挑选
          </button>
        </div>
      </div>
      {preset.summary && <p className="muted">{preset.summary}</p>}

      <div className="table-wrap">
        <table className="tools-table">
          <thead>
            <tr>
              <th>工具</th>
              <th>版本</th>
              <th>发行版</th>
              <th>清单</th>
            </tr>
          </thead>
          <tbody>
            {preset.items.map((item, index) => {
              const existing = findItem(basket, {
                tool: item.tool,
                version: item.version,
                edition: item.edition
              });
              const spec = presetItemNote(item);
              return (
                <tr key={`${preset.id}-${index}`} data-preset-item={spec}>
                  <td className="mono strong">{item.tool}</td>
                  <td className="mono">{item.version ?? "latest"}</td>
                  <td className="mono muted">{item.edition ?? "—"}</td>
                  <td className="basket-cell">
                    {existing ? (
                      <button className="btn sm ghost" onClick={onOpenBasket}>
                        已在清单
                      </button>
                    ) : (
                      <button
                        className="btn sm"
                        data-preset-add={spec}
                        disabled={!basketWritable}
                        onClick={() =>
                          onAdd({
                            tool: item.tool,
                            version: item.version,
                            edition: item.edition,
                            scope: "global",
                            sources: [`preset:${preset.id}`]
                          })
                        }
                      >
                        加入清单
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="muted note-line">
        只挑需要的项即可；加入清单后还能在清单里改范围。组合不会自己安装。
      </p>
    </section>
  );
}
