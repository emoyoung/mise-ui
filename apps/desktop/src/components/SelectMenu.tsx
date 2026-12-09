import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";

/**
 * 下拉选择（M7-21）。
 *
 * 原生 `<select>` 的**展开列表由系统绘制**，CSS 管不到：Windows 会画出自己的行高、
 * 灰底与滚动条，和整页不是一套。这里改成自绘 listbox，但保留键盘操作：
 * ↑↓ 移动、Enter 选中、Esc 关闭、输入即筛选。
 *
 * 定位沿用 `Hint` 的做法：portal 到 `body` + `position: fixed`，坐标按触发点算，
 * 下方放不下就翻到上方。**不能**用 `position: absolute`——抽屉的 `overflow-y: auto`
 * 会把列表裁掉一半。
 *
 * 与抽屉的 Escape 冲突：`useDialogFocus` 在 `document` 的捕获阶段监听 Escape，
 * 比 React 的冒泡处理更早。所以这里在 `window` 捕获阶段拦一次（window 早于 document），
 * 只关下拉、不关抽屉。
 */

export interface SelectOption {
  value: string;
  label: string;
  /** 右侧的次要信息，如「130 个版本」。 */
  hint?: string;
}

/** 列表与触发点的间距。 */
const GAP = 4;
/** 列表与视口边缘的最小留白。 */
const MARGIN = 8;
/** 超过这个数量才给搜索框：8 个以内扫一眼就够，多一个输入框反而慢。 */
const SEARCH_THRESHOLD = 8;

export function SelectMenu({
  value,
  options,
  placeholder,
  onChange,
  ariaLabel
}: {
  /** 当前值；`null` 表示未选择。 */
  value: string | null;
  options: SelectOption[];
  placeholder: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [placed, setPlaced] = useState<{ left: number; top: number; width: number } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const baseId = useId();

  const selected = options.find((option) => option.value === value) ?? null;
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return options;
    return options.filter((option) => option.label.toLowerCase().includes(keyword));
  }, [options, query]);
  const searchable = options.length > SEARCH_THRESHOLD;

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setQuery("");
    setPlaced(null);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openMenu = useCallback(() => {
    const index = options.findIndex((option) => option.value === value);
    setActive(index >= 0 ? index : 0);
    setQuery("");
    setPlaced(null);
    setOpen(true);
  }, [options, value]);

  /** 量一次再定位：先按下方展开，放不下翻到上方，水平夹进视口。 */
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const pop = popRef.current;
    if (!trigger || !pop) return;

    const rect = trigger.getBoundingClientRect();
    const height = pop.offsetHeight;
    const viewportHeight = document.documentElement.clientHeight;
    const viewportWidth = document.documentElement.clientWidth;
    const below = rect.bottom + GAP;
    const top =
      below + height <= viewportHeight - MARGIN
        ? below
        : Math.max(MARGIN, rect.top - GAP - height);
    const left = Math.min(
      Math.max(rect.left, MARGIN),
      Math.max(MARGIN, viewportWidth - rect.width - MARGIN)
    );

    setPlaced((current) =>
      current && current.left === left && current.top === top && current.width === rect.width
        ? current
        : { left, top, width: rect.width }
    );
  }, [open, filtered.length]);

  // 打开后把焦点放进列表：有搜索框就进搜索框，否则进 listbox。
  // 必须等定位完成（`placed` 落地、弹层从 visibility:hidden 转为可见）后再聚焦，
  // 否则 focus() 作用在隐藏元素上会被忽略，键盘操作全部失效。
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const pop = popRef.current;
      if (!pop) return;
      const search = pop.querySelector<HTMLInputElement>(".select-search");
      (search ?? pop).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Escape 必须在 window 的捕获阶段拦：抽屉的 useDialogFocus 监听的是 document 捕获。
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close]);

  // 点空白处关闭；滚动画布时也关（列表内部滚动不算）。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    const onScroll = (event: Event) => {
      if (popRef.current?.contains(event.target as Node)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, close]);

  // 键盘移动时让选中项留在可视区。
  // 不用 `scrollIntoView`：它会连带滚动所有可滚动祖先（包括 overflow:hidden 的弹层本身），
  // 实测会把搜索框顶出可视区、行叠在搜索框上。这里只调整列表自己的 scrollTop。
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!list || !item) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top) {
      list.scrollTop -= listRect.top - itemRect.top;
    } else if (itemRect.bottom > listRect.bottom) {
      list.scrollTop += itemRect.bottom - listRect.bottom;
    }
  }, [open, active]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Tab") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => Math.min(Math.max(index + delta, 0), filtered.length - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = filtered[active];
      if (!option) return;
      onChange(option.value);
      close();
    }
  };

  const optionId = (index: number) => `${baseId}-option-${index}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
      >
        <span className={`select-value${selected ? "" : " is-placeholder"}`}>
          {selected?.label ?? placeholder}
        </span>
        {selected?.hint && <span className="select-value-hint">{selected.hint}</span>}
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path
            d="M4 6.5 8 10.5 12 6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            className="select-pop"
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={-1}
            aria-activedescendant={filtered[active] ? optionId(active) : undefined}
            style={{
              left: placed?.left ?? 0,
              top: placed?.top ?? 0,
              width: placed?.width,
              visibility: placed ? "visible" : "hidden"
            }}
            onKeyDown={onKeyDown}
          >
            {searchable && (
              <input
                className="select-search"
                role="combobox"
                aria-expanded="true"
                aria-controls={`${baseId}-list`}
                aria-autocomplete="list"
                aria-label={`筛选${ariaLabel}`}
                placeholder="输入关键字筛选"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
              />
            )}

            <ul className="select-list" id={`${baseId}-list`} ref={listRef}>
              {filtered.length === 0 && <li className="select-empty">没有匹配的项</li>}
              {filtered.map((option, index) => (
                <li
                  key={option.value}
                  id={optionId(index)}
                  data-index={index}
                  role="option"
                  aria-selected={option.value === value}
                  className={`select-option${index === active ? " is-active" : ""}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => {
                    onChange(option.value);
                    close();
                  }}
                >
                  <span className="select-option-label">{option.label}</span>
                  {option.hint && <span className="select-option-hint">{option.hint}</span>}
                  {option.value === value && (
                    <svg
                      className="select-option-check"
                      viewBox="0 0 16 16"
                      width="14"
                      height="14"
                      aria-hidden="true"
                    >
                      <path
                        d="M3.5 8.5 6.5 11.5 12.5 4.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </li>
              ))}
            </ul>
          </div>,
          document.body
        )}
    </>
  );
}
