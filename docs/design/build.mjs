import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("./src/", import.meta.url);
const read = (name) => readFileSync(new URL(name, root), "utf8");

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
