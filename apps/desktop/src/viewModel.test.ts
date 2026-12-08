import assert from "node:assert/strict";
import { test } from "node:test";

import type { Basket, BasketItem, InstallPlan, PreflightItem, PreflightReport, ToolInstall } from "./api.ts";
import {
  DEFAULT_EDITION_LABEL,
  EMPTY_BASKET,
  EMPTY_PREFLIGHT,
  INSTALL_STATUS_LABEL,
  METHOD_LABEL,
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  SCOPES,
  SCOPE_LABEL,
  addItem,
  basketKey,
  basketSummary,
  clearBasket,
  editionGroups,
  editionSummary,
  filterTools,
  findItem,
  installOutcomeNote,
  installPlanNote,
  flattenTools,
  itemSpec,
  methodNote,
  needsEditionChoice,
  preflightIndex,
  preflightNote,
  preflightSummary,
  removeItem,
  scopeNote,
  setItemScope,
  shellSummary,
  warningHeadline
} from "./viewModel.ts";

const tools: ToolInstall[] = [
  {
    name: "node",
    versions: [
      {
        version: "24.21.0",
        edition: null,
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
        edition: null,
        requestedVersion: null,
        installPath: "C:\\mise\\installs\\bun\\1.4.5",
        source: null,
        installed: true,
        active: false
      },
      {
        version: "1.3.0",
        edition: null,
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

function item(tool: string, version: string | null, extra: Partial<BasketItem> = {}): BasketItem {
  return { tool, version, edition: null, scope: "global", sources: ["tools"], ...extra };
}

test("SCOPE_LABEL covers both scopes and scopeNote states the config impact", () => {
  assert.deepEqual(SCOPES, ["global", "installOnly"]);
  assert.deepEqual(Object.keys(SCOPE_LABEL).sort(), ["global", "installOnly"]);

  assert.match(scopeNote("global", "C:\\Users\\dev\\AppData\\Local\\mise\\config"), /写入全局配置/);
  assert.match(scopeNote("global", "C:\\Users\\dev\\AppData\\Local\\mise\\config"), /mise\\config/);
  assert.match(scopeNote("global", null), /未报告配置目录/);
  assert.match(scopeNote("installOnly", "C:\\Users\\dev\\AppData\\Local\\mise\\config"), /不修改任何配置文件/);
});

test("basketKey and itemSpec distinguish version and edition", () => {
  assert.equal(basketKey(item("node", "24.21.0")), "node@24.21.0");
  assert.equal(basketKey(item("node", null)), "node@latest");
  assert.equal(basketKey(item("java", "25", { edition: "temurin" })), "java@25#temurin");
  assert.equal(basketKey(item("  node  ", " 24 ")), "node@24");

  assert.equal(itemSpec(item("node", "24.21.0")), "node@24.21.0");
  assert.equal(itemSpec(item("node", null)), "node@latest");
  assert.equal(itemSpec(item("java", "25", { edition: "temurin" })), "java@25（temurin）");
});

test("addItem merges sources for the same tool, version and edition", () => {
  const first = addItem(EMPTY_BASKET, item("node", "24", { sources: ["tools"] }));
  const second = addItem(first, item("node", "24", { sources: ["preset:web", "tools"] }));

  assert.equal(second.items.length, 1);
  assert.deepEqual(second.items[0].sources, ["preset:web", "tools"]);
  // 原始清单不被修改，便于失败时回退到磁盘状态。
  assert.deepEqual(first.items[0].sources, ["tools"]);
});

test("addItem keeps different editions apart and lets the last scope win", () => {
  const withJava = addItem(EMPTY_BASKET, item("java", "25"));
  const withEdition = addItem(withJava, item("java", "25", { edition: "temurin" }));
  assert.equal(withEdition.items.length, 2);

  const switched = addItem(withEdition, item("java", "25", { scope: "installOnly" }));
  assert.equal(switched.items.length, 2);
  assert.equal(findItem(switched, { tool: "java", version: "25", edition: null })?.scope, "installOnly");
  assert.equal(findItem(switched, { tool: "java", version: "25", edition: "temurin" })?.scope, "global");
});

test("addItem ignores blank tool names and trims values", () => {
  const unchanged = addItem(EMPTY_BASKET, item("   ", "24"));
  assert.equal(unchanged, EMPTY_BASKET);

  const trimmed = addItem(EMPTY_BASKET, item("  node  ", " 24 ", { sources: [" tools ", ""] }));
  assert.equal(trimmed.items[0].tool, "node");
  assert.equal(trimmed.items[0].version, "24");
  assert.deepEqual(trimmed.items[0].sources, ["tools"]);
});

test("basket items are sorted by tool name case-insensitively, then version", () => {
  let basket: Basket = EMPTY_BASKET;
  for (const entry of [item("Rust", null), item("bun", "1.4.5"), item("Node", "24"), item("bun", "1.3.0")]) {
    basket = addItem(basket, entry);
  }

  assert.deepEqual(
    basket.items.map((entry) => basketKey(entry)),
    ["bun@1.3.0", "bun@1.4.5", "Node@24", "Rust@latest"]
  );
});

test("removeItem, setItemScope and clearBasket target one key", () => {
  let basket = addItem(EMPTY_BASKET, item("node", "24"));
  basket = addItem(basket, item("node", "22"));

  const scoped = setItemScope(basket, "node@22", "installOnly");
  assert.equal(findItem(scoped, { tool: "node", version: "22", edition: null })?.scope, "installOnly");
  assert.equal(findItem(scoped, { tool: "node", version: "24", edition: null })?.scope, "global");

  const removed = removeItem(scoped, "node@22");
  assert.equal(removed.items.length, 1);
  assert.equal(removeItem(removed, "node@22").items.length, 1);

  assert.equal(clearBasket(removed).items.length, 0);
});

test("basketSummary reports the scope split so config writes stay visible", () => {
  assert.equal(basketSummary(EMPTY_BASKET), "还没有选择工具");

  let basket = addItem(EMPTY_BASKET, item("node", "24"));
  basket = addItem(basket, item("bun", "1.4.5", { scope: "installOnly" }));

  assert.equal(basketSummary(basket), "2 个工具 · 1 个写入全局配置 · 1 个仅安装");
});

// ---------------------------------------------------------------------------
// 发行版分组（ADR-0016）
// ---------------------------------------------------------------------------

test("editionGroups treats versions without a prefix as the default edition", () => {
  const groups = editionGroups([
    { version: "24.21.0", edition: null, createdAt: null },
    { version: "22.14.0", edition: "  ", createdAt: null }
  ]);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].edition, null);
  assert.equal(groups[0].label, DEFAULT_EDITION_LABEL);
  assert.deepEqual(
    groups[0].versions.map((entry) => entry.version),
    ["24.21.0", "22.14.0"]
  );
  // 只有一个发行版时不打扰用户，不出下拉框。
  assert.equal(needsEditionChoice(groups), false);
});

test("editionGroups sorts editions by name and keeps the default edition last", () => {
  const groups = editionGroups([
    { version: "3.12.0", edition: "cpython", createdAt: null },
    { version: "24.1.0", edition: "graalpy", createdAt: null },
    { version: "3.10.14", edition: "pypy3.10", createdAt: null },
    { version: "3.14.0", edition: null, createdAt: null }
  ]);

  assert.deepEqual(
    groups.map((group) => group.edition),
    ["cpython", "graalpy", "pypy3.10", null]
  );
  assert.equal(needsEditionChoice(groups), true);
});

test("editionGroups compares versions numerically so 10 ranks above 9", () => {
  const groups = editionGroups([
    { version: "9.1.0", edition: "temurin", createdAt: null },
    { version: "10.0.0", edition: "temurin", createdAt: null }
  ]);

  assert.deepEqual(
    groups[0].versions.map((entry) => entry.version),
    ["10.0.0", "9.1.0"]
  );
});

test("editionSummary states how many editions exist instead of hiding it", () => {
  assert.equal(editionSummary([]), "尚未加载可安装版本");
  assert.equal(
    editionSummary(editionGroups([{ version: "24.21.0", edition: null, createdAt: null }])),
    "该工具只有 1 个发行版：默认发行版"
  );
  assert.equal(
    editionSummary(
      editionGroups([
        { version: "3.12.0", edition: "cpython", createdAt: null },
        { version: "3.10.14", edition: "pypy3.10", createdAt: null }
      ])
    ),
    "该工具有 2 个发行版：cpython、pypy3.10；选一个后才会列出对应版本。"
  );
});

test("editionSummary truncates long edition lists and reports the total", () => {
  // java 实测有 53 个发行版：全部铺开会变成一堵墙，只列前 6 个并给出总数。
  const versions = Array.from({ length: 8 }, (_, index) => ({
    version: `ed${index}-21.0.${index}`,
    edition: `ed${index}`,
    createdAt: null
  }));
  const summary = editionSummary(editionGroups(versions));

  assert.match(summary, /该工具有 8 个发行版：/);
  assert.match(summary, /ed0、ed1、ed2、ed3、ed4、ed5/);
  assert.match(summary, /等（共 8 个）/);
  assert.doesNotMatch(summary, /ed7/);
});

// ---------------------------------------------------------------------------
// 预检（M2-03）
//
// 分类规则在 Rust 侧锁定，这里锁定界面文案：结论必须带解释，不能只给颜色。
// ---------------------------------------------------------------------------

function preflightItem(overrides: Partial<PreflightItem> = {}): PreflightItem {
  return {
    tool: "node",
    version: "24.21.0",
    edition: null,
    scope: "global",
    kind: "reuse",
    reason: "alreadyInstalled",
    installedVersions: ["24.21.0"],
    relatedVersion: "24.21.0",
    command: "mise use --global node@24.21.0",
    ...overrides
  };
}

function report(items: PreflightItem[], overrides: Partial<PreflightReport["summary"]> = {}): PreflightReport {
  const count = (kind: PreflightItem["kind"]) => items.filter((item) => item.kind === kind).length;
  return {
    items,
    summary: {
      total: items.length,
      reuse: count("reuse"),
      new: count("new"),
      upgrade: count("upgrade"),
      verify: count("verify"),
      configWrites: items.filter((item) => item.scope === "global").length,
      ...overrides
    }
  };
}

test("preflight labels and tones cover all four kinds including verify", () => {
  assert.deepEqual(PREFLIGHT_LABEL, { reuse: "复用", new: "新装", upgrade: "升级", verify: "需确认" });
  // 红色留给错误与阻塞态，「需确认」用警告色而不是红色。
  assert.equal(PREFLIGHT_TONE.reuse, "green");
  assert.equal(PREFLIGHT_TONE.verify, "amber");
  assert.equal(PREFLIGHT_TONE.new, "accent");
});

test("preflightNote explains a reuse without asking the user to do anything", () => {
  assert.match(preflightNote(preflightItem()), /已安装该版本/);
  assert.match(preflightNote(preflightItem()), /不会重新下载/);
});

test("preflightNote says a fresh tool will be downloaded", () => {
  const note = preflightNote(
    preflightItem({ tool: "bun", kind: "new", reason: "toolNotInstalled", installedVersions: [], relatedVersion: null })
  );
  assert.match(note, /本机还没有 bun/);
});

test("preflightNote distinguishes configured-but-not-downloaded from reuse", () => {
  const note = preflightNote(
    preflightItem({ kind: "new", reason: "presentButNotDownloaded", installedVersions: [] })
  );
  assert.match(note, /没有下载到本机/);
});

test("preflightNote names the installed versions behind an upgrade", () => {
  const note = preflightNote(
    preflightItem({
      version: "24.30.0",
      kind: "upgrade",
      reason: "otherVersionInstalled",
      installedVersions: ["24.21.0", "22.5.0"],
      relatedVersion: "24.21.0"
    })
  );
  assert.match(note, /本机已装 24\.21\.0、22\.5\.0/);
  assert.match(note, /24\.30\.0 会作为另一个版本新增/);
  assert.match(note, /不覆盖已装版本/);
});

test("preflightNote warns about a version regression instead of calling it an upgrade", () => {
  const note = preflightNote(
    preflightItem({ version: "22.5.0", kind: "verify", reason: "versionRegression" })
  );
  assert.match(note, /22\.5\.0 更低/);
  assert.match(note, /版本回退/);
});

test("preflightNote explains edition conflicts and unknown editions", () => {
  const differs = preflightNote(
    preflightItem({
      tool: "java",
      version: "liberica-25.0.4+101",
      edition: "liberica",
      kind: "verify",
      reason: "editionDiffers",
      installedVersions: ["temurin-25.0.4+101"],
      relatedVersion: "temurin-25.0.4+101"
    })
  );
  assert.match(differs, /同版本已有其他发行版/);
  assert.match(differs, /并存两个实现/);

  const unknown = preflightNote(
    preflightItem({
      tool: "java",
      version: "temurin-25.0.4+101",
      edition: null,
      kind: "verify",
      reason: "editionUnknown",
      installedVersions: ["temurin-25.0.4+101"],
      relatedVersion: "temurin-25.0.4+101"
    })
  );
  assert.match(unknown, /没有发行版信息/);
});

test("preflightNote refuses to guess when the version is unspecified", () => {
  const note = preflightNote(
    preflightItem({
      version: null,
      kind: "verify",
      reason: "versionUnspecified",
      command: "mise use --global node@latest"
    })
  );
  assert.match(note, /latest/);
  assert.match(note, /无法离线判断/);
});

test("preflightNote truncates long installed version lists", () => {
  const note = preflightNote(
    preflightItem({
      kind: "upgrade",
      reason: "otherVersionInstalled",
      installedVersions: ["24.21.0", "24.20.0", "24.19.0", "24.18.0"],
      version: "24.30.0"
    })
  );
  assert.match(note, /24\.21\.0、24\.20\.0、24\.19\.0 等/);
  assert.doesNotMatch(note, /24\.18\.0/);
});

test("preflightSummary counts kinds and separates downloads from config writes", () => {
  const summary = preflightSummary(
    report([
      preflightItem(),
      preflightItem({ tool: "bun", kind: "new", reason: "toolNotInstalled", scope: "installOnly" }),
      preflightItem({ tool: "pnpm", kind: "upgrade", reason: "otherVersionInstalled" }),
      preflightItem({ tool: "java", kind: "verify", reason: "editionDiffers" })
    ])
  );

  assert.match(summary, /共 4 项/);
  assert.match(summary, /复用 1/);
  assert.match(summary, /新装 1/);
  assert.match(summary, /升级 1/);
  assert.match(summary, /需确认 1/);
  assert.match(summary, /需要下载 2 项/);
  assert.match(summary, /写入全局配置 3 项/);
});

test("preflightSummary says the basket is empty instead of reporting zeros", () => {
  assert.match(preflightSummary(EMPTY_PREFLIGHT), /清单为空/);
  assert.equal(EMPTY_PREFLIGHT.summary.total, 0);
});

test("preflightIndex keeps different editions of the same version apart", () => {
  const index = preflightIndex(
    report([
      preflightItem({ tool: "java", version: "25.0.4", edition: "temurin" }),
      preflightItem({ tool: "java", version: "25.0.4", edition: "liberica" })
    ])
  );

  assert.equal(index.size, 2);
  assert.equal(index.get("java@25.0.4#temurin")?.edition, "temurin");
  assert.equal(index.get("java@25.0.4#liberica")?.edition, "liberica");
});

// ---------------------------------------------------------------------------
// 安装（M2-04）
//
// 计划与执行在 Rust；这里锁定「跑什么、改哪里、结果如何」的文案。
// ---------------------------------------------------------------------------

function installPlan(overrides: Partial<InstallPlan> = {}): InstallPlan {
  return {
    tool: "bun",
    version: "1.4.6",
    edition: null,
    scope: "global",
    spec: "bun@1.4.6",
    args: ["use", "--global", "bun@1.4.6"],
    display: "mise use --global bun@1.4.6",
    writesConfig: true,
    targetConfig: "C:\\Users\\dev\\AppData\\Local\\mise\\config\\config.toml",
    preflight: preflightItem({ tool: "bun", version: "1.4.6", kind: "upgrade", reason: "otherVersionInstalled" }),
    requiresConfirmation: false,
    ...overrides
  };
}

test("installPlanNote names the command and the target config file", () => {
  const note = installPlanNote(installPlan());
  assert.ok(note.includes("mise use --global bun@1.4.6"), note);
  assert.ok(note.includes("写入全局配置"), note);
  assert.ok(note.includes("config.toml"), note);
});

test("installPlanNote never implies a config write for install-only scope", () => {
  const note = installPlanNote(
    installPlan({ scope: "installOnly", args: ["install", "bun@1.4.6"], display: "mise install bun@1.4.6", writesConfig: false, targetConfig: null })
  );
  assert.match(note, /mise install bun@1\.4\.6/);
  assert.match(note, /不写配置/);
  assert.doesNotMatch(note, /写入全局配置/);
});

test("installPlanNote admits an unknown config path instead of guessing", () => {
  const note = installPlanNote(installPlan({ targetConfig: null }));
  assert.match(note, /配置文件路径未报告/);
});

test("installOutcomeNote reports exit code and duration", () => {
  assert.equal(INSTALL_STATUS_LABEL.succeeded, "安装成功");
  assert.equal(
    installOutcomeNote({ status: "succeeded", exitCode: 0, stdout: "", stderr: "", durationMs: 1_400 }),
    "安装成功 · 退出码 0 · 用时 1.4s"
  );
  assert.equal(
    installOutcomeNote({ status: "failed", exitCode: 2, stdout: "", stderr: "boom", durationMs: 250 }),
    "安装失败 · 退出码 2 · 用时 0.3s"
  );
});

test("installOutcomeNote says the exit code is missing rather than inventing zero", () => {
  assert.match(
    installOutcomeNote({ status: "failed", exitCode: null, stdout: "", stderr: "killed", durationMs: 10 }),
    /退出码未报告/
  );
});
