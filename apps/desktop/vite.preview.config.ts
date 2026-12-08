import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * UI 预览的静态构建（验收用）。
 *
 * `preview.html` 走的是 mock `invoke`：不连 mise、不写任何文件，页面自带「示例数据」标识。
 * 单独一份配置是为了不动生产构建入口（`index.html` → Tauri 的 frontendDist）。
 */
export default defineConfig({
  plugins: [react()],
  // 相对路径：部署到任意子路径的静态托管都能用。
  base: "./",
  build: {
    target: "chrome105",
    outDir: "dist-preview",
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(import.meta.dirname, "preview.html")
    }
  }
});
