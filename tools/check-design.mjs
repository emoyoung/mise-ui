/**
 * 设计系统校验。
 *
 * 目的：把 docs/design/DESIGN-SYSTEM.md 里「必须遵守」的条款变成可执行检查，
 * 避免下一个人（或下一次会话）为了赶功能把样式改回小字号与硬编码色值。
 *
 * 检查项见 DESIGN-SYSTEM.md 第 10 节。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const errors = [];
const notes = [];
const read = (rel) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

const UI = [
  "apps/desktop/src/ui/tokens.css",
  "apps/desktop/src/ui/base.css",
  "apps/desktop/src/ui/components.css"
];
const SHELL = "apps/desktop/src/styles.css";
const STYLEGUIDE = "docs/design/styleguide.html";
const DOC = "docs/design/DESIGN-SYSTEM.md";

/* ---------- 1. 文件存在 ---------- */
for (const file of [...UI, SHELL, STYLEGUIDE, DOC]) {
  if (!existsSync(join(root, file))) errors.push(`missing file: ${file}`);
}
if (errors.length) {
  console.error("design check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const tokens = read(UI[0]);
const base = read(UI[1]);
const components = read(UI[2]);
const shell = read(SHELL);
const styleguide = read(STYLEGUIDE);
const doc = read(DOC);

/* ---------- 2. 唯一令牌源：styles.css 按序导入 ---------- */
const imports = ['@import "./ui/tokens.css";', '@import "./ui/base.css";', '@import "./ui/components.css";'];
let cursor = -1;
for (const line of imports) {
  const at = shell.indexOf(line);
  if (at === -1) {
    errors.push(`${SHELL} 必须导入 ${line}`);
    continue;
  }
  if (at < cursor) errors.push("ui 样式导入顺序必须是 tokens → base → components");
  cursor = at;
}

/* ---------- 3. 明暗令牌必须成对 ---------- */
function blockAfter(selector) {
  const start = tokens.indexOf(selector);
  if (start === -1) return "";
  const open = tokens.indexOf("{", start);
  const close = tokens.indexOf("\n}", open);
  return tokens.slice(open, close === -1 ? undefined : close);
}

function names(text) {
  return new Set([...text.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1]));
}

const darkBlock = blockAfter(':root,\n:root[data-theme="dark"]');
const lightBlock = blockAfter(':root[data-theme="light"]');
if (!darkBlock) errors.push("tokens.css 找不到深色令牌块 `:root, :root[data-theme=\"dark\"]`");
if (!lightBlock) errors.push('tokens.css 找不到浅色令牌块 `:root[data-theme="light"]`');

const darkNames = names(darkBlock);
const lightNames = names(lightBlock);
if (darkNames.size === 0) errors.push("深色令牌块没有解析到任何令牌");
for (const name of darkNames) {
  if (!lightNames.has(name)) errors.push(`令牌只在深色主题定义：${name}（浅色主题会露底）`);
}
for (const name of lightNames) {
  if (!darkNames.has(name)) errors.push(`令牌只在浅色主题定义：${name}（深色主题会露底）`);
}
notes.push(`主题成对令牌 ${darkNames.size} 个`);

/* ---------- 4. 颜色字面量只允许出现在 tokens.css ---------- */
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(/g;
for (const [file, text] of [
  [UI[1], base],
  [UI[2], components],
  [SHELL, shell]
]) {
  const hits = [...text.matchAll(COLOR_LITERAL)].map((match) => match[0]);
  for (const hit of new Set(hits)) {
    errors.push(`${file} 出现颜色字面量 \`${hit}\`，请改用 tokens.css 的 var(--token)`);
  }
}

/* ---------- 5. 字号下限 12px ---------- */
for (const [file, text] of [
  [UI[1], base],
  [UI[2], components],
  [SHELL, shell]
]) {
  for (const match of text.matchAll(/font-size\s*:\s*([\d.]+)px/g)) {
    const size = Number(match[1]);
    if (size < 12) errors.push(`${file} 出现 ${size}px 字号：设计系统下限是 12px（--text-xs）`);
  }
}

/* ---------- 6. 禁止 !important（仅两处允许：降级动效、[hidden]） ---------- */
const reducedMotion = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\n\}/;
const hiddenRule = /\[hidden\]\s*\{[^}]*\}/;
const withoutAllowedImportant = (text) => text.replace(reducedMotion, "").replace(hiddenRule, "");
for (const [file, text] of [
  [UI[1], withoutAllowedImportant(base)],
  [UI[2], components],
  [SHELL, shell]
]) {
  if (text.includes("!important")) errors.push(`${file} 使用了 !important：请通过调整令牌或选择器层级解决`);
}

/* ---------- 7. 核心令牌必须在文档中可查 ---------- */
const REQUIRED = [
  "--background",
  "--foreground",
  "--card",
  "--popover",
  "--sidebar",
  "--muted",
  "--accent",
  "--primary",
  "--success",
  "--warning",
  "--destructive",
  "--border",
  "--input",
  "--ring",
  "--text-xs",
  "--text-sm",
  "--text-base",
  "--text-md",
  "--text-xl",
  "--radius",
  "--space-1",
  "--space-12"
];
const allNames = names(tokens);
for (const token of REQUIRED) {
  if (!allNames.has(token)) errors.push(`tokens.css 缺少核心令牌 ${token}`);
  else if (!doc.includes(token)) errors.push(`${DOC} 未说明核心令牌 ${token}`);
}

/* ---------- 8. 样式指南必须由当前 CSS 构建 ---------- */
for (const [file, text] of [
  [UI[0], tokens],
  [UI[1], base],
  [UI[2], components]
]) {
  if (!styleguide.includes(text.trim())) {
    errors.push(`${STYLEGUIDE} 与 ${file} 不同步：请运行 node docs/design/build.mjs`);
  }
}
for (const marker of ['id="color"', 'id="type"', 'id="space"', 'id="components"', 'id="rules"', 'id="swatches"']) {
  if (!styleguide.includes(marker)) errors.push(`${STYLEGUIDE} 缺少锚点 ${marker}`);
}
if (!styleguide.includes("MARK:APP-CSS") && !styleguide.includes("--radius: 10px")) {
  errors.push(`${STYLEGUIDE} 没有内联产品令牌，可能构建失败`);
}

/* ---------- 结果 ---------- */
if (errors.length) {
  console.error("design check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`design check ok (${notes.join("；")}；颜色字面量 0；字号下限 12px；!important 0)`);
