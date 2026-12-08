import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("./src/", import.meta.url);
const read = (name) => readFileSync(new URL(name, root), "utf8");

// ---------- 原型（M0 流程证据，已冻结） ----------
let html = read("index.html");
const css = ["css/tokens.css", "css/layout.css", "css/overlays.css"].map(read).join("\n");
const js = ["js/data.js", "js/app.js", "js/basket.js", "js/overlays.js"].map(read).join("\n");

html = html.replace(/<link rel="stylesheet"[^>]*>\s*/g, "");
html = html.replace("</head>", () => `<style>\n${css}\n</style>\n</head>`);
html = html.replace("<!-- MARK:OVERLAYS -->", () => read("overlays.html"));
html = html.replace(/<script src="js\/[^"]+"><\/script>\s*/g, "");
html = html.replace("</body>", () => `<script>\n${js}\n</script>\n</body>`);

writeFileSync(new URL("./prototype.html", import.meta.url), html);
console.log(`prototype.html: ${(html.length / 1024).toFixed(1)} KB`);

// ---------- 样式指南：内联产品真实 CSS，保证与实现零漂移 ----------
const APP_UI = ["tokens.css", "base.css", "components.css"];
const appCss = APP_UI.map((name) =>
  readFileSync(new URL(`../../apps/desktop/src/ui/${name}`, import.meta.url), "utf8")
).join("\n");

let styleguide = readFileSync(new URL("./src/styleguide.html", import.meta.url), "utf8");
styleguide = styleguide.replace("<!-- MARK:APP-CSS -->", () => `<style>\n${appCss}\n</style>`);

writeFileSync(new URL("./styleguide.html", import.meta.url), styleguide);
console.log(`styleguide.html: ${(styleguide.length / 1024).toFixed(1)} KB (app css inlined)`);
