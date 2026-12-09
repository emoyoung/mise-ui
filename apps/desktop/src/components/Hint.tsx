import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 「?」提示（M6-01 / ADR-0035，2026-12-09 重做定位）。
 *
 * 原来的实现把气泡 `position: absolute` 挂在触发点上，两个问题：
 * 1. 祖先有 `overflow`（`.content`、`.stat small`、`.table-wrap`）就会被裁掉；
 * 2. `left: 50% + translateX(-50%)` 在靠边时必然越出视口。
 *
 * 现在气泡通过 portal 挂到 `body`，`position: fixed` 定位：不再受任何滚动容器裁剪，
 * 坐标按锚点算完再夹到视口内，上方放不下就翻到下方。仍然零依赖。
 *
 * 可见性由 React 状态控制（悬停 / 键盘聚焦 / 点击后保持聚焦），
 * 用 `aria-describedby` 关联气泡，读屏在聚焦时读到同一段文字。
 *
 * 硬规则：`Hint` 的 `<button>` **不能**嵌在另一个 `<button>` 里（非法 HTML）。
 * 需要放在动作旁时，把两者作为兄弟节点包进 `.actions`。
 */

/** 气泡与触发点的间距。 */
const GAP = 8;
/** 气泡与视口边缘的最小留白。 */
const MARGIN = 8;
/** 与 `.hint-pop` 的 `max-width` 保持一致，用于首帧估算。 */
const MAX_WIDTH = 320;

/**
 * 水平方向的可用范围：优先取最近的可滚动祖先（`.content` / `.drawer-body`），
 * 让气泡留在它所属的面板里，而不是压到侧栏或遮罩上；找不到就用视口。
 */
function horizontalBounds(anchor: HTMLElement): { left: number; right: number } {
  let node: HTMLElement | null = anchor.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.clientWidth > 0) {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }
    node = node.parentElement;
  }
  return { left: 0, right: document.documentElement.clientWidth };
}

export function Hint({
  label,
  children,
  placement = "above"
}: {
  label: string;
  children: ReactNode;
  /** 首选方向；空间不够时自动翻到另一侧。 */
  placement?: "above" | "below";
}) {
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const bubbleRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  /** `null` = 还没量到位置，先隐藏，避免闪到左上角。 */
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null);

  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => {
    setOpen(false);
    setPlaced(null);
  }, []);

  /** 鼠标移出时如果焦点还在 `?` 上（刚点过），不要收起——否则键盘与鼠标混用会闪。 */
  const onLeave = useCallback(() => {
    const anchor = anchorRef.current;
    if (anchor && anchor.contains(document.activeElement)) return;
    hide();
  }, [hide]);

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current;
    const bubble = bubbleRef.current;
    if (!anchor || !bubble) return;

    const rect = anchor.getBoundingClientRect();
    const width = bubble.offsetWidth || MAX_WIDTH;
    const height = bubble.offsetHeight;
    const viewportHeight = document.documentElement.clientHeight;

    // 水平：以锚点为中心，再夹进「所属面板」的可用范围（左右各留 MARGIN）。
    const bounds = horizontalBounds(anchor);
    const centered = rect.left + rect.width / 2 - width / 2;
    const minLeft = bounds.left + MARGIN;
    const maxLeft = Math.max(minLeft, bounds.right - width - MARGIN);
    const left = Math.min(Math.max(centered, minLeft), maxLeft);

    const aboveTop = rect.top - GAP - height;
    const belowTop = rect.bottom + GAP;
    const fitsAbove = aboveTop >= MARGIN;
    const fitsBelow = belowTop + height <= viewportHeight - MARGIN;

    const preferBelow = placement === "below";
    const useBelow = preferBelow ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
    const top = useBelow ? belowTop : Math.max(aboveTop, MARGIN);

    setPlaced({ left, top });
  }, [open, placement]);

  // 滚动或改变窗口尺寸时锚点会移动；与其追着跑，不如收起，下次悬停重新算。
  useEffect(() => {
    if (!open) return;
    const onMove = () => hide();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, hide]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, hide]);

  return (
    <span
      ref={anchorRef}
      className="hint"
      onMouseEnter={show}
      onMouseLeave={onLeave}
      onFocus={show}
      onBlur={hide}
    >
      <button type="button" className="hint-btn" aria-label={label} aria-describedby={id}>
        ?
      </button>
      {open &&
        createPortal(
          <span
            ref={bubbleRef}
            className="hint-pop"
            role="tooltip"
            id={id}
            style={{
              left: placed?.left ?? 0,
              top: placed?.top ?? 0,
              visibility: placed ? "visible" : "hidden"
            }}
          >
            {children}
          </span>,
          document.body
        )}
    </span>
  );
}
