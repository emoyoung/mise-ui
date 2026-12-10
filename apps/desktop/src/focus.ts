import { useEffect, useRef, type RefObject } from "react";

/**
 * 对话框焦点管理（无依赖，原生实现）。
 *
 * 三条规则，对应可访问性验收（见 ADR-0028 / docs/notes/shell-hardening.md）：
 * 1. 打开时把焦点移进面板（面板本身可编程聚焦，读屏先播标题）；关闭后回到触发按钮；
 * 2. Tab / Shift+Tab 在面板内循环，不会跑到背景；
 * 3. 背景用 `inert`（原生：既不可聚焦，也从可访问性树移除），
 *    而不是 `aria-hidden` —— 后者不阻止 Tab 进入，需要额外代码兜底。
 *
 * 注意：`inert` 只加在「面板祖先链之外的兄弟节点」上，因此嵌在页面里的抽屉
 * （工具详情在 `.card` 内部）不会把自己的容器也冻住。
 */

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

/** 面板内当前可聚焦的元素，按 DOM 顺序。 */
export function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.tabIndex >= 0 && element.getClientRects().length > 0
  );
}

/** 把面板之外的同级节点标记为 inert，返回被改动过的节点（供恢复）。 */
function inertOutside(panel: HTMLElement): HTMLElement[] {
  const touched: HTMLElement[] = [];
  let node: HTMLElement | null = panel;
  while (node && node !== document.body) {
    const parent: HTMLElement | null = node.parentElement;
    if (!parent) break;
    for (const sibling of Array.from(parent.children)) {
      if (!(sibling instanceof HTMLElement) || sibling === node) continue;
      if (sibling.hasAttribute("inert")) continue;
      sibling.setAttribute("inert", "");
      touched.push(sibling);
    }
    node = parent;
  }
  return touched;
}

export type DialogFocusOptions = {
  /** 面板是否正在显示。默认 true（组件只在打开时挂载时用默认值）。 */
  active?: boolean;
  /** Escape 的处理交给调用方（各面板的关闭语义不同）。 */
  onEscape?: () => void;
  /** 变化时把焦点重新放回面板：用于面板内部换步骤（首启检测 → 挑选 → 完成）。 */
  resetKey?: string | number;
};

/**
 * 当前打开的面板栈（后进先出）。
 *
 * 抽屉上再叠计划弹层时会出现两个面板同时激活：两者都在 `document` 捕获阶段
 * 监听 Escape，一次按键会把两层一起关掉。键盘只应该由**最上层**处理。
 * 用模块级栈而不是让每个调用方互相传「上层是否打开」——那样每新增一层
 * 都要改所有调用点，且容易漏（清单抽屉 + 计划弹层也有同样的组合）。
 */
const panelStack: symbol[] = [];

function isTopmost(token: symbol): boolean {
  return panelStack[panelStack.length - 1] === token;
}

/**
 * `active` 为真期间启用焦点管理；转回 false 时恢复背景与焦点。
 */
export function useDialogFocus(
  panelRef: RefObject<HTMLElement | null>,
  options: DialogFocusOptions = {}
) {
  const { active = true, onEscape, resetKey } = options;
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    const panel = panelRef.current;
    if (!panel) return;
    const token = Symbol("dialog");
    panelStack.push(token);
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const touched = inertOutside(panel);

    const focusPanel = () => {
      panel.focus({ preventScroll: true });
    };
    focusPanel();

    const onKeyDown = (event: KeyboardEvent) => {
      // 只处理最上层：下层面板可能已被上层遮住并设为 inert，它的
      // Escape / Tab 处理必须让位。
      if (!isTopmost(token)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        escapeRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;

      const items = focusableWithin(panel);
      if (items.length === 0) {
        event.preventDefault();
        focusPanel();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      const inside = current instanceof HTMLElement && panel.contains(current);

      if (event.shiftKey) {
        // 焦点在面板本身（刚打开时）也要回卷：否则浏览器的默认 Shift+Tab
        // 会从面板往前跳到背景（实测落到 body）。
        if (!inside || current === panel || current === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const index = panelStack.indexOf(token);
      if (index >= 0) panelStack.splice(index, 1);
      for (const element of touched) element.removeAttribute("inert");
      // 触发按钮可能已被卸载（如页面切换），此时不做无意义的聚焦。
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (!active || resetKey === undefined) return;
    panelRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
}
