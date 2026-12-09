import { useCallback, useEffect, useState } from "react";
import {
  isTauri,
  listPresets,
  type Basket,
  type BasketItem,
  type Preset
} from "../../api";
import {
  ONBOARDING_PRESET_INTRO,
  ONBOARDING_PRESET_UNAVAILABLE,
  onboardingPresets,
  presetBringInLabel
} from "../../viewModel";
import { RegistryPicker } from "../tools/RegistryPicker";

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
 * 挑选工具（M2-06 / M7-04）。
 *
 * registry 列表已抽成 `RegistryPicker`，与工具页的「安装新工具」共用同一个实现；
 * 首启只负责外壳文案与「或者从推荐组合开始」这条次要入口。
 *
 * 下方组合是**并行的次要路径**（M3-05 / ADR-0031）：组合是内置数据、不依赖 mise 检测；
 * 带入只写清单，不安装、不跳确认。组合读不出来就隐藏，不影响挑单项。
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
  const [presets, setPresets] = useState<PresetState>({ status: "loading" });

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
    void loadPresets();
  }, [loadPresets]);

  return (
    <>
      <h2 id="onbTitle">选择工具</h2>
      <p className="onb-lead" id="onbLead">
        列表来自本机 <span className="mono">mise registry</span>，可以只选一个，也可以跳过。
      </p>

      <RegistryPicker
        basket={basket}
        writable={basketWritable}
        onAdd={onAdd}
        source="onboarding"
      />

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
            <ul className="picker-list">
              {presets.presets.map((preset) => (
                <li className="picker-row" key={preset.id}>
                  <div className="picker-row-main">
                    <span className="strong picker-name" title={preset.name}>
                      {preset.name}
                    </span>
                    {preset.summary && (
                      <span className="picker-desc" title={preset.summary}>
                        {preset.summary}
                      </span>
                    )}
                  </div>
                  <div className="picker-actions">
                    <button
                      className="btn sm"
                      data-onb-preset={preset.id}
                      disabled={!basketWritable}
                      onClick={() => onBringInPreset(preset)}
                    >
                      {presetBringInLabel(preset)}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="muted note-line" data-onb-presets-hint>
              组合不会执行安装；带入后可继续修改，再在清单里查看计划。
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
        清单已有 {basket.items.length} 项；下一步查看完成说明，不会自动安装。
      </p>
    </>
  );
}
