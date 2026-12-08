// 仅开发用的预览入口：先装好 mock 再加载 App，让真实组件走浏览器路径。
// 启动：`pnpm preview:ui` → http://127.0.0.1:1421/preview.html（改代码即时生效）。
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./mock";
import App from "../App";
import "../styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
