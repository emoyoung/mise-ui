import { useMemo, useRef, useState } from "react";
import type { Basket, Preset, PresetItem } from "../../api";
import { findItem, presetItemNote, presetSelectionNote } from "../../viewModel";
import { useDialogFocus } from "../../focus";

/**
 * 组合详情：默认全选，但每一项都能单独取消（M3-03）。
 *
 * 三条约束：
 * 1. **默认全选只是方便**，不是「要求装完」；取消到只剩一项也能加入；
 * 2. 已在清单里的项默认不再选中，避免重复加入（判重仍由清单侧兜底，ADR-0012）；
 * 3. 加入清单 ≠ 安装：底部说明必须保留，且不提供「安装」按钮。
 */
export function PresetDetailDrawer({
  preset,
  basket,
  basketWritable,
  onClose,
  onAddMany
}: {
  preset: Preset;
  basket: Basket;
  basketWritable: boolean;
  onClose: () => void;
  onAddMany: (items: PresetItem[]) => void;
}) {
  /** 可加入的项：已经在本机清单里的默认不选。 */
  const addable = useMemo(
    () =>
      preset.items.map((item) => ({
        item,
        spec: presetItemNote(item),
        already: Boolean(findItem(basket, item))
      })),
    [preset, basket]
  );

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(addable.filter((entry) => !entry.already).map((entry) => entry.spec))
  );

  // 焦点陷阱与背景 inert（M7-03）：与另外三个浮层用同一套实现，不再自建 keydown。
  const panelRef = useRef<HTMLElement | null>(null);
  useDialogFocus(panelRef, { onEscape: onClose });

  const toggle = (spec: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(spec)) next.delete(spec);
      else next.add(spec);
      return next;
    });
  };

  const chosen = addable.filter((entry) => selected.has(entry.spec)).map((entry) => entry.item);

  return (
    <div className="overlay" onClick={onClose}>
      <aside
        ref={panelRef}
        tabIndex={-1}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="presetDetailTitle"
        aria-describedby="presetDetailSub"
        data-preset-detail={preset.id}
        data-preset-selected={`${chosen.length}/${addable.length}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-head">
          <div>
            <div className="drawer-title" id="presetDetailTitle">
              {preset.name}
            </div>
            <div className="drawer-sub" id="presetDetailSub">
              {preset.summary || "逐项选择；默认全选只是方便，不要求全部安装。"}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭组合详情">
            ×
          </button>
        </div>

        <div className="drawer-body">
          <ul className="notes">
            {addable.map(({ item, spec, already }) => (
              <li key={spec}>
                <label className="mono" data-preset-check={spec}>
                  <input
                    type="checkbox"
                    checked={selected.has(spec)}
                    disabled={already}
                    onChange={() => toggle(spec)}
                  />{" "}
                  {spec}
                </label>
                {already ? (
                  <span className="pill out">已在清单</span>
                ) : (
                  <span className="pill">{item.edition ?? "默认发行版"}</span>
                )}
              </li>
            ))}
          </ul>

          <p className="muted note-line" data-preset-selection-note>
            {presetSelectionNote(chosen.length, addable.length)}
          </p>

          <div className="actions">
            <button
              className="btn primary"
              data-preset-add-selected
              disabled={!basketWritable || chosen.length === 0}
              onClick={() => onAddMany(chosen)}
            >
              加入清单{chosen.length > 0 ? ` · ${chosen.length} 项` : ""}
            </button>
            <button className="btn ghost" onClick={onClose}>
              关闭
            </button>
          </div>

          <p className="muted note-line">
            加入清单不会安装，也不会改全局配置；装之前你还会看到一次计划与确认。
          </p>
        </div>
      </aside>
    </div>
  );
}
