import { readFileSync } from "node:fs";

const path = new URL("../docs/design/prototype.html", import.meta.url);
const html = readFileSync(path, "utf8");
const errors = [];

if (html.length < 50_000) errors.push(`prototype too small: ${html.length} bytes`);
if (/<link[^>]+rel=["']stylesheet["']/i.test(html)) errors.push("prototype still references an external stylesheet");
if (/<script[^>]+src=/i.test(html)) errors.push("prototype still references an external script");

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
if (!scripts.length) errors.push("no inline script found");
for (const [index, code] of scripts.entries()) {
  try {
    new Function(code);
  } catch (error) {
    errors.push(`inline script ${index + 1} does not parse: ${error.message}`);
  }
}

const requiredMarkers = [
  "basketOverlay",
  "onbBasketList",
  "onbScope",
  "data-onb-preset-fill",
  "presetOverlay",
  "toolOverlay",
  "mise-ui-theme"
];
for (const marker of requiredMarkers) {
  if (!html.includes(marker)) errors.push(`missing marker: ${marker}`);
}

if (errors.length) {
  console.error("prototype check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`prototype check ok (${(html.length / 1024).toFixed(1)} KB, ${scripts.length} inline script block)`);
