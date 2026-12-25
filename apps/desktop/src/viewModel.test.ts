import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Basket,
  BasketItem,
  BatchPlan,
  InstallMethodReport,
  InstallPlan,
  LifecycleOutcome,
  LifecyclePlan,
  PreflightItem,
  PreflightReport,
  ProjectDiff,
  ProjectRequest,
  ProjectScan,
  RegistryTool,
  RemoteVersion,
  ShellIntegrationReport,
  ToolInstall,
  UpdateReport,
  UpgradePlan,
  IgnoredUpdate
} from "./api.ts";
import {
  batchLogKey,
  directoryDialogOptions,
  formatBytes,
  onboardingReadyLead,
  parseBatchProgress,
  DEFAULT_EDITION_LABEL,
  EMPTY_BASKET,
  EVIDENCE_KIND_LABEL,
  EMPTY_BATCH,
  MAX_BATCH_LOG_LINES,
  EMPTY_PREFLIGHT,
  INSTALL_STATUS_LABEL,
  METHOD_LABEL,
  HISTORY_EMPTY_TEXT,
  HISTORY_EXPORT_WARNING,
  HISTORY_NOTE,
  HISTORY_UNAVAILABLE_NOTE,
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  PROJECT_COPY_NOTE,
  PROJECT_SOURCE_LABEL,
  PROJECT_STATE_LABEL,
  PROJECT_STATE_TONE,
  SCOPES,
  SCOPE_LABEL,
  addItem,
  addItems,
  applyBatchEvent,
  applyIgnoredUpdates,
  batchConfirmNote,
  batchPlanNote,
  batchResultNote,
  batchStarted,
  basketKey,
  basketAfterBatch,
  basketSummary,
  clearBasket,
  editionGroups,
  editionOptions,
  environmentIssues,
  evidenceSummary,
  historyActionText,
  historyClearLabel,
  historyExportDone,
  historyKindLabel,
  historyOutcomeLabel,
  historyOutcomeTone,
  historyTimestamp,
  historyUnavailableText,
  findItem,
  compareInstalledVersions,
  installedGroupNote,
  installedFilterCounts,
  installedFilterOptions,
  installedGroups,
  installedStatus,
  versionChannel,
  versionChannelCounts,
  installedVersionNotes,
  isAdvisoryWarning,
  installOutcomeNote,
  installPlanNote,
  installGuidance,
  itemSpec,
  lifecycleAvailabilityNote,
  lifecycleDebugNote,
  lifecycleHasCommand,
  lifecycleHeadline,
  lifecycleOutcomeNote,
  lifecycleScopeNote,
  methodNote,
  needsEditionChoice,
  onboardingBasketNote,
  ONBOARDING_PRESET_INTRO,
  ONBOARDING_PRESET_UNAVAILABLE,
  onboardingPresetNote,
  onboardingPresets,
  parentPath,
  presetBringInLabel,
  PRESETS_UNVERIFIED_NOTE,
  PRESET_CATEGORY_LABEL,
  PRESET_CATEGORY_ORDER,
  APP_UPDATE_LABEL,
  appUpdateTone,
  filterPresets,
  presetAddedNote,
  presetCardNote,
  presetIssueNote,
  presetIssuesHeadline,
  presetItemNote,
  presetSelectionNote,
  platformFamily,
  preflightIndex,
  preflightNote,
  preflightRiskNote,
  preflightSummary,
  projectActionable,
  projectDiffNote,
  projectRequestLabel,
  projectRootHint,
  projectSummaryText,
  TOOL_CATALOG,
  TOOL_CATEGORY_LABEL,
  TOOL_CATEGORY_ORDER,
  browseNote,
  catalogGroups,
  catalogNote,
  filterCatalog,
  filterRemoteVersions,
  isPrereleaseVersion,
  ltsRule,
  majorVersion,
  registryMatches,
  registryMatchNote,
  registryMatchReason,
  registrySummary,
  removeItem,
  replaceItem,
  basketScopeConflicts,
  basketScopeNote,
  scopeConflictNotes,
  sourceLabel,
  sourcesNote,
  setItemScope,
  SHELL_EVIDENCE_KIND_LABEL,
  SHELL_MODE_DOT,
  SHELL_MODE_LABEL,
  shellEvidenceSummary,
  shellFamily,
  shellModeBrief,
  shellModeNote,
  shellNameValue,
  shellRepairGuide,
  shellRepairNote,
  shellSummary,
  warningHeadline,
  warningSummary,
  warningCounts,
  toolBriefs,
  toolSourceNote,
  currentUpdateReport,
  filterUpdateReport,
  ignoredEntryForCandidate,
  ignoredEntryForUpdate,
  ignoredMatchesForReport,
  ignoredUpdateLabel,
  updatePathNote,
  updateErrorVisible,
  looksLikeNetworkError,
  applyUpgradeEvent,
  buildUpgradeSelections,
  defaultUpgradeKeys,
  lineCandidateKey,
  scopeUpdateReport,
  toggleUpgradeKey,
  updateKey,
  updateLineNote,
  updateLineSummary,
  updateSummaryText,
  updateTodoNote,
  upgradeConfigNotes,
  upgradePlanItemNote,
  upgradePlanNote,
  upgradeResultNote,
  upgradeStarted
} from "./viewModel.ts";
import { VIEW_META, type UpdateState } from "./appTypes.ts";
import { isThemeMode, nextThemeMode, resolveTheme } from "./theme.ts";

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

test("updatePathNote 只给更新路径，一句话一个结论", () => {
  assert.equal(updatePathNote("winget", true), "由 WinGet 更新");
  assert.equal(updatePathNote("scoop", true), "由 Scoop 更新");
  assert.equal(updatePathNote("homebrew", true), "由 Homebrew 更新");
  assert.equal(updatePathNote("standalone", true), "由 self-update 更新");
  assert.match(updatePathNote("standalone", false), /手动更新/);
  assert.match(updatePathNote("unknown", false), /手动更新/);
});

test("parentPath 取可打开的目录，没有分隔符时返回空串", () => {
  assert.equal(
    parentPath("C:\\Users\\me\\AppData\\Local\\mise\\bin\\mise.EXE"),
    "C:\\Users\\me\\AppData\\Local\\mise\\bin"
  );
  assert.equal(parentPath("/usr/local/bin/mise"), "/usr/local/bin");
  assert.equal(parentPath("mise"), "");
});

test("EVIDENCE_KIND_LABEL names every evidence source", () => {
  assert.deepEqual(Object.keys(EVIDENCE_KIND_LABEL).sort(), ["doctor", "path", "selfUpdate"]);
  assert.equal(EVIDENCE_KIND_LABEL.path, "路径");
});

test("evidenceSummary counts each evidence source instead of merging them", () => {
  const report: InstallMethodReport = {
    kind: "standalone",
    evidence: [
      { kind: "path", detail: "可执行文件位于 mise 官方安装器的默认目录：C:////mise.exe" },
      { kind: "doctor", detail: "doctor 没有安装方式字段" },
      { kind: "selfUpdate", detail: "self_update_available = true：mise 允许自更新" }
    ]
  };
  const summary = evidenceSummary(report);
  assert.match(summary, /共 3 条证据/);
  assert.match(summary, /路径 1/);
  assert.match(summary, /doctor 字段 1/);
  assert.match(summary, /自更新 1/);
  assert.match(summary, /独立安装/);
});

test("evidenceSummary admits an unknown method and never guesses a command", () => {
  const report: InstallMethodReport = {
    kind: "unknown",
    evidence: [
      { kind: "path", detail: "可执行文件不在已知的包管理器或官方安装目录：C:////tools////mise.exe" },
      { kind: "doctor", detail: "doctor 没有安装方式字段" },
      { kind: "selfUpdate", detail: "self_update_available = false：不能据此断定由包管理器安装" }
    ]
  };
  const summary = evidenceSummary(report);
  assert.match(summary, /不判定安装方式/);
  assert.match(summary, /不猜更新命令/);
  assert.doesNotMatch(summary, /self-update/);
});

