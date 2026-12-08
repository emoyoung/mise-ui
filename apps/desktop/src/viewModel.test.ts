import assert from "node:assert/strict";
import { test } from "node:test";

import type { ToolInstall } from "./api.ts";
import {
  METHOD_LABEL,
  filterTools,
  flattenTools,
  methodNote,
  shellSummary,
  warningHeadline
} from "./viewModel.ts";

const tools: ToolInstall[] = [
  {
    name: "node",
    versions: [
      {
        version: "24.21.0",
        requestedVersion: "24",
        installPath: "C:\\mise\\installs\\node\\24.21.0",
        source: { type: "mise.toml", path: "C:\\mise\\config\\config.toml" },
        installed: true,
        active: true
      }
    ]
  },
  {
    name: "bun",
    versions: [
      {
        version: "1.4.5",
        requestedVersion: null,
        installPath: "C:\\mise\\installs\\bun\\1.4.5",
        source: null,
        installed: true,
        active: false
      },
      {
        version: "1.3.0",
        requestedVersion: "1.3",
        installPath: null,
        source: null,
        installed: false,
        active: false
      }
    ]
  }
];

test("METHOD_LABEL covers every install method", () => {
  assert.deepEqual(Object.keys(METHOD_LABEL).sort(), [
    "homebrew",
    "scoop",
    "standalone",
    "unknown",
    "winget"
  ]);
});

test("methodNote never suggests self-update for package managers", () => {
  assert.match(methodNote("winget", true), /WinGet/);
  assert.match(methodNote("winget", true), /不使用 mise self-update/);
  assert.match(methodNote("scoop", false), /Scoop/);
  assert.match(methodNote("homebrew", false), /Homebrew/);
});

test("methodNote only allows self-update for standalone installs", () => {
  assert.match(methodNote("standalone", true), /允许 mise self-update/);
  assert.match(methodNote("standalone", false), /未识别安装方式/);
  assert.match(methodNote("unknown", false), /不猜测更新命令/);
});

test("shellSummary distinguishes activate, shims and inactive", () => {
  assert.equal(shellSummary(true, true), "activate 已启用");
  assert.equal(shellSummary(false, true), "Shims 模式");
  assert.equal(shellSummary(false, false), "未激活");
});

test("warningHeadline keeps the first line and truncates long output", () => {
  assert.equal(warningHeadline("mise shims are shadowed"), "mise shims are shadowed");

  const multiLine = "mise tool paths are not first in PATH:\n  C:\\a\n  C:\\b";
  assert.equal(warningHeadline(multiLine), "mise tool paths are not first in PATH:");

  const long = "x".repeat(200);
  const headline = warningHeadline(long);
  assert.equal(headline.length, 161);
  assert.ok(headline.endsWith("…"));
});

test("flattenTools emits one row per version, sorted by tool then version", () => {
  const rows = flattenTools(tools);

  assert.deepEqual(
    rows.map((row) => `${row.tool}@${row.version.version}`),
    ["bun@1.3.0", "bun@1.4.5", "node@24.21.0"]
  );
  assert.equal(rows[0].version.installPath, null);
});

test("filterTools matches tool name, version and source path", () => {
  const rows = flattenTools(tools);

  assert.equal(filterTools(rows, "").length, 3);
  assert.deepEqual(
    filterTools(rows, "BUN").map((row) => row.version.version),
    ["1.3.0", "1.4.5"]
  );
  assert.deepEqual(
    filterTools(rows, "24.21").map((row) => row.tool),
    ["node"]
  );
  assert.equal(filterTools(rows, "config.toml").length, 1);
  assert.equal(filterTools(rows, "  ").length, 3);
  assert.equal(filterTools(rows, "python").length, 0);
});
