import { useCallback, useEffect, useMemo, useState } from "react";
import {
  errorText,
  isTauri,
  listPresets,
  listRegistry,
  type Basket,
  type BasketItem,
  type Preset,
  type RegistryTool
} from "../../api";
import {
  ONBOARDING_PRESET_INTRO,
  ONBOARDING_PRESET_UNAVAILABLE,
  REGISTRY_LIMIT,
  findItem,
  onboardingPresets,
  presetBringInLabel,
  registryMatches,
  registrySummary
} from "../../viewModel";

type RegistryState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; tools: RegistryTool[] };

/**
 * 组合入口状态。`hidden` 与 `error` 分开：浏览器预览里不列组合（不提供假数据），
 * 桌面壳里读取失败时只留一句说明——两种都不阻塞挑单个工具。
 */
type PresetState =
  | { status: "loading" }
  | { status: "hidden" }
  | { status: "error" }
  | { status: "ready"; presets: Preset[] };

/**
 * 挑选工具：数据来自 `mise registry --json`（上千条），按名字/别名/可执行文件过滤。
 *
 * 这里加入清单的版本是「未指定」——由 mise 解析最新版；具体版本与发行版在清单或工具详情里改。
 * 不在这里塞版本选择，避免出现第二套版本逻辑（工具详情已经有一份）。
 *
 * 下方「或者从推荐组合开始」是**并行的次要入口**（M3-05 / ADR-0031）：组合是内置数据、
 * 不依赖 mise 检测；带入只写清单，不安装、不跳确认。组合读不出来就隐藏，不影响挑单项。
 */
export function OnboardingPick({
  basket,
  basketWritable,
  onAdd,
  onBringInPreset,
  onNext,
  onClose
}: {
  basket: Basket;
  basketWritable: boolean;
  onAdd: (item: BasketItem) => void;
  onBringInPreset: (preset: Preset) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const [registry, setRegistry] = useState<RegistryState>({ status: "loading" });
  const [presets, setPresets] = useState<PresetState>({ status: "loading" });
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setRegistry({ status: "loading" });
    try {
      const tools = await listRegistry();
      setRegistry({ status: "ready", tools });
    } catch (error) {
      setRegistry({ status: "error", message: errorText(error) });
    }
  }, []);

  const loadPresets = useCallback(async () => {
    if (!isTauri()) {
      setPresets({ status: "hidden" });
      return;
    }
    setPresets({ status: "loading" });
    try {
      const draft = await listPresets();
      const list = onboardingPresets(draft.catalog.presets);
      setPresets(list.length > 0 ? { status: "ready", presets: list } : { status: "hidden" });
    } catch {
      // 组合失败不抛给用户：首启的核心是挑单个工具，区块静默降级成一句说明。
      setPresets({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
    void loadPresets();
  }, [load, loadPresets]);

  const matched = useMemo(() => {
    if (registry.status !== "ready") return [];
    return registryMatches(registry.tools, query, Number.MAX_SAFE_INTEGER);
  }, [registry, query]);
  const rows = matched.slice(0, REGISTRY_LIMIT);

  return (
    <>
      <h2 id="onbTitle">挑一个工具开始</h2>
      <p className="onb-lead" id="onbLead">
        列表来自本机 <span className="mono">mise registry</span>，不是打包好的套餐；可以只挑一个，也可以跳过。
      </p>

      <label className="field">
        <span className="field-label">搜索工具</span>
        <input
          className="search"
          data-onb-search
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="例如 node、python、java"
          aria-label="搜索工具"
        />
      </label>

      {registry.status === "loading" && <p className="muted">正在读取 mise registry…</p>}
      {registry.status === "error" && (
        <>
          <p className="error-text">{registry.message}</p>
          <div className="onb-actions">
            <button className="btn" onClick={() => void load()}>重试</button>
          </div>
        </>
      )}

      {registry.status === "ready" && (
        <>
          <p className="muted note-line" data-onb-registry-summary>
            {registrySummary(matched.length, rows.length, query)}
          </p>
          <ul className="onb-list" data-onb-registry>
            {rows.map((tool) => {
              const inBasket = Boolean(
                findItem(basket, { tool: tool.short, version: null, edition: null })
              );
              return (
                <li className="onb-row" key={tool.short}>
                  <div className="onb-row-main">
                    <span className="mono strong onb-name" title={tool.short}>{tool.short}</span>
                    {tool.description && (
                      <span className="muted onb-desc" title={tool.description}>
                        {tool.description}
                      </span>
                    )}
                  </div>
                  {inBasket ? (
                    <span className="muted">已在清单</span>
                  ) : (
                    <button
                      className="btn sm"
                      data-onb-add={tool.short}
                      disabled={!basketWritable}
                      onClick={() =>
                        onAdd({
                          tool: tool.short,
                          version: null,
                          edition: null,
                          scope: "global",
                          sources: ["onboarding"]
                        })
                      }
                    >
                      加入清单
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {matched.length === 0 && (
            <p className="muted">没有可显示的工具；可以直接跳过，稍后在工具页手动输入名字。</p>
          )}
          <p className="muted note-line">
            这里记录的是「最新版本」；要固定版本或选发行版，加入清单后在工具详情里改。
          </p>
        </>
      )}

      <div data-onb-presets={presets.status}>
        {presets.status === "error" && (
          <p className="muted note-line" data-onb-presets-note>
            {ONBOARDING_PRESET_UNAVAILABLE}
          </p>
        )}
        {presets.status === "ready" && (
          <>
            <p className="muted note-line" data-onb-presets-intro>
              {ONBOARDING_PRESET_INTRO}
            </p>
            <ul className="onb-list">
              {presets.presets.map((preset) => (
                <li className="onb-row" key={preset.id}>
                  <div className="onb-row-main">
                    <span className="strong onb-name" title={preset.name}>
                      {preset.name}
                    </span>
                    {preset.summary && (
                      <span className="muted onb-desc" title={preset.summary}>
                        {preset.summary}
                      </span>
                    )}
                  </div>
                  <button
                    className="btn sm"
                    data-onb-preset={preset.id}
                    disabled={!basketWritable}
                    onClick={() => onBringInPreset(preset)}
                  >
                    {presetBringInLabel(preset)}
                  </button>
                </li>
              ))}
            </ul>
            <p className="muted note-line" data-onb-presets-hint>
              组合不会执行安装：带入后你还可以删项、改版本，再去清单里看计划。
            </p>
          </>
        )}
      </div>

      <div className="onb-actions">
        <button className="btn ghost" data-onb-later onClick={onClose}>
          稍后再说
        </button>
        <button className="btn primary" data-onb-next onClick={onNext}>
          下一步
        </button>
      </div>
      <p className="muted note-line">
        清单里已有 {basket.items.length} 项；点「下一步」查看完成说明，不会自动安装。
      </p>
    </>
  );
}