test("evidenceSummary handles an empty evidence chain without inventing a reason", () => {
  assert.equal(evidenceSummary({ kind: "unknown", evidence: [] }), "没有拿到任何证据，因此不判定安装方式。");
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

test("warningSummary 把已知告警翻成结论 + 后果", () => {
  const update = warningSummary("new mise version 2026.12.5 available, currently on 2026.12.4");
  assert.equal(update.kind, "mise-update");
  assert.equal(update.title, "mise 有新版本 2026.12.5");
  assert.ok(update.note.includes("2026.12.4"));

  const path = warningSummary(
    "mise tool paths are not first in PATH. These paths take precedence:\nC:\\a\\bin\nC:\\b\\bin\nC:\\c\\bin"
  );
  assert.equal(path.kind, "path-order");
  assert.equal(path.title, "PATH 顺序提示");
  // 数的是「排在 shims 之前的目录数」，不是总行数
  assert.ok(path.note.includes("3 个目录"));
  assert.ok(path.note.includes("不代表你的终端"));

  // 未知告警不猜含义：只截首行，指向诊断页
  const other = warningSummary("something unexpected\nmore detail");
  assert.equal(other.kind, "other");
  assert.equal(other.title, "something unexpected");
  assert.ok(other.note.includes("诊断页"));

  const long = warningSummary("y".repeat(80));
  assert.equal(long.title.length, 45);
  assert.ok(long.title.endsWith("…"));
});

test("warningSummary 去掉 mise 的日志级别前缀，但不改写正文", () => {
  const warning = warningSummary("mise WARN shims are not on PATH: C:\\a\\bin");
  assert.equal(warning.kind, "other");
  assert.match(warning.title, /^shims are not on PATH/);
  assert.doesNotMatch(warning.title, /WARN/);
});

test("environmentIssues 只收确定的问题，并把动作指向对应证据", () => {
  const issues = environmentIssues(
    [
      "new mise version 2026.12.5 available, currently on 2026.12.4",
      "mise tool paths are not first in PATH. These paths take precedence:\nC:\\a\\bin",
      "something unexpected"
    ],
    "neither"
  );

  assert.equal(issues.length, 3);
  // shell 影响面最大，排在最前；PATH 顺序是提示，不进列表；其后按 doctor 给出的顺序
  assert.deepEqual(issues.map((issue) => issue.target), ["shell", "update", "warnings"]);
  assert.equal(issues[0].title, "shell 未生效");
  assert.equal(issues[0].action, "查看修复");
  assert.match(issues[1].note, /更新方式/);
  assert.equal(issues[2].action, "查看告警");
});

test("PATH 顺序是提示而不是故障", () => {
  assert.equal(isAdvisoryWarning("path-order"), true);
  assert.equal(isAdvisoryWarning("mise-update"), false);
  assert.equal(isAdvisoryWarning("other"), false);

  // 只有顺序提示时，「需要处理」应为空——它描述当前进程，不是命令被遮蔽
  const issues = environmentIssues(
    ["mise tool paths are not first in PATH. These paths take precedence:\nC:\\a\\bin"],
    "activated"
  );
  assert.deepEqual(issues, []);
});

test("warningCounts 把告警与顺序提示分开计数", () => {
  assert.deepEqual(
    warningCounts([
      "new mise version 2026.12.5 available, currently on 2026.12.4",
      "mise tool paths are not first in PATH. These paths take precedence:\nC:\\a\\bin",
      "something unexpected"
    ]),
    { issues: 2, advisories: 1 }
  );
  assert.deepEqual(warningCounts([]), { issues: 0, advisories: 0 });
});

test("environmentIssues 不把 shimsOnly 或读取中当成故障", () => {
  assert.deepEqual(environmentIssues([], "shimsOnly"), []);
  assert.deepEqual(environmentIssues([], "activated"), []);
  assert.deepEqual(environmentIssues([], null), []);
});

test("toolBriefs 取激活版本，没有激活时退回已安装版本", () => {
  const briefs = toolBriefs(tools);

  // node：24.21.0 已安装且激活
  assert.deepEqual(briefs[0], { tool: "node", version: "24.21.0", versionCount: 1, active: true });

  // bun：两个版本都不激活，退回第一个已安装的 1.4.5（不是未安装的 1.3.0）
  assert.deepEqual(briefs[1], { tool: "bun", version: "1.4.5", versionCount: 2, active: false });

  // 截断只影响条数，不影响内容
  assert.equal(toolBriefs(tools, 1).length, 1);
});

test("installedGroups 按工具分组，激活版本排最前，其余按版本号倒序", () => {
  const groups = installedGroups(tools);

  assert.deepEqual(groups.map((group) => group.tool), ["bun", "node"]);
  assert.deepEqual(
    groups[0].versions.map((version) => version.version),
    ["1.4.5", "1.3.0"]
  );
  assert.equal(groups[0].activeCount, 0);
  assert.equal(groups[1].activeCount, 1);

  // 同名工具的不同版本必须在同一组里，不能拆成两条
  assert.equal(groups[0].versions.length, 2);
});

test("installedGroups 的查询命中工具名时保留该工具全部版本", () => {
  assert.equal(installedGroups(tools, "").length, 2);
  assert.deepEqual(
    installedGroups(tools, "BUN").map((group) => group.versions.length),
    [2]
  );
  assert.deepEqual(
    installedGroups(tools, "24.21").map((group) => group.tool),
    ["node"]
  );
  assert.deepEqual(
    installedGroups(tools, "config.toml").map((group) => group.tool),
    ["node"]
  );
  assert.equal(installedGroups(tools, "python").length, 0);
  assert.equal(installedGroups(tools, "  ").length, 2);
});

test("已安装页按工具用途分类，未收录的工具归入「其他」", () => {
  // 夹具里 node / bun 都是「语言」；再补一个数据库工具与一个来源型工具
  const mixed: ToolInstall[] = [
    ...tools,
    { name: "postgres", versions: [{ ...tools[0].versions[0], version: "17.2" }] },
    { name: "github:owner/repo", versions: [{ ...tools[0].versions[0], version: "1.0.0" }] }
  ];
  const counts = installedFilterCounts(mixed);

  assert.equal(counts.all, 4);
  assert.equal(counts.runtime, 2);
  assert.equal(counts.database, 1);
  assert.equal(counts.other, 1);
  assert.equal(counts.infra, 0);

  assert.deepEqual(
    installedGroups(mixed, "", "database").map((group) => group.tool),
    ["postgres"]
  );
  assert.deepEqual(
    installedGroups(mixed, "", "other").map((group) => group.tool),
    ["github:owner/repo"]
  );

  // 命中分类后保留该工具的全部版本，不能只剩一行
  assert.equal(installedGroups(mixed, "", "runtime")[0].versions.length, 2);

  // 0 项的分类不占按钮位置；「全部」常驻
  assert.deepEqual(
    installedFilterOptions(counts).map((option) => `${option.label}${option.count}`),
    ["全部4", "语言2", "数据1", "其他1"]
  );
});

test("已安装页的分类与搜索叠加", () => {
  assert.deepEqual(installedGroups(tools, "", "runtime").map((group) => group.tool), ["bun", "node"]);
  assert.deepEqual(installedGroups(tools, "node", "runtime").map((group) => group.tool), ["node"]);
  assert.deepEqual(installedGroups(tools, "node", "database"), []);
  assert.deepEqual(installedGroups(tools, "bun", "runtime").map((group) => group.tool), ["bun"]);
});

test("compareInstalledVersions 让默认版本排最前，其余按版本号从新到旧", () => {
  const bun = tools.find((tool) => tool.name === "bun")!.versions;
  const sorted = [...bun].sort(compareInstalledVersions);
  // 夹具里两行都不是默认：按版本号倒序
  assert.deepEqual(sorted.map((entry) => entry.version), ["1.4.5", "1.3.0"]);

  // 默认版本即使版本号更旧，也排最前
  const older = { ...bun[1], active: true, installed: true };
  const mixed = [...bun, older].sort(compareInstalledVersions);
  assert.equal(mixed[0].version, "1.3.0");
});

test("installedStatus 把「默认 / 已安装 / 未安装」分成三档", () => {
  const node = tools.find((tool) => tool.name === "node")!.versions[0];
  const [bunInstalled, bunMissing] = tools.find((tool) => tool.name === "bun")!.versions;

  assert.equal(installedStatus(node), "default");
  assert.equal(installedStatus(bunInstalled), "installed");
  assert.equal(installedStatus(bunMissing), "missing");
});

test("installedVersionNotes 只补「版本号看不出来」的信息", () => {
  const node = tools.find((tool) => tool.name === "node")!.versions[0];
  const [bunInstalled, bunMissing] = tools.find((tool) => tool.name === "bun")!.versions;

  // 请求的是范围（24），版本号是 24.21.0：要说出来
  assert.deepEqual(installedVersionNotes(node), [{ text: "配置请求 24", tone: "muted" }]);
  // 已下载但没有任何配置引用：这是「为什么会有这个版本」的答案
  assert.deepEqual(installedVersionNotes(bunInstalled), [{ text: "无配置引用", tone: "muted" }]);
  // 未安装：先报状态，再给请求值
  assert.deepEqual(installedVersionNotes(bunMissing), [
    { text: "未安装", tone: "warning" },
    { text: "配置请求 1.3", tone: "muted" }
  ]);

  // 请求值与版本号相同就不重复显示
  assert.deepEqual(
    installedVersionNotes({
      ...node,
      requestedVersion: "24.21.0",
      source: { type: "mise.toml", path: "C:////mise////config////config.toml" }
    }),
    []
  );
  assert.deepEqual(installedVersionNotes({ ...node, requestedVersion: null }), []);
});

test("installedGroupNote 只在多版本时出现，并点明默认数量", () => {
  // 分组按工具名排序：bun 在前
  const [bun, node] = installedGroups(tools);
  // 单版本卡片只有一行，不必再写「1 个版本」
  assert.equal(installedGroupNote(node), null);
  assert.equal(installedGroupNote(bun), "2 个版本 · 未设默认");
  assert.equal(installedGroupNote({ ...bun, activeCount: 1 }), "2 个版本");
});

function item(tool: string, version: string | null, extra: Partial<BasketItem> = {}): BasketItem {
  return { tool, version, edition: null, scope: "global", sources: ["tools"], ...extra };
}

test("SCOPE_LABEL 只说结果，basketScopeNote 只讲一次配置影响", () => {
  assert.deepEqual(SCOPES, ["global", "installOnly"]);
  assert.deepEqual(SCOPE_LABEL, { global: "设为默认", installOnly: "仅安装" });

  const withDir = basketScopeNote("C:/Users/dev/AppData/Local/mise/config");
  assert.match(withDir, /写入全局配置/);
  assert.match(withDir, /mise\/config/);
  // 配置目录未知时不给假路径，也不写「未报告」这类内部措辞
  const noDir = basketScopeNote(null);
  assert.doesNotMatch(noDir, /（/);
  assert.match(noDir, /关掉就只下载/);
});

test("basketKey and itemSpec distinguish version and edition", () => {
  assert.equal(basketKey(item("node", "24.21.0")), "node@24.21.0");
  assert.equal(basketKey(item("node", null)), "node@latest");
  assert.equal(basketKey(item("java", "25", { edition: "temurin" })), "java@25#temurin");
  assert.equal(basketKey(item("  node  ", " 24 ")), "node@24");

  assert.equal(itemSpec(item("node", "24.21.0")), "node@24.21.0");
  assert.equal(itemSpec(item("node", null)), "node@latest");
  assert.equal(itemSpec(item("java", "25", { edition: "temurin" })), "java@25（temurin）");
  // 版本号已经带发行版前缀时不重复
  assert.equal(itemSpec(item("java", "temurin-25.0.4", { edition: "temurin" })), "java@temurin-25.0.4");
});

test("basketAfterBatch 只移除成功项，失败项留下重试", () => {
  const basket: Basket = {
    schemaVersion: 1,
    items: [
      item("bun", "1.4.6"),
      item("node", "24.21.0"),
      item("java", "25", { edition: "temurin" })
    ]
  };
  const next = basketAfterBatch(basket, [
    basketKey(basket.items[0]),
    basketKey(basket.items[2])
  ]);
  assert.deepEqual(next.items.map((entry) => entry.tool), ["node"]);
  // 没有成功项时返回同一对象：调用方据此跳过落盘。
  assert.equal(basketAfterBatch(basket, []), basket);
  // 键不匹配（版本不同）时不能误删。
  assert.equal(basketAfterBatch(basket, ["bun@9.9.9"]), basket);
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

test("replaceItem swaps the spec atomically and keeps scope and sources", () => {
  let basket = addItem(EMPTY_BASKET, item("python", null, { sources: ["tools"] }));
  basket = setItemScope(basket, "python@latest", "installOnly");

  const replaced = replaceItem(basket, "python@latest", {
    tool: "python",
    version: "3.13.1",
    edition: "cpython",
    scope: "global",
    sources: ["tools"]
  });

  assert.equal(replaced.items.length, 1, "改版本不能变成两项");
  const next = findItem(replaced, { tool: "python", version: "3.13.1", edition: "cpython" });
  assert.equal(next?.scope, "installOnly", "改版本不应顺手改范围");
  assert.deepEqual(next?.sources, ["tools"]);
});

test("replaceItem falls back to adding when the old key is gone", () => {
  const replaced = replaceItem(EMPTY_BASKET, "node@20", item("node", "22"));
  assert.equal(replaced.items.length, 1);
  assert.equal(replaced.items[0].version, "22");
});

test("basketSummary 只说项数与默认项数，不复述安装动作", () => {
  assert.equal(basketSummary(EMPTY_BASKET), "还没有选择工具");

  let basket = addItem(EMPTY_BASKET, item("node", "24"));
  assert.equal(basketSummary(basket), "1 项 · 全部设为默认");

  basket = addItem(basket, item("bun", "1.4.5", { scope: "installOnly" }));
  assert.equal(basketSummary(basket), "2 项 · 1 项设为默认");

  basket = setItemScope(basket, basketKey(item("node", "24")), "installOnly");
  assert.equal(basketSummary(basket), "2 项 · 全部仅安装");
});

test("basketScopeConflicts 只挑同工具多版本都设为默认的情况，并指出最后生效项", () => {
  // 同工具两个版本都设为默认：冲突，最后一项赢
  let basket = addItem(EMPTY_BASKET, item("node", "24"));
  basket = addItem(basket, item("node", "22"));
  const conflicts = basketScopeConflicts(basket);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].tool, "node");
  assert.equal(conflicts[0].keys.length, 2);
  // 清单按工具 + 版本升序排列，最后一项即最后执行、最终生效
  assert.equal(conflicts[0].winnerKey, "node@24");
  assert.equal(conflicts[0].winnerSpec, "node@24");

  const lines = scopeConflictNotes(conflicts);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /node 有 2 个版本都设为默认/);
  assert.match(lines[0], /只有最后一项生效/);

  // 其中一个改成仅安装就不再冲突
  const resolved = setItemScope(basket, "node@24", "installOnly");
  assert.deepEqual(basketScopeConflicts(resolved), []);

  // 不同工具各一个默认，不算冲突
  let spread = addItem(EMPTY_BASKET, item("node", "24"));
  spread = addItem(spread, item("bun", "1.4.5"));
  assert.deepEqual(basketScopeConflicts(spread), []);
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

test("versionChannel 只对规则明确的工具给 LTS，其余只分稳定与预发布", () => {
  // Node：偶数主版本是 LTS
  assert.equal(versionChannel("node", "24.21.0"), "lts");
  assert.equal(versionChannel("node", "25.1.0"), "stable");
  assert.equal(versionChannel("node", "27.0.0-alpha.0.0.0"), "prerelease");
  assert.equal(versionChannel("node", "18.20.4"), "lts");

  // Java：8 / 11 / 17 / 21 / 25；带发行版前缀与旧式 1.8 都要认
  assert.equal(versionChannel("java", "temurin-21.0.5+11"), "lts");
  assert.equal(versionChannel("java", "temurin-22.0.1+9"), "stable");
  assert.equal(versionChannel("java", "1.8.0_292"), "lts");
  assert.equal(versionChannel("java", "17.0.13+11"), "lts");
  assert.equal(versionChannel("java", "19.0.2+7"), "stable");

  // .NET：偶数主版本是 LTS
  assert.equal(versionChannel("dotnet", "8.0.404"), "lts");
  assert.equal(versionChannel("dotnet", "9.0.100"), "stable");

  // 没有 LTS 约定的工具不硬造：只区分稳定与预发布
  assert.equal(ltsRule("python"), null);
  assert.equal(versionChannel("python", "3.12.0"), "stable");
  assert.equal(versionChannel("python", "3.14.0a1"), "prerelease");
  assert.equal(versionChannel("go", "1.24rc1"), "prerelease");
  assert.equal(versionChannel("go", "1.23.4"), "stable");
  assert.equal(versionChannel("rust", "1.83.0"), "stable");
});

test("majorVersion 处理旧式 Java 与发行版前缀", () => {
  assert.equal(majorVersion("1.8.0_292"), 8);
  assert.equal(majorVersion("temurin-21.0.5+11"), 21);
  assert.equal(majorVersion("24.21.0"), 24);
  assert.equal(majorVersion("nightly"), null);
});

test("isPrereleaseVersion 认得出常见预发布写法", () => {
  for (const version of ["1.0.0-alpha.1", "2.0.0-beta2", "3.0.0-rc1", "nightly-2024-01-01", "3.14.0a1", "1.24rc1"]) {
    assert.equal(isPrereleaseVersion(version), true, version);
  }
  for (const version of ["1.0.0", "24.21.0", "temurin-21.0.5+11", "3.12.0"]) {
    assert.equal(isPrereleaseVersion(version), false, version);
  }
});

test("versionChannelCounts 与 filterRemoteVersions 让筛选和计数一致", () => {
  const versions: RemoteVersion[] = [
    { version: "24.21.0", edition: null, createdAt: null },
    { version: "25.1.0", edition: null, createdAt: null },
    { version: "27.0.0-alpha.1", edition: null, createdAt: null }
  ];

  assert.deepEqual(versionChannelCounts(versions, "node"), { all: 3, stable: 2, lts: 1 });

  // LTS 按主版本折叠：同一条线的多个补丁只留最新，计数也是线数
  const line: RemoteVersion[] = [
    { version: "24.21.0", edition: null, createdAt: null },
    { version: "24.9.0", edition: null, createdAt: null },
    { version: "22.20.0", edition: null, createdAt: null },
    { version: "25.1.0", edition: null, createdAt: null }
  ];
  assert.deepEqual(versionChannelCounts(line, "node"), { all: 4, stable: 4, lts: 2 });
  assert.deepEqual(
    filterRemoteVersions(line, "node", "lts").map((entry) => entry.version),
    ["24.21.0", "22.20.0"]
  );
  assert.deepEqual(
    filterRemoteVersions(versions, "node", "lts").map((entry) => entry.version),
    ["24.21.0"]
  );
  // 稳定版包含 LTS，只排除预发布
  assert.deepEqual(
    filterRemoteVersions(versions, "node", "stable").map((entry) => entry.version),
    ["24.21.0", "25.1.0"]
  );
  assert.equal(filterRemoteVersions(versions, "node", "all").length, 3);

  // 没有 LTS 规则时 lts 为空，stable 仍然排除预发布
  assert.deepEqual(filterRemoteVersions(versions, "python", "lts"), []);
  assert.equal(filterRemoteVersions(versions, "python", "stable").length, 2);
});

test("editionOptions ranks editions by version count and keeps the default last", () => {
  const groups = editionGroups([
    { version: "3.12.0", edition: "cpython", createdAt: null },
    { version: "3.11.0", edition: "cpython", createdAt: null },
    { version: "3.10.0", edition: "cpython", createdAt: null },
    { version: "24.1.0", edition: "graalpy", createdAt: null },
    { version: "3.14.0", edition: null, createdAt: null }
  ]);

  assert.deepEqual(
    editionOptions(groups).map((group) => group.edition),
    ["cpython", "graalpy", null]
  );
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
  assert.match(note, /本机未安装 bun/);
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
  assert.match(differs, /并存两个发行版/);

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

  assert.match(summary, /复用 1/);
  assert.match(summary, /新装 1/);
  assert.match(summary, /升级 1/);
  assert.match(summary, /需确认 1/);
  // 只报「下载几项」这一个后果；写配置次数由每项的开关表达
  assert.match(summary, /下载 2 项/);
  assert.doesNotMatch(summary, /写入全局配置/);
});

test("preflightSummary says the basket is empty instead of reporting zeros", () => {
  assert.match(preflightSummary(EMPTY_PREFLIGHT), /清单为空/);
  assert.equal(EMPTY_PREFLIGHT.summary.total, 0);
});

test("preflightRiskNote surfaces the verify count and the reasons", () => {
  assert.equal(preflightRiskNote(EMPTY_PREFLIGHT), null, "没有需确认项时不应出现风险条");

  const risky = report([
    preflightItem({ tool: "python", version: null, kind: "verify", reason: "versionUnspecified" }),
    preflightItem({ tool: "node", version: "24.21.0" })
  ]);
  const note = preflightRiskNote(risky);
  assert.match(note ?? "", /需确认 1 项/);
  assert.match(note ?? "", /版本未指定/);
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

// ---------------------------------------------------------------------------
// 批量安装（M2-05）
//
// 编排在 Rust；这里锁定两件事：事件如何折成界面状态、汇总怎么说人话。
// ---------------------------------------------------------------------------

function batchPlanOf(plans: InstallPlan[]): BatchPlan {
  const count = (kind: InstallPlan["preflight"]["kind"]) =>
    plans.filter((plan) => plan.preflight.kind === kind).length;
  const summary = {
    total: plans.length,
    reuse: count("reuse"),
    new: count("new"),
    upgrade: count("upgrade"),
    verify: count("verify"),
    configWrites: plans.filter((plan) => plan.writesConfig).length
  };
  return {
    plans,
    summary,
    requiresConfirmation: plans.filter((plan) => plan.requiresConfirmation).length,
    downloads: summary.new + summary.upgrade,
    configWrites: summary.configWrites
  };
}

test("batchPlanNote states counts, downloads and config writes", () => {
  const plan = batchPlanOf([
    installPlan(),
    installPlan({ tool: "gradle", spec: "gradle@8.10.2", display: "mise use --global gradle@8.10.2", preflight: preflightItem({ tool: "gradle", kind: "new", reason: "toolNotInstalled" }) })
  ]);
  const note = batchPlanNote(plan);

  assert.ok(note.startsWith("2 项"), note);
  assert.ok(note.includes("升级 1"), note);
  assert.ok(note.includes("新装 1"), note);
  assert.ok(note.includes("下载 2 项"), note);
  assert.ok(note.includes("写入配置 2 项"), note);
});

test("batchConfirmNote never hides the verify requirement inside 'start'", () => {
  const clean = batchPlanOf([installPlan()]);
  assert.ok(batchConfirmNote(clean).includes("执行中可随时取消"), batchConfirmNote(clean));

  const risky = batchPlanOf([
    installPlan({ preflight: preflightItem({ kind: "verify", reason: "versionRegression" }), requiresConfirmation: true })
  ]);
  assert.ok(batchConfirmNote(risky).includes("需确认"), batchConfirmNote(risky));
  assert.ok(batchConfirmNote(risky).includes("1 项"), batchConfirmNote(risky));
});

test("batchResultNote separates success, failure, cancellation and skipped", () => {
  assert.equal(
    batchResultNote({ cancelled: false, succeeded: 3, failed: 0, cancelledItems: 0, skipped: 0, failedPlans: [], succeededKeys: [] }),
    "全部完成：成功 3。"
  );
  assert.equal(
    batchResultNote({ cancelled: false, succeeded: 2, failed: 1, cancelledItems: 0, skipped: 0, failedPlans: [], succeededKeys: [] }),
    "部分完成：成功 2 · 失败 1。"
  );
  assert.equal(
    batchResultNote({ cancelled: true, succeeded: 1, failed: 0, cancelledItems: 1, skipped: 2, failedPlans: [], succeededKeys: [] }),
    "已取消：成功 1 · 取消 1 · 未执行 2。"
  );
});

test("applyBatchEvent drives the running state forward", () => {
  const plan = batchPlanOf([installPlan(), installPlan({ tool: "gradle", spec: "gradle@8.10.2" })]);
  let state = batchStarted(plan);
  assert.equal(state.status, "running");

  state = applyBatchEvent(state, {
    kind: "started",
    index: 0,
    total: 2,
    spec: "bun@1.4.6",
    command: "mise use --global bun@1.4.6"
  });
  assert.equal(state.status, "running");
  if (state.status !== "running") throw new Error("expected running");
  assert.equal(state.spec, "bun@1.4.6");
  assert.equal(state.logs.length, 1);

  state = applyBatchEvent(state, {
    kind: "line",
    index: 0,
    stream: "stdout",
    line: "downloading",
    transient: false
  });
  if (state.status !== "running") throw new Error("expected running");
  assert.equal(state.logs[1].line, "downloading");

  state = applyBatchEvent(state, {
    kind: "finished",
    index: 0,
    spec: "bun@1.4.6",
    status: "failed",
    exitCode: 1,
    durationMs: 900
  });
  if (state.status !== "running") throw new Error("expected running");
  assert.equal(state.failedPlans.length, 1);
  assert.ok(state.logs[state.logs.length - 1].line.includes("失败"));

  const done = applyBatchEvent(state, {
    kind: "done",
    cancelled: false,
    succeeded: 0,
    failed: 1,
    cancelledItems: 0,
    skipped: 1
  });
  assert.equal(done.status, "done");
  if (done.status !== "done") throw new Error("expected done");
  assert.equal(done.result.failedPlans.length, 1, "失败计划要带到结果里，重试才有依据");
  assert.equal(done.result.skipped, 1);
});

test("批次结束时带上成功项的清单键，供清单清理使用", () => {
  let state = batchStarted(batchPlanOf([installPlan()]));
  state = applyBatchEvent(state, {
    kind: "finished",
    index: 0,
    spec: "bun@1.4.6",
    status: "succeeded",
    exitCode: 0,
    durationMs: 1
  });
  state = applyBatchEvent(state, {
    kind: "done",
    cancelled: false,
    succeeded: 1,
    failed: 0,
    cancelledItems: 0,
    skipped: 0
  });
  if (state.status !== "done") throw new Error("expected done");
  assert.deepEqual(state.result.succeededKeys, ["bun@1.4.6"]);
});

test("applyBatchEvent ignores lines when nothing is running", () => {
  const idle = applyBatchEvent(EMPTY_BATCH, {
    kind: "line",
    index: 0,
    stream: "stdout",
    line: "stray",
    transient: false
  });
  assert.deepEqual(idle, EMPTY_BATCH);
});

test("applyBatchEvent surfaces a batch-level failure as an error state", () => {
  const state = applyBatchEvent(batchStarted(batchPlanOf([installPlan()])), {
    kind: "failed",
    message: "mise not found"
  });
  assert.equal(state.status, "error");
  if (state.status !== "error") throw new Error("expected error");
  assert.ok(state.message.includes("mise not found"));
});

test("applyBatchEvent caps the log so a chatty installer cannot freeze the UI", () => {
  let state = batchStarted(batchPlanOf([installPlan()]));
  for (let index = 0; index < MAX_BATCH_LOG_LINES + 40; index += 1) {
    state = applyBatchEvent(state, {
      kind: "line",
      index: 0,
      stream: "stdout",
      line: `line ${index}`,
      transient: false
    });
  }
  if (state.status !== "running") throw new Error("expected running");
  assert.equal(state.logs.length, MAX_BATCH_LOG_LINES);
  assert.ok(state.logs[state.logs.length - 1].line.endsWith(String(MAX_BATCH_LOG_LINES + 39)));
});

test("下载进度按任务替换，不会每帧追加一行", () => {
  let state = batchStarted(batchPlanOf([installPlan()]));
  const frame = (text: string) =>
    applyBatchEvent(state, {
      kind: "line",
      index: 0,
      stream: "stderr",
      line: text,
      transient: true
    });

  state = frame("java@temurin-25.0.5+8.0.LTS downloading 15.0s\n1.6/141.3 MB · 116 kB/s");
  state = frame("java@temurin-25.0.5+8.0.LTS downloading 30.0s\n2.9/141.3 MB · 98 kB/s");
  if (state.status !== "running") throw new Error("expected running");
  const progress = state.logs.filter((entry) => entry.transient);
  assert.equal(progress.length, 1, "同一任务的进度只占一行");
  assert.equal(progress[0].key, "java@temurin-25.0.5+8.0.LTS");
  assert.match(progress[0].line, /30\.0s/);

  // 另一个任务并行下载时各占一行，互不覆盖。
  state = frame("mise 0/1 · 18.1s");
  if (state.status !== "running") throw new Error("expected running");
  assert.equal(state.logs.filter((entry) => entry.transient).length, 2);

  // 该项结束后移除自己的进度行，避免日志里留下「还在下载」的假象。
  state = applyBatchEvent(state, {
    kind: "finished",
    index: 0,
    spec: "java@temurin-25.0.5+8.0.LTS",
    status: "succeeded",
    exitCode: 0,
    durationMs: 1_000
  });
  if (state.status !== "running") throw new Error("expected running");
  assert.equal(state.logs.filter((entry) => entry.transient).length, 1);
  assert.ok(state.logs.some((entry) => entry.line.includes("java@temurin-25.0.5+8.0.LTS 完成")));
});

test("parseBatchProgress 解析字节进度，格式不认识时不猜", () => {
  const progress = parseBatchProgress("java downloading\n1.6/141.3 MB · 116 kB/s");
  assert.ok(progress);
  assert.equal(progress.total, Math.round(141.3 * 1024 ** 2));
  assert.ok(progress.received > 0 && progress.received < progress.total);
  assert.equal(progress.speed, "116 kB/s");

  // 只有任务名与耗时，没有字节：不生成进度条。
  assert.equal(parseBatchProgress("mise 0/1 · 18.1s"), null);
  assert.equal(parseBatchProgress("no numbers here"), null);
  // 分母为 0 或无法解析时同样返回 null，避免除零。
  assert.equal(parseBatchProgress("0/0 MB"), null);
});

test("batchLogKey 只取任务名，不把字节行当任务", () => {
  assert.equal(batchLogKey("java@temurin-25.0.5+8.0.LTS downloading 15.0s"), "java@temurin-25.0.5+8.0.LTS");
  assert.equal(batchLogKey("mise 0/1 · 18.1s"), "mise");
  assert.equal(batchLogKey("1.6/141.3 MB · 116 kB/s"), "");
});

// ---------------------------------------------------------------------------
// 首次启动（M2-06）
// ---------------------------------------------------------------------------

const registry: RegistryTool[] = [
  { short: "node", description: "Node.js", backends: ["core"], bins: ["node"], aliases: [] },
  { short: "bun", description: "Bun", backends: ["core"], bins: ["bun"], aliases: [] },
  { short: "python", description: "Python", backends: ["core"], bins: ["python"], aliases: ["py"] },
  { short: "nodejs", description: null, backends: ["core"], bins: ["node"], aliases: [] },
  { short: "temurin", description: "Eclipse Temurin JDK", backends: ["core"], bins: ["java"], aliases: ["jdk"] }
];

test("platformFamily maps the three supported desktops and refuses to guess", () => {
  assert.equal(platformFamily("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(platformFamily("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), "macos");
  assert.equal(platformFamily("Mozilla/5.0 (X11; Linux x86_64)"), "linux");
  assert.equal(platformFamily("SomeEmbeddedBrowser/1.0"), "unknown");
});

test("installGuidance never hands out a guessed command", () => {
  assert.equal(installGuidance("windows").command, "winget install --id jdx.mise -e");
  assert.equal(installGuidance("macos").command, "brew install mise");
  assert.equal(installGuidance("linux").command, "curl https://mise.run | sh");

  const unknown = installGuidance("unknown");
  assert.equal(unknown.command, "", "未知平台不给命令，只指向官方文档");
  assert.match(unknown.note, /mise\.jdx\.dev/);
});

test("installGuidance spells out the permission and terminal consequences", () => {
  assert.match(installGuidance("windows").note, /UAC/);
  assert.match(installGuidance("windows").note, /新开一个终端/);
});

const registryTool = (short: string): RegistryTool => ({
  short,
  description: null,
  backends: ["core"],
  bins: [short],
  aliases: []
});

test("TOOL_CATALOG 没有重复项，且覆盖全部分类", () => {
  assert.equal(TOOL_CATALOG.length, 80);
  assert.equal(new Set(TOOL_CATALOG.map((entry) => entry.tool)).size, 80);
  for (const category of TOOL_CATEGORY_ORDER) {
    assert.ok(
      TOOL_CATALOG.some((entry) => entry.category === category),
      `分类 ${category} 没有工具`
    );
    assert.ok(TOOL_CATEGORY_LABEL[category]);
  }
});

test("catalogGroups 按目录顺序分组，并跳过 registry 里不存在的工具", () => {
  // 只有 5 个真实存在的工具；bun 故意不给，验证「目录有、registry 没有」时不补造
  const fixture = ["jq", "node", "postgres", "pnpm", "terraform"].map(registryTool);
  const groups = catalogGroups(fixture);

  assert.deepEqual(
    groups.map((group) => group.category),
    ["runtime", "package", "cli", "database", "infra"]
  );
  // 组内按目录顺序：node 排第一，而不是按字母
  assert.deepEqual(groups[0].tools.map((tool) => tool.short), ["node"]);
  assert.deepEqual(groups[1].tools.map((tool) => tool.short), ["pnpm"]);
  assert.deepEqual(groups[2].tools.map((tool) => tool.short), ["jq"]);
  assert.deepEqual(groups[3].tools.map((tool) => tool.short), ["postgres"]);
  assert.deepEqual(groups[4].tools.map((tool) => tool.short), ["terraform"]);

  // registry 为空时返回空数组，不抛错
  assert.deepEqual(catalogGroups([]), []);
});

test("filterCatalog 的 all 按分类顺序展开", () => {
  const fixture = ["jq", "node", "bun", "pnpm", "postgres", "terraform"].map(registryTool);
  const groups = catalogGroups(fixture);

  // 「全部」按分类顺序展开：语言 → 工具链 → 实用工具 → 数据 → 基础设施
  assert.deepEqual(
    filterCatalog(groups, "all").map((tool) => tool.short),
    ["node", "bun", "pnpm", "jq", "postgres", "terraform"]
  );
  assert.deepEqual(
    filterCatalog(groups, "runtime").map((tool) => tool.short),
    ["node", "bun"]
  );
  assert.deepEqual(filterCatalog(groups, "database").map((tool) => tool.short), ["postgres"]);
  assert.deepEqual(filterCatalog([], "runtime"), []);
});

test("catalogNote 与 browseNote 说清精选和全量的关系", () => {
  assert.match(catalogNote(80, 1084), /精选 80 个/);
  assert.match(catalogNote(80, 1084), /1084/);
  assert.match(catalogNote(80, 1084), /搜索/);
  // 首启只显示前 24 条：要说清精选总数与已显示数
  assert.match(catalogNote(80, 1084, 24), /先显示 24 个/);
  assert.doesNotMatch(catalogNote(80, 1084, 80), /先显示/);

  assert.match(browseNote(40, 1084), /1084/);
  assert.match(browseNote(40, 1084), /已显示 40 个/);
  // 全部显示完就不再提示「已显示」
  assert.doesNotMatch(browseNote(1084, 1084), /已显示/);
});

test("registryMatches ranks exact and prefix hits above incidental matches", () => {
  const prefix = registryMatches(registry, "node");
  assert.equal(prefix[0].short, "node", "完全命中排第一");
  assert.equal(prefix[1].short, "nodejs", "前缀命中排第二");
  assert.ok(!prefix.some((tool) => tool.short === "bun"));
});

test("registryMatches searches aliases and bins so users can type what they know", () => {
  assert.ok(registryMatches(registry, "jdk").some((tool) => tool.short === "temurin"));
  assert.ok(registryMatches(registry, "java").some((tool) => tool.short === "temurin"));
  assert.ok(registryMatches(registry, "py").some((tool) => tool.short === "python"));
});

test("registryMatches treats an empty query as a plain alphabetical slice", () => {
  const all = registryMatches(registry, "", 3);
  assert.deepEqual(all.map((tool) => tool.short), ["bun", "node", "nodejs"]);
});

test("registryMatchReason explains alias and bin hits instead of leaving them unexplained", () => {
  const temurin = registry.find((tool) => tool.short === "temurin")!;

  assert.equal(registryMatchReason(temurin, ""), null, "空查询不解释");
  assert.deepEqual(registryMatchReason(temurin, "temu"), { kind: "name", value: "temurin" });
  assert.deepEqual(registryMatchReason(temurin, "jdk"), { kind: "alias", value: "jdk" });
  assert.deepEqual(registryMatchReason(temurin, "java"), { kind: "bin", value: "java" });
  assert.equal(registryMatchReason(temurin, "zzz"), null);

  assert.equal(registryMatchNote({ kind: "name", value: "temurin" }), null);
  assert.match(registryMatchNote({ kind: "alias", value: "jdk" }) ?? "", /别名 jdk/);
  assert.match(registryMatchNote({ kind: "bin", value: "java" }) ?? "", /可执行文件 java/);
});

test("registrySummary states how many matches are hidden", () => {
  assert.match(registrySummary(1200, 24, ""), /共 1200 个/);
  assert.match(registrySummary(1200, 24, ""), /先显示 24 个/);
  assert.match(registrySummary(0, 0, "zzz"), /没有匹配「zzz」/);
  assert.match(registrySummary(3, 3, "node"), /匹配「node」的 3 个工具/);
});

test("onboardingBasketNote separates picking from installing", () => {
  assert.match(onboardingBasketNote(0), /清单还是空的/);
  const note = onboardingBasketNote(3);
  assert.match(note, /已有 3 项/);
  assert.match(note, /确认/, "加入清单不等于安装，完成页必须说清");
});


// ---- 推荐组合（M3-01） ----

const presetSamples: import("./api.ts").Preset[] = [
  { id: "web-frontend", name: "前端 Web", category: "web", summary: "", items: [{ tool: "node", version: "24.21.0", edition: null }, { tool: "pnpm", version: "12.27.0", edition: null }] },
  { id: "java-backend", name: "Java 后端", category: "java", summary: "", items: [{ tool: "java", version: "21.0.1", edition: "temurin" }, { tool: "gradle", version: null, edition: null }] },
  { id: "gis", name: "GIS", category: "other", summary: "", items: [{ tool: "gdal", version: null, edition: null }] }
];

test("组合分类条不含 other，但「全部」里仍能看到它", () => {
  assert.deepEqual(PRESET_CATEGORY_ORDER, ["all", "web", "java", "python", "rust"]);
  assert.equal(PRESET_CATEGORY_LABEL.other, "其他");

  assert.equal(filterPresets(presetSamples, "all").length, 3);
  assert.equal(filterPresets(presetSamples, "web").length, 1);
  assert.equal(filterPresets(presetSamples, "rust").length, 0);
  assert.ok(
    filterPresets(presetSamples, "all").some((preset) => preset.category === "other"),
    "未列入筛选条的分类不能在「全部」里消失"
  );
});

test("组合卡片只报可选项数量，不暗示必须装完", () => {
  const note = presetCardNote(presetSamples[1]);
  assert.equal(note, "Java · 2 个可选");
  assert.doesNotMatch(note, /未完成|必须|待装/);
});

test("组合项的显示写法与清单项一致（标签而非执行 spec）", () => {
  assert.equal(presetItemNote({ tool: "java", version: "21.0.1", edition: "temurin" }), "java@21.0.1（temurin）");
  assert.equal(presetItemNote({ tool: "node", version: "24.21.0", edition: null }), "node@24.21.0");
  assert.equal(presetItemNote({ tool: "gradle", version: null, edition: null }), "gradle@latest");
});

test("每个校验问题码都有中文原因，并带上上下文", () => {
  const cases: [import("./api.ts").PresetIssueKind, RegExp][] = [
    ["duplicateId", /组合 id 重复/],
    ["emptyPreset", /没有可选项/],
    ["emptyTool", /工具名为空/],
    ["versionHasSpace", /含空白/],
    ["editionWithoutVersion", /没有版本/],
    ["duplicateItem", /重复/],
    ["unknownTool", /registry/]
  ];

  for (const [kind, expected] of cases) {
    const note = presetIssueNote({ presetId: "p", itemIndex: 0, kind, detail: "细节" });
    assert.match(note, expected);
    assert.match(note, /细节/);
  }
});

test("没有问题时不占位置，有问题才报数量", () => {
  assert.equal(presetIssuesHeadline([]), "");
  assert.match(presetIssuesHeadline([{ presetId: "p", itemIndex: null, kind: "emptyPreset", detail: "x" }]), /有 1 处问题/);
});

test("加入清单的提示区分「加入」「已有」「无项」三种结果", () => {
  const preset = presetSamples[0];
  assert.match(presetAddedNote(preset, 2, 0), /加入 2 项/);
  assert.match(presetAddedNote(preset, 2, 1), /已有 1 项跳过/);
  assert.match(presetAddedNote(preset, 0, 2), /都已在清单里/);
  assert.match(presetAddedNote(preset, 0, 0), /没有可加入的项/);
  assert.match(presetAddedNote(preset, 2, 0), /不会自动安装/, "组合不等于安装");
});

test("校验边界必须说成「结构校验」，不能说成已验证可用", () => {
  assert.match(PRESETS_UNVERIFIED_NOTE, /结构校验/);
  assert.match(PRESETS_UNVERIFIED_NOTE, /预检/);
  assert.doesNotMatch(PRESETS_UNVERIFIED_NOTE, /已确认|均可用|保证/);
});

// ---- 首启快速带入组合（M3-05） ----

test("首启最多列三个组合，且保持数据顺序不重排", () => {
  const five = [...presetSamples, presetSamples[0], presetSamples[1]];
  const shown = onboardingPresets(five);
  assert.equal(shown.length, 3);
  assert.deepEqual(
    shown.map((preset) => preset.id),
    ["web-frontend", "java-backend", "gis"],
    "顺序必须是数据顺序，首启不做「热门」重排"
  );
  assert.equal(onboardingPresets(presetSamples, 1).length, 1, "上限可显式收窄");
  assert.deepEqual(onboardingPresets([]), []);
});

test("组合按钮文案写明带入几项，不写成安装", () => {
  const label = presetBringInLabel(presetSamples[0]);
  assert.equal(label, "带入「前端 Web」（2 项）");
  assert.doesNotMatch(label, /安装|推荐|必须|完成度/);
});

test("首启组合入口必须说明「组合只是起点」与「还要自己确认安装」", () => {
  assert.match(ONBOARDING_PRESET_INTRO, /或从组合模板开始/);
  assert.match(ONBOARDING_PRESET_INTRO, /只是起点/);
  assert.match(ONBOARDING_PRESET_INTRO, /确认安装/);
  assert.doesNotMatch(ONBOARDING_PRESET_INTRO, /建议安装|必须|一键装好|完成度/);
});

test("组合读不出来时只留一句说明，不阻塞首启", () => {
  assert.match(ONBOARDING_PRESET_UNAVAILABLE, /组合模板暂时不可用/);
  assert.match(ONBOARDING_PRESET_UNAVAILABLE, /不影响单独选择工具/);
});

test("首启完成页说明带入了哪一组、几项，并要求自己确认安装", () => {
  const note = onboardingPresetNote("前端 Web", 2, 0);
  assert.match(note, /「前端 Web」/);
  assert.match(note, /带入 2 项/);
  assert.match(note, /还要你在安装清单里确认安装/);
  assert.doesNotMatch(note, /已安装|安装完成|必须/);

  assert.match(onboardingPresetNote("前端 Web", 1, 1), /另有 1 项已在清单里跳过/);
  assert.match(onboardingPresetNote("前端 Web", 0, 2), /都已在清单里/);
  assert.match(onboardingPresetNote("前端 Web", 0, 0), /没有可加入的项/);
});

// ---------------------------------------------------------------------------
// 项目扫描（M5-01）
//
// 识别与四态判定在 Rust（`crates/mise-core/src/project.rs`，ADR-0023）；
// 这里锁定界面文案：结论必须带解释，「复制」不等于「执行」。
// ---------------------------------------------------------------------------

function projectDiff(overrides: Partial<ProjectDiff> = {}): ProjectDiff {
  return {
    tool: "node",
    requestedVersion: "24",
    requestRaw: 'node = "24"',
    source: "miseToml",
    activeVersion: "24.21.0",
    installedVersions: ["24.21.0"],
    state: "satisfied",
    reason: "activeVersionMatches",
    command: "mise use node@24",
    ...overrides
  };
}

function projectScanOf(diffs: ProjectDiff[], requests: ProjectRequest[] = []): ProjectScan {
  const count = (state: ProjectDiff["state"]) => diffs.filter((diff) => diff.state === state).length;
  return {
    root: "/work/demo",
    files: [{ path: "/work/demo/mise.toml", kind: "miseToml" }],
    requests,
    diffs,
    summary: {
      total: diffs.length,
      satisfied: count("satisfied"),
      mismatch: count("mismatch"),
      missing: count("missing"),
      unknown: count("unknown")
    }
  };
}

test("project labels and tones cover all four states", () => {
  assert.deepEqual(PROJECT_STATE_LABEL, {
    satisfied: "已满足",
    mismatch: "有差异",
    missing: "未安装",
    unknown: "不确定"
  });
  assert.equal(PROJECT_STATE_TONE.satisfied, "green");
  assert.equal(PROJECT_STATE_TONE.mismatch, "amber");
  // 「不确定」是信息而不是错误：红色只留给错误与阻塞态。
  assert.equal(PROJECT_STATE_TONE.unknown, "out");
  assert.deepEqual(Object.keys(PROJECT_SOURCE_LABEL).sort(), ["miseToml", "toolVersions"]);
});

test("projectDiffNote says a satisfied request needs nothing", () => {
  const note = projectDiffNote(projectDiff());
  assert.match(note, /当前激活的 24\.21\.0/);
  assert.match(note, /无需处理/);
});

test("projectDiffNote names both requested and active versions on a mismatch", () => {
  const note = projectDiffNote(
    projectDiff({ state: "mismatch", reason: "otherVersionActive", activeVersion: "22.5.0" })
  );
  assert.match(note, /项目要求 24/);
  assert.match(note, /当前激活 22\.5\.0/);
});

test("projectDiffNote explains installed-but-not-active without inventing a version", () => {
  const note = projectDiffNote(
    projectDiff({ state: "mismatch", reason: "notActivated", activeVersion: null })
  );
  assert.match(note, /已安装 24\.21\.0/);
  assert.match(note, /未激活/);
  assert.match(note, /mise use/);
});

test("projectDiffNote reports missing tools and undownloaded versions differently", () => {
  const missing = projectDiffNote(
    projectDiff({ tool: "gradle", state: "missing", reason: "notInstalled", installedVersions: [], activeVersion: null })
  );
  assert.match(missing, /本机未安装 gradle/);

  const notDownloaded = projectDiffNote(
    projectDiff({ state: "missing", reason: "notDownloaded", installedVersions: [], activeVersion: null })
  );
  assert.match(notDownloaded, /本机未下载/);
});

test("projectDiffNote refuses to guess for aliases and unreadable values", () => {
  const alias = projectDiffNote(
    projectDiff({ requestedVersion: "latest", state: "unknown", reason: "versionAlias" })
  );
  assert.match(alias, /别名（latest）/);
  assert.match(alias, /离线无法判断/);

  const unsupported = projectDiffNote(
    projectDiff({
      requestedVersion: null,
      state: "unknown",
      reason: "unsupportedValue",
      requestRaw: 'python = ["3.12", "3.13"]',
      command: null
    })
  );
  assert.match(unsupported, /无法解析为版本字符串/);
  assert.match(unsupported, /python = \["3\.12", "3\.13"\]/);
});

test("projectDiffNote never calls an edition mismatch satisfied", () => {
  const note = projectDiffNote(
    projectDiff({ state: "unknown", reason: "editionDiffers", installedVersions: ["temurin-17.0.20+101"] })
  );
  assert.match(note, /其它发行版/);
  assert.match(note, /无法确认是否满足/);
});

test("projectActionable skips satisfied items and items without a command", () => {
  const actionable = projectActionable([
    projectDiff(),
    projectDiff({ tool: "gradle", state: "missing", reason: "notInstalled" }),
    projectDiff({ tool: "python", state: "unknown", reason: "unsupportedValue", command: null })
  ]);
  assert.deepEqual(
    actionable.map((diff) => diff.tool),
    ["gradle"]
  );
});

test("projectSummaryText counts four states and the work to do", () => {
  const text = projectSummaryText(
    projectScanOf([
      projectDiff(),
      projectDiff({ tool: "java", state: "mismatch", reason: "otherVersionActive" }),
      projectDiff({ tool: "gradle", state: "missing", reason: "notInstalled" }),
      projectDiff({ tool: "python", state: "unknown", reason: "unsupportedValue" })
    ])
  );
  assert.match(text, /共 4 项/);
  assert.match(text, /已满足 1/);
  assert.match(text, /有差异 1/);
  assert.match(text, /未安装 1/);
  assert.match(text, /不确定 1/);
  assert.match(text, /需要处理 2 项/);
});

test("projectSummaryText says an empty config has no requests", () => {
  assert.match(projectSummaryText(projectScanOf([])), /没有读到任何工具请求/);
});

test("projectRequestLabel explains unreadable requests instead of showing a version", () => {
  assert.equal(
    projectRequestLabel({
      tool: "python",
      version: null,
      raw: 'python = ["3.12"]',
      source: "miseToml",
      state: "unknown",
      note: "值不是字符串"
    }),
    "值不是字符串"
  );
  assert.equal(
    projectRequestLabel({
      tool: "node",
      version: "24",
      raw: 'node = "24"',
      source: "miseToml",
      state: "known",
      note: null
    }),
    "24"
  );
});

test("project copy hint pins the project root and the project-level scope", () => {
  assert.match(projectRootHint("/work/demo"), /\/work\/demo/);
  assert.match(projectRootHint("/work/demo"), /项目根目录执行/);
  assert.match(PROJECT_COPY_NOTE, /复制不等于执行/);
  assert.match(PROJECT_COPY_NOTE, /项目级写入/);
  assert.doesNotMatch(PROJECT_COPY_NOTE, /全局默认/);
});

// ---------------------------------------------------------------------------
// shell 集成诊断（M4-04）
// ---------------------------------------------------------------------------

const shellShimsOnly: ShellIntegrationReport = {
  shell: null,
  mode: "shimsOnly",
  evidence: [
    { kind: "activated", detail: "activated = false：doctor 没有检测到 mise 的 shell 钩子" },
    { kind: "shimsOnPath", detail: "shims_on_path = true：doctor 认为 shims 目录在 PATH 里" },
    { kind: "shimsPath", detail: "doctor 的 paths 第 1 项就是 shims 目录：C:\\mise\\shims" },
    { kind: "shellName", detail: "doctor 报告的 shell 名是 (unknown)，按「未识别」处理" }
  ]
};

test("shell mode labels cover all four states with distinct text", () => {
  const modes = ["activated", "shimsOnly", "neither", "unknown"] as const;
  assert.equal(new Set(modes.map((mode) => SHELL_MODE_LABEL[mode])).size, 4);
  // 状态点只强调两种确定结论：已生效 / 未生效；其余保持中性
  assert.equal(SHELL_MODE_DOT.activated, "green");
  assert.equal(SHELL_MODE_DOT.neither, "amber");
  assert.equal(SHELL_MODE_DOT.shimsOnly, "");
  // `unknown` 保持中性：它表达「信息不足」，不是错误。
  assert.equal(SHELL_MODE_DOT.unknown, "");
});

test("shellModeNote says what each mode means instead of only naming it", () => {
  assert.match(shellModeNote("activated", "pwsh"), /pwsh/);
  assert.match(shellModeNote("activated", "pwsh"), /钩子已生效/);

  assert.match(shellModeNote("shimsOnly", null), /没有检测到 activate 钩子/);
  assert.match(shellModeNote("shimsOnly", null), /shims/);

  assert.match(shellModeNote("neither", "bash"), /可能找不到/);
  assert.doesNotMatch(shellModeNote("neither", "bash"), /已生效/);

  const unknown = shellModeNote("unknown", null);
  assert.match(unknown, /不判定状态/);
  assert.match(unknown, /activated/);
});

test("shellNameValue 不把 (unknown) 当 shell 名", () => {
  assert.equal(shellNameValue("pwsh"), "pwsh");
  assert.equal(shellNameValue("(unknown)"), "未报告");
  assert.equal(shellNameValue(null), "未报告");
  assert.equal(shellNameValue("   "), "未报告");
});

test("shellModeBrief 一行只讲后果，不复述状态名", () => {
  assert.match(shellModeBrief("activated"), /可直接使用/);
  assert.match(shellModeBrief("shimsOnly"), /shims 转发/);
  assert.match(shellModeBrief("neither"), /找不到/);
  assert.match(shellModeBrief("unknown"), /信息不足/);
  // 事实行的值已经写了状态名，后果句里再写一遍就是重复
  assert.doesNotMatch(shellModeBrief("activated"), /已启用/);
  assert.doesNotMatch(shellModeBrief("neither"), /未激活/);
});

test("shell evidence kinds have their own labels so sources stay distinguishable", () => {
  assert.equal(SHELL_EVIDENCE_KIND_LABEL.activated, "activate 状态");
  assert.equal(SHELL_EVIDENCE_KIND_LABEL.shimsOnPath, "shims 字段");
  assert.equal(SHELL_EVIDENCE_KIND_LABEL.shimsPath, "paths 对照");
  assert.equal(SHELL_EVIDENCE_KIND_LABEL.shellName, "shell 名");
});

test("shellEvidenceSummary counts evidence kinds and repeats the conclusion", () => {
  const summary = shellEvidenceSummary(shellShimsOnly);
  assert.match(summary, /共 4 条证据/);
  assert.match(summary, /activate 状态 1/);
  assert.match(summary, /paths 对照 1/);
  assert.match(summary, /结论为 Shims 模式/);

  const unknown = shellEvidenceSummary({
    shell: null,
    mode: "unknown",
    evidence: [{ kind: "activated", detail: "doctor 没有报告 activated 字段" }]
  });
  assert.match(unknown, /不判定 shell 集成状态/);
  assert.doesNotMatch(unknown, /结论为/);

  assert.match(
    shellEvidenceSummary({ shell: null, mode: "unknown", evidence: [] }),
    /没有拿到任何证据/
  );
});

test("shellFamily prefers the reported shell and only falls back to the platform", () => {
  assert.equal(shellFamily("pwsh", "linux"), "pwsh");
  assert.equal(shellFamily("PowerShell", "windows"), "pwsh");
  assert.equal(shellFamily("zsh", null), "zsh");
  assert.equal(shellFamily("bash", null), "bash");
  assert.equal(shellFamily("fish", null), "fish");

  // shell 未识别时才看平台；两者都不知道就返回 null，不编一个。
  assert.equal(shellFamily(null, "windows-x64"), "pwsh");
  assert.equal(shellFamily(null, "darwin-aarch64"), "zsh");
  assert.equal(shellFamily(null, "linux-x64"), "bash");
  assert.equal(shellFamily(null, null), null);
  assert.equal(shellFamily("(unknown)", null), null);
});

test("shell repair guide gives text commands per shell and never executes them", () => {
  const windowsShell = shellRepairGuide("pwsh", "windows");
  assert.equal(windowsShell.length, 1);
  assert.match(windowsShell[0].profile, /Microsoft\.PowerShell_profile\.ps1/);
  assert.match(windowsShell[0].command, /mise activate pwsh/);

  const bash = shellRepairGuide("bash", "linux");
  assert.equal(bash.length, 1);
  assert.match(bash[0].profile, /\.bashrc/);
  assert.match(bash[0].command, /mise activate bash/);

  const zsh = shellRepairGuide(null, "darwin");
  assert.match(zsh[0].profile, /\.zshrc/);

  // 都识别不出时给出全部常见 shell，让用户自己对号入座。
  const all = shellRepairGuide(null, null);
  assert.equal(all.length, 4);
  assert.equal(new Set(all.map((step) => step.profile)).size, 4);
});

test("shell repair note always states the app does not touch profiles", () => {
  assert.match(shellRepairNote("activated"), /无需修改 shell profile/);
  for (const mode of ["shimsOnly", "neither", "unknown"] as const) {
    const note = shellRepairNote(mode);
    assert.match(note, /不会修改你的 shell profile/);
    assert.match(note, /不会执行/);
  }
});

// ---------------------------------------------------------------------------
// 操作历史（M4-05）
// ---------------------------------------------------------------------------

test("history labels say what the action and its result were", () => {
  assert.equal(historyKindLabel("install"), "单项安装");
  assert.equal(historyKindLabel("batch"), "批量安装");
  assert.equal(historyKindLabel("mise-upgrade"), "mise-upgrade", "未知类型不猜中文");

  assert.equal(historyOutcomeLabel("succeeded"), "成功");
  assert.equal(historyOutcomeLabel("failed"), "失败");
  assert.equal(historyOutcomeLabel("cancelled"), "已取消");
  assert.equal(historyOutcomeLabel(null), "未知");

  assert.equal(historyOutcomeTone("succeeded"), "green");
  assert.equal(historyOutcomeTone("failed"), "red");
  assert.equal(historyOutcomeTone("cancelled"), "out", "取消不是失败，不能染成红色");
  assert.equal(historyOutcomeTone(null), "out");
});

test("historyActionText shows tool, version and edition without inventing values", () => {
  assert.equal(
    historyActionText({ kind: "install", tool: "maven", version: "3.9.16", edition: null }),
    "单项安装 · maven3.9.16"
  );
  assert.equal(
    historyActionText({ kind: "batch", tool: "java", version: "21.0.1", edition: "temurin" }),
    "批量安装 · java21.0.1（temurin）"
  );
  assert.match(
    historyActionText({ kind: "batch", tool: "node", version: null, edition: null }),
    /未指定版本/
  );
  assert.match(historyActionText({ kind: "install", tool: null, version: null, edition: null }), /工具未知/);
});

test("historyTimestamp renders UTC explicitly and keeps unknown input", () => {
  assert.equal(historyTimestamp("2026-12-08T08:00:00Z"), "2026-12-08 08:00:00 UTC");
  assert.equal(historyTimestamp("not a timestamp"), "not a timestamp");
});

test("history empty, unavailable and export copy carry the required warnings", () => {
  assert.match(HISTORY_EMPTY_TEXT, /还没有操作记录/);
  assert.match(HISTORY_EXPORT_WARNING, /会包含本机工具名与路径/);
  assert.match(HISTORY_EXPORT_WARNING, /自行检查/);
  assert.match(HISTORY_NOTE, /不上报/);
  assert.match(HISTORY_NOTE, /history\.sqlite3/);
  assert.match(historyUnavailableText("file is not a database"), /^历史不可用：file is not a database$/);
  assert.match(HISTORY_UNAVAILABLE_NOTE, /不会删除或重建/);
});

test("history export result and clear confirmation are stated in full", () => {
  const text = historyExportDone("C:/data/history-export.md", 7);
  assert.match(text, /已导出 7 条记录/);
  assert.match(text, /history-export\.md/);
  assert.equal(historyClearLabel(false), "清空历史");
  assert.match(historyClearLabel(true), /确认清空/);
});

// mise 自身的安装与更新（M4-02 / M4-03）
// ---------------------------------------------------------------------------

function lifecyclePlanOf(overrides: Partial<LifecyclePlan> = {}): LifecyclePlan {
  return {
    action: "update",
    strategy: "selfUpdate",
    program: "mise",
    programPath: "/home/dev/.local/bin/mise",
    args: ["self-update"],
    display: "mise self-update",
    available: true,
    blockedReason: null,
    effects: ["只更新 mise 自身；已安装的工具版本不变", "不改 mise 的配置文件 config.toml"],
    elevation: "none",
    elevationNote: "不需要管理员权限",
    modifiesPath: false,
    rollback: "回滚：用原安装方式重新装回旧版本。",
    risks: ["网络不可达（GitHub / 包管理器源）时更新会失败"],
    docUrl: "https://mise.jdx.dev/",
    manualNote: null,
    currentVersion: "2026.12.4 windows-x64",
    debugOverride: false,
    ...overrides
  };
}

function lifecycleOutcomeOf(overrides: Partial<LifecycleOutcome> = {}): LifecycleOutcome {
  return {
    status: "succeeded",
    exitCode: 0,
    stdout: "",
    stderr: "",
    durationMs: 12_300,
    detected: true,
    versionBefore: "2026.12.4 windows-x64",
    versionAfter: "2026.12.5 windows-x64",
    ...overrides
  };
}

test("lifecycle headline names the strategy and never hides a manual fallback", () => {
  assert.match(lifecycleHeadline(lifecyclePlanOf()), /更新 mise/);
  assert.match(lifecycleHeadline(lifecyclePlanOf()), /mise self-update/);
  assert.match(
    lifecycleHeadline(lifecyclePlanOf({ action: "install", strategy: "winget" })),
    /安装 mise · 通过 WinGet/
  );
  assert.match(
    lifecycleHeadline(lifecyclePlanOf({ strategy: "manual" })),
    /只能手动处理/
  );
});

test("availability note shows the probed path or explains why nothing runs", () => {
  assert.match(lifecycleAvailabilityNote(lifecyclePlanOf()), /已在 PATH 找到 mise/);
  const blocked = lifecyclePlanOf({
    strategy: "manual",
    available: false,
    display: "",
    blockedReason: "PATH 里没有 winget，因此不给出跑不通的命令"
  });
  assert.match(lifecycleAvailabilityNote(blocked), /不提供执行入口/);
  assert.match(lifecycleAvailabilityNote(blocked), /跑不通/);
});

test("scope note separates elevation from the PATH side effect", () => {
  assert.match(lifecycleScopeNote(lifecyclePlanOf()), /不需要提权/);
  assert.match(lifecycleScopeNote(lifecyclePlanOf()), /不改 PATH/);
  const install = lifecyclePlanOf({
    action: "install",
    strategy: "winget",
    elevation: "maybe",
    modifiesPath: true
  });
  assert.match(lifecycleScopeNote(install), /可能提权/);
  assert.match(lifecycleScopeNote(install), /加入用户 PATH/);
});

test("manual plans without a command expose no copy affordance", () => {
  assert.equal(lifecycleHasCommand(lifecyclePlanOf()), true);
  assert.equal(lifecycleHasCommand(lifecyclePlanOf({ strategy: "manual", display: "" })), false);
});

test("install outcome admits mise is still missing instead of claiming success", () => {
  const text = lifecycleOutcomeNote(
    "install",
    lifecycleOutcomeOf({ detected: false, versionBefore: null, versionAfter: null })
  );
  assert.match(text, /仍检测不到 mise/);
  assert.match(text, /重启应用或新开终端/);
  assert.doesNotMatch(text, /安装成功/);
});

test("update outcome reports the version change, or says nothing changed", () => {
  assert.match(lifecycleOutcomeNote("update", lifecycleOutcomeOf()), /2026\.12\.4 windows-x64 → 2026\.12\.5/);

  const unchanged = lifecycleOutcomeNote(
    "update",
    lifecycleOutcomeOf({ versionAfter: "2026.12.4 windows-x64" })
  );
  assert.match(unchanged, /版本未变化/);

  const lost = lifecycleOutcomeNote("update", lifecycleOutcomeOf({ detected: false }));
  assert.match(lost, /更新后检测不到 mise/);
});

test("cancelled lifecycle runs are reported as cancelled, not failed", () => {
  const text = lifecycleOutcomeNote(
    "update",
    lifecycleOutcomeOf({ status: "cancelled", exitCode: null, detected: true })
  );
  assert.match(text, /已取消/);
  assert.doesNotMatch(text, /失败/);
  assert.match(text, /退出码未报告/);
});

test("debug override is called out so a missing mise is not read as a failed install", () => {
  assert.equal(lifecycleDebugNote(lifecyclePlanOf()), null);
  assert.match(
    lifecycleDebugNote(lifecyclePlanOf({ debugOverride: true })) ?? "",
    /MISE_UI_MISE_BIN/
  );
});

test("详情抽屉的选中摘要：删到一项仍说明可以加入", () => {
  assert.match(presetSelectionNote(2, 3), /已选 2 \/ 3 项/);
  assert.match(presetSelectionNote(1, 3), /只选一项也能加入清单/);
  assert.match(presetSelectionNote(0, 3), /至少选一项/);
  assert.equal(presetSelectionNote(0, 0), "这个组合没有可加入的项。");
});

// ---- 批量加入与来源（M3-04） ----

test("批量加入走同一套判重：同键合并来源，不重复建项", () => {
  const base: Basket = { schemaVersion: 1, items: [] };
  const one = addItems(base, [
    { tool: "node", version: "24.21.0", edition: null, scope: "global", sources: ["preset:web-frontend"] },
    { tool: "pnpm", version: "12.27.0", edition: null, scope: "global", sources: ["preset:web-frontend"] }
  ]);
  assert.equal(one.items.length, 2);

  const again = addItems(one, [
    { tool: "node", version: "24.21.0", edition: null, scope: "installOnly", sources: ["preset:web-runtime"] }
  ]);
  assert.equal(again.items.length, 2, "同工具同版本同发行版不应新建项");
  const node = again.items.find((item) => item.tool === "node");
  assert.deepEqual(node?.sources, ["preset:web-frontend", "preset:web-runtime"]);
  assert.equal(node?.scope, "installOnly", "范围以最后一次选择为准");
});

test("不同发行版是不同清单项，不被静默合并", () => {
  const base: Basket = { schemaVersion: 1, items: [] };
  const merged = addItems(base, [
    { tool: "python", version: "3.12.0", edition: "cpython", scope: "global", sources: ["preset:a"] },
    { tool: "python", version: "3.12.0", edition: "pypy", scope: "global", sources: ["preset:b"] }
  ]);
  assert.equal(merged.items.length, 2);
});

test("来源码转成人话，未知来源原样保留", () => {
  assert.equal(sourceLabel("tools"), "安装页");
  assert.equal(sourceLabel("onboarding"), "首启引导");
  assert.equal(sourceLabel("preset:java-backend"), "组合模板 · java-backend");
  assert.equal(sourceLabel("   "), "未知来源");
  assert.equal(sourceLabel("elsewhere"), "elsewhere");
  assert.equal(sourcesNote(["tools", "preset:web-frontend"]), "安装页 · 组合模板 · web-frontend");
  assert.equal(sourcesNote([]), "—");
});

// ---- 应用更新状态（M5-03） ----

test("每个更新阶段都有独立标签，新增状态不会静默退化成「未检查」", () => {
  const phases = [
    "idle", "checking", "current", "available", "downloading",
    "downloaded", "installing", "installed", "error"
  ] as const;
  const labels = phases.map((phase) => APP_UPDATE_LABEL[phase]);
  assert.equal(new Set(labels).size, phases.length, "阶段标签不能重复");
  for (const label of labels) assert.ok(label.length > 0);
  assert.equal(APP_UPDATE_LABEL.downloaded, "已下载待安装");
  assert.notEqual(APP_UPDATE_LABEL.downloaded, APP_UPDATE_LABEL.idle, "下载完成不能被显示成未检查");
  assert.equal(appUpdateTone("downloaded"), "amber");
  assert.equal(appUpdateTone("error"), "red");
  assert.equal(appUpdateTone("current"), "");
});

test("formatBytes 用 MB 表达下载体积，异常值不装作知道", () => {
  assert.equal(formatBytes(96267123), "92 MB");
  assert.equal(formatBytes(270 * 1024 * 1024), "270 MB");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(0), "未知大小");
  assert.equal(formatBytes(Number.NaN), "未知大小");
});

test("首启已装状态的引导句只讲状态与下一步", () => {
  const lead = onboardingReadyLead("2026.12.4");
  assert.match(lead, /2026\.12\.4/);
  assert.match(lead, /选择工具/);
  // 不再复述「本应用不代理 mise」这类解释——它属于 `?` 提示（ADR-0035）
  assert.doesNotMatch(lead, /不代理|CLI|调用/);
});

test("页面 lead 只说做什么：不超过 20 字，且不泄漏里程碑编号", () => {
  for (const [view, meta] of Object.entries(VIEW_META)) {
    assert.ok(meta.lead.length <= 20, `${view} 的 lead 超过 20 字：${meta.lead}`);
    assert.doesNotMatch(meta.lead, /M\d/, `${view} 的 lead 出现里程碑编号：${meta.lead}`);
    assert.doesNotMatch(meta.lead, /批量安装/, `${view} 的 lead 使用了废弃术语「批量安装」`);
  }
});

test("主题模式循环：跟随系统 → 浅色 → 深色 → 跟随系统", () => {
  assert.equal(nextThemeMode("system"), "light");
  assert.equal(nextThemeMode("light"), "dark");
  assert.equal(nextThemeMode("dark"), "system");
});

test("resolveTheme 只在跟随系统时采用系统偏好", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("light", true), "light", "显式浅色不被系统偏好覆盖");
  assert.equal(resolveTheme("dark", false), "dark", "显式深色不被系统偏好覆盖");

  assert.equal(isThemeMode("light"), true);
  assert.equal(isThemeMode("auto"), false);
  assert.equal(isThemeMode(null), false);
});

test("looksLikeNetworkError 只对网络类错误给镜像建议", () => {
  // 真的网络问题：给出「启用国内镜像」才是帮忙。
  assert.equal(looksLikeNetworkError("error sending request for url (https://api.github.com/)"), true);
  assert.equal(looksLikeNetworkError("tcp connect error: 由于目标计算机积极拒绝，无法连接。"), true);
  assert.equal(looksLikeNetworkError("GitHub 返回 HTTP 502"), true);
  assert.equal(looksLikeNetworkError("request timed out after 30s"), true);

  // 不是网络问题：版本不存在、校验失败、权限不足都不该建议换源。
  assert.equal(looksLikeNetworkError("mise ERROR no version found for node@99"), false);
  assert.equal(looksLikeNetworkError("SHA-256 校验失败，文件已删除"), false);
  assert.equal(looksLikeNetworkError("拒绝访问：需要管理员权限"), false);
});

test("toolSourceNote 说明这次从哪下载，并对未知工具保持诚实", () => {
  const row = (id: string, effective: string, url: string | null) => ({
    id,
    label: id,
    mechanism: "x",
    supported: true,
    effective,
    url,
    note: ""
  });
  const rows = [
    row("node", "国内镜像 · npmmirror", "https://npmmirror.com/mirrors/node/"),
    row("go", "国内镜像 · 阿里云", "https://mirrors.aliyun.com/golang"),
    row("github", "官方源", null),
    row("java", "仅代理", null)
  ];

  // 预设名已经包含域名时不再重复。
  assert.equal(toolSourceNote(rows, "node"), "国内镜像 · npmmirror");
  // 预设名与域名不同源时补上域名，便于核对。
  assert.equal(toolSourceNote(rows, "go"), "国内镜像 · 阿里云（mirrors.aliyun.com）");
  // 能力表里没有的工具退回 GitHub 行，并说明「未单独配置」。
  assert.equal(toolSourceNote(rows, "bun"), "官方源（未单独配置）");
  assert.equal(toolSourceNote(rows, "java"), "仅代理");
  // 设置还没读到时宁可不显示，也不猜。
  assert.equal(toolSourceNote([], "node"), null);
});

const updateReport: UpdateReport = {
  items: [
    {
      tool: "pnpm",
      current: "12.7.0",
      target: "12.29.0",
      requested: "12",
      policy: "line",
      lineRequest: null,
      releaseUrl: null,
      source: null
    },
    {
      tool: "node",
      current: "24.21.0",
      target: "24.24.0",
      requested: "24.21.0",
      policy: "exact",
      lineRequest: "24",
      releaseUrl: null,
      source: null
    }
  ],
  lineCandidates: [
    {
      tool: "maven",
      current: "3.9.16",
      target: "3.10.3",
      requested: "3.9.16",
      currentLine: "3.9",
      targetLine: "3.10",
      releaseUrl: null,
      source: null
    },
    {
      tool: "node",
      current: "24.21.0",
      target: "26.15.0",
      requested: "24.21.0",
      currentLine: "24",
      targetLine: "26",
      releaseUrl: null,
      source: null
    }
  ],
  warnings: []
};

test("updateSummaryText and updateTodoNote keep primary upgrades ahead of new version lines", () => {
  // 主提醒只数当前范围升级；跨版本线是次要选项，不混进同一个数字。
  assert.equal(updateSummaryText(updateReport), "2 项可升级");
  const note = updateTodoNote(updateReport);
  assert.match(note, /pnpm 12\.7\.0 → 12\.29\.0/);
  assert.match(note, /node 24\.21\.0 → 24\.24\.0/);
  assert.doesNotMatch(note, /maven|26\.15\.0/);
  assert.match(note, /默认只升当前范围/);
  assert.match(updateTodoNote(updateReport, 1), /另有 1 项/);
  assert.equal(
    updateLineSummary(updateReport),
    "maven 3.10 线（3.10.3）、node 26 线（26.15.0）"
  );
  assert.equal(
    updateLineNote(updateReport),
    "另有 2 个新版本线可选：maven 3.10 线（3.10.3）、node 26 线（26.15.0）。"
  );
  const linesOnly: UpdateReport = {
    items: [],
    lineCandidates: updateReport.lineCandidates,
    warnings: []
  };
  assert.equal(updateSummaryText(linesOnly), "2 个新版本线可选");
  assert.match(updateTodoNote(linesOnly), /新版本线属于可选升级/);
  assert.equal(updateSummaryText({ items: [], lineCandidates: [], warnings: [] }), "所有工具都是最新版本");
  assert.equal(updateTodoNote({ items: [], lineCandidates: [], warnings: [] }), "所有工具都是最新版本。");
  assert.equal(updateLineNote({ items: [], lineCandidates: [], warnings: [] }), "");
});

test("ignored updates hide only the ignored target and return when a newer target appears", () => {
  const itemIgnore = ignoredEntryForUpdate(updateReport.items[0]);
  const lineIgnore = ignoredEntryForCandidate(updateReport.lineCandidates[0]);
  const ignored: IgnoredUpdate[] = [itemIgnore, lineIgnore];

  const filtered = filterUpdateReport(updateReport, ignored);
  assert.deepEqual(filtered.items.map((item) => item.tool), ["node"]);
  assert.deepEqual(filtered.lineCandidates.map((candidate) => candidate.tool), ["node"]);
  assert.equal(ignoredMatchesForReport(updateReport, ignored).length, 2);

  // 新目标出现后，旧忽略记录不再匹配，提示重新出现。
  const newer: UpdateReport = {
    ...updateReport,
    items: updateReport.items.map((item) =>
      item.tool === "pnpm" ? { ...item, target: "12.30.0" } : item
    ),
    lineCandidates: updateReport.lineCandidates.map((candidate) =>
      candidate.tool === "maven" ? { ...candidate, target: "3.10.4" } : candidate
    )
  };
  const reopened = filterUpdateReport(newer, ignored);
  assert.ok(reopened.items.some((item) => item.tool === "pnpm"));
  assert.ok(reopened.lineCandidates.some((candidate) => candidate.tool === "maven"));
  assert.equal(ignoredMatchesForReport(newer, ignored).length, 0);

  const ready: UpdateState = {
    status: "ready",
    report: updateReport,
    checkedAt: "2026-12-25T00:00:00Z",
    trigger: "manual"
  };
  const applied = applyIgnoredUpdates(ready, ignored);
  assert.equal(applied.status, "ready");
  if (applied.status === "ready") {
    assert.equal(applied.checkedAt, ready.checkedAt);
    assert.deepEqual(applied.report.items.map((item) => item.tool), ["node"]);
  } else {
    assert.fail("expected ready state");
  }

  const manualError: UpdateState = {
    status: "error",
    message: "offline",
    previous: updateReport,
    checkedAt: "2026-12-25T00:00:00Z",
    trigger: "manual"
  };
  const appliedError = applyIgnoredUpdates(manualError, ignored);
  assert.equal(appliedError.status, "error");
  if (appliedError.status === "error") {
    assert.equal(appliedError.message, "offline");
    assert.equal(appliedError.previous?.items.length, 1);
  } else {
    assert.fail("expected error state");
  }
  assert.equal(currentUpdateReport(manualError)?.items.length, 2);
  assert.equal(ignoredUpdateLabel(itemIgnore), "pnpm 12.29.0");
  assert.equal(ignoredUpdateLabel(lineIgnore), "maven 3.10.3（3.10 线）");
});

test("scopeUpdateReport returns only the focused tool guidance", () => {
  const pnpm = scopeUpdateReport(updateReport, { tool: "pnpm" });
  assert.deepEqual(pnpm.items.map((item) => item.tool), ["pnpm"]);
  assert.equal(pnpm.lineCandidates.length, 0);

  // 点击同线升级入口时，不把该工具的大版本候选混进来。
  const node = scopeUpdateReport(updateReport, { tool: "node" });
  assert.deepEqual(node.items.map((item) => item.tool), ["node"]);
  assert.equal(node.lineCandidates.length, 0);

  const mavenLine = scopeUpdateReport(updateReport, { tool: "maven", candidateLine: "3.10" });
  assert.equal(mavenLine.items.length, 0);
  assert.deepEqual(mavenLine.lineCandidates.map((candidate) => candidate.targetLine), ["3.10"]);

  const nodeLine = scopeUpdateReport(updateReport, { tool: "node", candidateLine: "26" });
  assert.equal(nodeLine.items.length, 0);
  assert.deepEqual(nodeLine.lineCandidates.map((candidate) => candidate.targetLine), ["26"]);

  // 没有同线更新时，卡片入口回退到该工具的新版本线候选。
  const fallback = scopeUpdateReport(updateReport, { tool: "maven" });
  assert.equal(fallback.items.length, 0);
  assert.deepEqual(fallback.lineCandidates.map((candidate) => candidate.tool), ["maven"]);

  const unknown = scopeUpdateReport(updateReport, { tool: "node", candidateLine: "28" });
  assert.equal(unknown.items.length + unknown.lineCandidates.length, 0);
});

test("defaultUpgradeKeys selects in-range items and never cross-line candidates", () => {
  const keys = defaultUpgradeKeys(updateReport);
  assert.ok(keys.has(updateKey("pnpm")));
  assert.ok(keys.has(updateKey("node")));
  assert.ok(!keys.has(lineCandidateKey(updateReport.lineCandidates[0])));
  // 卡片入口直接点“新版本线”时只选该候选。
  const focused = defaultUpgradeKeys(updateReport, { tool: "maven", candidateLine: "3.10" });
  assert.deepEqual([...focused], [lineCandidateKey(updateReport.lineCandidates[0])]);
  // 只有新版本线的工具，卡片入口也能落到候选上。
  const fallback = defaultUpgradeKeys(updateReport, { tool: "maven" });
  assert.deepEqual([...fallback], [lineCandidateKey(updateReport.lineCandidates[0])]);
});

test("toggleUpgradeKey keeps one target per tool so selections never duplicate", () => {
  let selected = defaultUpgradeKeys(updateReport);
  // 选择 node 的跨线候选会替换同线项。
  selected = toggleUpgradeKey(updateReport, selected, "line:node:26");
  assert.ok(selected.has("line:node:26"));
  assert.ok(!selected.has(updateKey("node")));
  // 再点一次取消。
  selected = toggleUpgradeKey(updateReport, selected, "line:node:26");
  assert.ok(!selected.has("line:node:26"));
});

test("buildUpgradeSelections keeps exact pins locked by default and follows a line only on demand", () => {
  const selected = new Set([updateKey("pnpm"), updateKey("node"), lineCandidateKey(updateReport.lineCandidates[0])]);
  const defaultSelections = buildUpgradeSelections(updateReport, selected);
  assert.deepEqual(
    defaultSelections.map((entry) => [entry.tool, entry.mode, entry.lineRequest, entry.expectedTarget]),
    [
      ["pnpm", "request", null, "12.29.0"],
      ["node", "exact", "24", "24.24.0"],
      ["maven", "line", "3.10", "3.10.3"]
    ]
  );
  const follow = buildUpgradeSelections(updateReport, new Set([updateKey("node")]), { node: "line" });
  assert.equal(follow[0].mode, "line");
  assert.equal(follow[0].lineRequest, "24");
});

test("installPlanNote explains that a version-line install resolves the latest patch at execution", () => {
  const note = installPlanNote(
    installPlan({
      version: "24",
      spec: "node@24",
      args: ["use", "--global", "node@24"],
      prepareArgs: ["install", "node@24"],
      display: "mise install node@24 && mise use --global node@24"
    })
  );
  assert.match(note, /版本线安装/);
  assert.match(note, /执行时按该线最新解析/);
  assert.match(note, /写入全局配置/);
});

test("upgradePlanNote and upgradePlanItemNote make config writes explicit", () => {
  const plan: UpgradePlan = {
    items: [
      {
        tool: "maven",
        current: "3.9.16",
        target: "3.10.3",
        requested: "3.9.16",
        nextRequest: "3.10",
        policy: "exact",
        mode: "line",
        lineRequest: "3.10",
        args: ["upgrade", "--global", "maven@3.10"],
        display: "mise upgrade --global maven@3.10",
        writesConfig: true,
        targetConfig: "C:\\mise\\config.toml"
      }
    ],
    writesConfig: 1
  };
  assert.equal(upgradePlanNote(plan), "1 项升级 · 写入配置 1 项");
  assert.match(upgradePlanItemNote(plan.items[0]), /3\.9\.16 → 3\.10/);
});

test("applyUpgradeEvent folds streamed logs and results without inventing success", () => {
  const plan: UpgradePlan = {
    items: [
      {
        tool: "node",
        current: "24.21.0",
        target: "24.24.0",
        requested: "24.21.0",
        nextRequest: "24",
        policy: "exact",
        mode: "line",
        lineRequest: "24",
        args: ["upgrade", "--global", "node@24"],
        display: "mise upgrade --global node@24",
        writesConfig: true,
        targetConfig: null
      }
    ],
    writesConfig: 1
  };
  const selections = buildUpgradeSelections(updateReport, new Set([updateKey("node")]));
  let state = upgradeStarted(selections, plan);
  state = applyUpgradeEvent(state, {
    kind: "started",
    index: 0,
    total: 1,
    tool: "node",
    current: "24.21.0",
    target: "24.24.0",
    command: plan.items[0].display
  });
  state = applyUpgradeEvent(state, {
    kind: "line",
    index: 0,
    stream: "stdout",
    line: "installing",
    transient: false
  });
  state = applyUpgradeEvent(state, {
    kind: "finished",
    index: 0,
    tool: "node",
    current: "24.21.0",
    target: "24.24.0",
    status: "failed",
    exitCode: 1,
    durationMs: 10
  });
  state = applyUpgradeEvent(state, {
    kind: "done",
    cancelled: false,
    succeeded: 0,
    failed: 1,
    cancelledItems: 0,
    skipped: 0,
    configReports: [
      {
        tool: "node",
        targetConfig: "C:\\mise\\config.toml",
        backupPath: "C:\\backup\\node.bak",
        state: "restored",
        message: null
      }
    ]
  });
  assert.equal(state.status, "done");
  if (state.status === "done") {
    assert.deepEqual(state.result.failedTools, ["node"]);
    assert.match(upgradeResultNote(state.result), /失败 1/);
    assert.equal(state.result.configReports.length, 1);
    assert.match(upgradeConfigNotes(state.result.configReports)[0], /已恢复原配置/);
  } else {
    assert.fail("expected done state");
  }
});

test("updateErrorVisible only surfaces manual failures; startup failures stay silent", () => {
  const report: UpdateReport = { items: [], lineCandidates: [], warnings: [] };
  const startupError: UpdateState = {
    status: "error",
    message: "offline",
    trigger: "startup"
  };
  const manualError: UpdateState = {
    status: "error",
    message: "offline",
    trigger: "manual"
  };
  const ready: UpdateState = {
    status: "ready",
    report,
    checkedAt: "2026-12-21T00:00:00Z",
    trigger: "manual"
  };
  assert.equal(updateErrorVisible(startupError), false);
  assert.equal(updateErrorVisible(manualError), true);
  assert.equal(updateErrorVisible(ready), false);
  assert.equal(updateErrorVisible({ status: "idle" }), false);
});

test("upgradeConfigNotes names restored files, backups, and unbacked-up writes", () => {
  const notes = upgradeConfigNotes([
    {
      tool: "node",
      targetConfig: "C:\\mise\\config.toml",
      backupPath: "C:\\backup\\node.bak",
      state: "written",
      message: null
    },
    {
      tool: "maven",
      targetConfig: "C:\\mise\\config.toml",
      backupPath: "C:\\backup\\maven.bak",
      state: "restored",
      message: null
    },
    {
      tool: "java",
      targetConfig: "C:\\mise\\config.toml",
      backupPath: "C:\\backup\\java.bak",
      state: "restoreFailed",
      message: "permission denied"
    },
    {
      tool: "bun",
      targetConfig: null,
      backupPath: null,
      state: "notBackedUp",
      message: "未报告目标配置文件路径"
    }
  ]);
  assert.match(notes[0], /已改写配置：node/);
  assert.match(notes[1], /已恢复原配置：maven/);
  assert.match(notes[1], /原文件备份：C:\\backup\\maven\.bak/);
  assert.match(notes[2], /可能已写入：java/);
  assert.match(notes[2], /请检查 C:\\mise\\config\.toml/);
  assert.match(notes[2], /原文件备份：C:\\backup\\java\.bak/);
  assert.match(notes[3], /可能已写入：bun/);
  assert.match(notes[3], /未报告目标配置文件路径/);
});

test("directoryDialogOptions 只选目录、单选，并按当前值或兜底值定位", () => {
  const fromFallback = directoryDialogOptions("项目目录", "   ", "  E:\\work\\demo  ");
  assert.equal(fromFallback.directory, true);
  assert.equal(fromFallback.multiple, false);
  assert.equal(fromFallback.title, "选择项目目录");
  assert.equal(fromFallback.defaultPath, "E:\\work\\demo");

  // 当前值优先于兜底值。
  const fromValue = directoryDialogOptions("mise 本体位置", " D:\\tools\\mise ", "C:\\fallback");
  assert.equal(fromValue.defaultPath, "D:\\tools\\mise");

  // 两者都为空时不传 defaultPath：空串会被当成一个不存在的路径。
  const blank = directoryDialogOptions("工具安装位置", "");
  assert.equal("defaultPath" in blank, false);
});
