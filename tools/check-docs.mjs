import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const errors = [];
const required = [
  "README.md",
  "AGENTS.md",
  "LICENSE",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SECURITY.md",
  "CHANGELOG.md",
  "docs/STATUS.md",
  "docs/ROADMAP.md",
  "docs/PRODUCT.md",
  "docs/ARCHITECTURE.md",
  "docs/DECISIONS.md",
  "docs/RELEASING.md",
  "docs/OPEN_SOURCE.md",
  "docs/design/README.md",
  "docs/design/prototype.html",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml",
  ".github/workflows/ci.yml"
];

for (const file of required) {
  if (!existsSync(join(root, file))) errors.push(`missing required file: ${file}`);
}

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

if (existsSync(join(root, "LICENSE"))) {
  const license = read("LICENSE");
  if (!/MIT License/i.test(license)) errors.push("LICENSE does not look like MIT");
}

if (existsSync(join(root, "docs/STATUS.md"))) {
  const status = read("docs/STATUS.md");
  if (!/^Last updated: \d{4}-\d{2}-\d{2}$/m.test(status)) errors.push("STATUS.md missing 'Last updated: YYYY-MM-DD'");
  if (!/^Current milestone:/m.test(status)) errors.push("STATUS.md missing 'Current milestone:'");
  for (const heading of ["## Next actions", "## Verification", "## Handoff"]) {
    if (!status.includes(heading)) errors.push(`STATUS.md missing ${heading}`);
  }
}

if (existsSync(join(root, "CHANGELOG.md"))) {
  const changelog = read("CHANGELOG.md");
  if (!changelog.includes("## [Unreleased]")) errors.push("CHANGELOG.md missing [Unreleased]");
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) out.push(...walk(path));
    else if (extname(name) === ".md") out.push(path);
  }
  return out;
}

function stripCode(markdown) {
  return markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
}

function checkLinks(file) {
  const markdown = stripCode(readFileSync(file, "utf8"));
  const pattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = pattern.exec(markdown))) {
    const target = match[1];
    if (/^(https?:|mailto:|#)/i.test(target)) continue;
    if (target.startsWith("/")) continue;
    const clean = decodeURIComponent(target.split("#")[0].split("?")[0]);
    if (!clean) continue;
    const resolved = resolve(dirname(file), clean);
    if (!existsSync(resolved)) errors.push(`${file}: broken local link -> ${target}`);
  }
}

const markdownFiles = ["README.md", "AGENTS.md", "CONTRIBUTING.md", "CODE_OF_CONDUCT.md", "SECURITY.md", "CHANGELOG.md", ...walk(join(root, "docs"))];

// 冲突标记只在文件开头出现，且一定是 <<<<<<< / ||||||| / >>>>>>> 三者之一。
// 不检查单独的 =======，因为 7 个等号同时是合法的 setext 一级标题下划线。
const conflictMarker = /^(?:<<<<<<<|>>>>>>>|\|\|\|\|\|\|\|)(?: |$)/m;
for (const file of markdownFiles) {
  if (!existsSync(file)) continue;
  if (conflictMarker.test(readFileSync(file, "utf8"))) {
    errors.push(`${file}: unresolved merge conflict marker`);
  }
}

for (const file of markdownFiles) {
  if (existsSync(file)) checkLinks(file);
}

if (errors.length) {
  console.error("docs check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`docs check ok (${markdownFiles.length} markdown files, links verified)`);
