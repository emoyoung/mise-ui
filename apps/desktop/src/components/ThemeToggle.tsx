import { THEME_MODE_LABEL, nextThemeMode, resolveTheme, systemPrefersDark, type ThemeMode } from "../theme";

/**
 * 主题切换（顶栏图标按钮）。
 *
 * 三种模式循环：跟随系统 → 浅色 → 深色 → 跟随系统。按钮的 `title` / `aria-label`
 * 说明当前模式与下一次点击的结果，避免「按了不知道会变成什么」。
 *
 * 图标用 `currentColor`，颜色仍由令牌决定；不引入图标依赖。
 */
export function ThemeToggle({ mode, onChange }: { mode: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  const resolved = resolveTheme(mode, systemPrefersDark());
  const next = nextThemeMode(mode);
  const label = `主题：${THEME_MODE_LABEL[mode]}（点击切换为${THEME_MODE_LABEL[next]}）`;

  return (
    <button
      className="icon-btn theme-toggle"
      data-theme-toggle={mode}
      aria-label={label}
      title={label}
      onClick={() => onChange(next)}
    >
      {mode === "system" ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="1.8" y="2.6" width="12.4" height="8.6" rx="1.2" />
          <path d="M5.6 13.6h4.8M8 11.2v2.4" strokeLinecap="round" />
        </svg>
      ) : resolved === "dark" ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M13.4 9.6A5.8 5.8 0 0 1 6.4 2.6a5.8 5.8 0 1 0 7 7Z" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <circle cx="8" cy="8" r="3.1" />
          <path d="M8 1.4v1.6M8 13v1.6M1.4 8h1.6M13 8h1.6M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M12.7 3.3l-1.1 1.1M4.4 11.6l-1.1 1.1" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}
