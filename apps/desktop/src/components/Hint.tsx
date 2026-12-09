import { useId, type ReactNode } from "react";

/**
 * 「?」提示（M6-01 / ADR-0035）。
 *
 * 解释性文案不再占用页面正文：悬停或键盘聚焦时才出现气泡。不接管点击、
 * 绝对定位不挤占布局，所以可以放在标题、按钮旁边或表格单元格里。
 *
 * 用 `aria-describedby` 把气泡关联到按钮上，读屏在聚焦时读到同一段文字；
 * 可见性由 CSS 的 `:hover` / `:focus-within` 控制，不需要 JS 状态。
 */
export function Hint({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <span className="hint">
      <button type="button" className="hint-btn" aria-label={label} aria-describedby={id}>
        ?
      </button>
      <span className="hint-pop" role="tooltip" id={id}>
        {children}
      </span>
    </span>
  );
}
