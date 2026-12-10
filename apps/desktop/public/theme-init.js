// 首帧主题：先读用户选择，没有就跟随系统。
//
// 必须是**外部**脚本：打包后的 CSP 是 `script-src 'self'`，内联脚本会被拦掉，
// `<html data-theme>` 的兜底值就会一直生效（表现为「设置是跟随系统，界面却是黑的」）。
(() => {
  let mode = "system";
  try {
    const stored = localStorage.getItem("mise-ui-theme");
    if (stored === "light" || stored === "dark" || stored === "system") mode = stored;
  } catch {
    // 存储不可用时按跟随系统处理。
  }
  const dark =
    mode === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : mode === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
