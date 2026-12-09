/**
 * 主题（浅色 / 深色 / 跟随系统）。
 *
 * 原型里有切换按钮，正式应用早期只做了「跟随系统」，于是用户没有任何入口。
 * 这里把状态收成三种模式，界面只用一个按钮循环切换，偏好存 `localStorage`：
 * 主题是纯界面偏好，不影响 mise，也不该写进应用的 JSON 配置。
 *
 * 纯函数（`resolveTheme` / `nextThemeMode`）不碰 DOM，可以直接被 `node:test` 覆盖。
 */

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "mise-ui-theme";

export const THEME_MODE_LABEL: Record<ThemeMode, string> = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色"
};

/** 切换顺序：跟随系统 → 浅色 → 深色 → 跟随系统。 */
const THEME_ORDER: ThemeMode[] = ["system", "light", "dark"];

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  return THEME_ORDER[(THEME_ORDER.indexOf(mode) + 1) % THEME_ORDER.length];
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
  if (mode === "system") return prefersDark ? "dark" : "light";
  return mode;
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

/** 系统当前是否偏好深色；非浏览器环境按深色处理（与 `index.html` 的首帧默认一致）。 */
export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function readStoredTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

/** 应用主题并记住选择；返回实际生效的明暗。 */
export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode, systemPrefersDark());
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 隐私模式或存储被禁用时不影响本次会话，只是记不住选择。
  }
  return resolved;
}
