// 仅开发用的预览数据层：用示例数据驱动**与正式应用完全相同**的 React 组件。
//
// 边界（硬要求）：
// - 不调用真实 mise、不读写本机文件、不写清单草稿，因此可以随时开着而不污染环境；
// - 数据是示例，页面右下角固定标注「示例数据」，不允许当作真实状态展示；
// - 预检规则的唯一事实源仍是 `crates/mise-core/src/preflight.rs`，这里的
//   `classify()` 只是让示例徽标看起来合理，规则变更时以 Rust 与夹具测试为准。

import type {
  Basket,
  BasketItem,
  HistoryEvent,
  InstallMethodReport,
  IgnoredUpdate,
  MiseInfo,
  OutdatedTool,
  PreflightItem,
  PreflightKind,
  PreflightReason,
  PreflightReport,
  ProjectScan,
  RemoteVersion,
  ShellIntegrationReport,
  ToolInstall,
  UpdateReport,
  UpdateSettings,
  UpgradePlan,
  UpgradeSelection
} from "../api";

const MISE_BIN = "C:\\Users\\dev\\AppData\\Local\\mise\\bin\\mise.EXE";
const DATA_DIR = "C:\\Users\\dev\\AppData\\Local\\mise";
const CONFIG_FILE = "C:\\Users\\dev\\AppData\\Local\\mise\\config\\config.toml";
const BASKET_PATH = "C:\\Users\\dev\\AppData\\Roaming\\dev.miseui.app\\basket.json";
const HISTORY_PATH = "C:\\Users\\dev\\AppData\\Roaming\\dev.miseui.app\\history.sqlite3";
const HISTORY_EXPORT_PATH = "C:\\Users\\dev\\AppData\\Roaming\\dev.miseui.app\\history-export.md";

const info: MiseInfo = {
  binaryPath: MISE_BIN,
  version: "2026.12.4 windows-x64",
  platform: "windows-x64",
  installMethod: "standalone",
  selfUpdateAvailable: true,
  dataDir: DATA_DIR,
  configDir: `${DATA_DIR}\\config`,
  cacheDir: `${DATA_DIR}\\cache`,
  shimsDir: `${DATA_DIR}\\shims`,
  shell: "(unknown)",
  shimsOnPath: true,
  activated: false,
  configFiles: [CONFIG_FILE],
  ignoredConfigFiles: [],
  warnings: [
    "mise WARN  shims are not on PATH:\n  C:\\Users\\dev\\AppData\\Local\\mise\\shims\n  C:\\Windows\\System32\n  （示例数据：真实告警是完整 PATH 列表）"
  ]
};

/** 发行版前缀解析的示例实现，与 `crates/mise-core/src/edition.rs` 同规则。 */
function editionOf(version: string): string | null {
  const segments = version.split("-");
  const taken: string[] = [];
  for (const segment of segments) {
    const looksLikeVersion = /^\d/.test(segment) || /^[vV]\d/.test(segment) || segment === "";
    if (looksLikeVersion) break;
    taken.push(segment);
  }
  return taken.length === 0 || taken.length === segments.length ? null : taken.join("-");
}

function installed(tool: string, versions: Array<[string, boolean]>): ToolInstall {
  return {
    name: tool,
    versions: versions.map(([version, active]) => ({
      version,
      edition: editionOf(version),
      requestedVersion: version,
      installPath: `${DATA_DIR}\\data\\installs\\${tool}\\${version}`,
      source: { type: "mise.toml", path: CONFIG_FILE },
      installed: true,
      active
    }))
  };
}

const tools: ToolInstall[] = [
  installed("bun", [["1.4.5", true]]),
  installed("java", [
    ["temurin-17.0.20+101", false],
    ["temurin-25.0.4+101.0.LTS", true]
  ]),
  installed("maven", [["3.9.16", true]]),
  installed("node", [["24.21.0", true]]),
  installed("pnpm", [["12.7.0", true]]),
  installed("python", [["cpython-3.13.0", true]]),
  installed("rust", [["1.91.1", true]])
];

const REMOTE: Record<string, string[]> = {
  bun: ["1.4.6", "1.4.5", "1.3.9"],
  java: [
    "temurin-25.0.4+101.0.LTS",
    "temurin-21.0.5+11",
    "liberica-25.0.4+101",
    "liberica-21.0.5+11",
    "corretto-25.0.4+7.1",
    "corretto-21.0.5+11.1",
    "graalvm-community-25.0.3",
    "graalvm-community-21.0.2"
  ],
  node: ["24.30.0", "24.21.0", "22.14.0", "20.19.0"],
  python: ["cpython-3.13.0", "cpython-3.12.7", "pypy3.10-7.3.17"],
  rust: ["1.92.0", "1.91.1"]
};

function mockLineDepth(tool: string): number {
  return ["node", "nodejs", "java", "dotnet"].includes(tool)
    ? 1
    : ["maven", "gradle", "python", "rust", "bun", "pnpm"].includes(tool)
      ? 2
      : 0;
}

function mockLineRequest(tool: string, version: string): string | null {
  const edition = editionOf(version);
  const bare = edition ? version.slice(edition.length + 1) : version;
  const match = bare.match(/^(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  const depth = mockLineDepth(tool);
  if (depth === 0) return null;
  const parts = [match[1], match[2]].filter(Boolean).slice(0, depth);
  const line = parts.join(".");
  return edition ? `${edition}-${line}` : line;
}

function mockIsLineRequest(tool: string, version: string): boolean {
  const depth = mockLineDepth(tool);
  if (depth === 0) return false;
  const edition = editionOf(version);
  const bare = edition ? version.slice(edition.length + 1) : version;
  if (!/^\d+(?:\.\d+)*$/.test(bare)) return false;
  const parts = bare.split(".");
  return parts.length >= 1 && parts.length <= depth;
}

function remoteVersions(tool: string): RemoteVersion[] {
  return (REMOTE[tool] ?? []).map((version) => ({
    version,
    edition: editionOf(version),
    lineRequest: mockLineRequest(tool, version),
    createdAt: "2026-11-20T00:00:00Z"
  }));
}

/**
 * 安装方式证据链的示例（与 `crates/mise-core/src/install_method.rs` 同结构）。
 * 示例数据固定为「独立安装」，不随本机状态变化。
 */
const installMethodReport: InstallMethodReport = {
  kind: "standalone",
  evidence: [
    {
      kind: "path",
      detail: `可执行文件位于 mise 官方安装器的默认目录（不能单独证明是独立安装）：${MISE_BIN}`
    },
    {
      kind: "doctor",
      detail: "doctor 没有安装方式字段（mise 2026.12.4 的 doctor --json 不含该字段）"
    },
    { kind: "selfUpdate", detail: "self_update_available = true：mise 允许自更新" }
  ]
};

/** shell 集成示例（M4-04）：未激活但 shims 在 PATH，与示例 info 保持一致。 */
const shellIntegrationReport: ShellIntegrationReport = {
  shell: null,
  mode: "shimsOnly",
  evidence: [
    {
      kind: "activated",
      detail: "activated = false：doctor 没有检测到 mise 的 shell 钩子"
    },
    {
      kind: "shimsOnPath",
      detail: "shims_on_path = true：doctor 认为 shims 目录在 PATH 里"
    },
    {
      kind: "shimsPath",
      detail: `doctor 的 paths 第 1 项就是 shims 目录：${DATA_DIR}\\shims`
    },
    {
      kind: "shellName",
      detail: "doctor 报告的 shell 名是 (unknown)，按「未识别」处理"
    }
  ]
};

const NETWORK_VIEW_SAMPLE = {
  config: {
    schemaVersion: 1,
    proxy: { mode: "system", url: "", noProxy: "localhost,127.0.0.1,::1" },
    source: { mode: "direct", githubPrefix: "" },
    overrides: {}
  },
  rows: [
    {
      id: "node",
      label: "Node",
      mechanism: "MISE_NODE_MIRROR_URL",
      supported: true,
      effective: "直连 · 官方源",
      url: "https://nodejs.org/dist",
      note: ""
    },
    {
      id: "java",
      label: "Java",
      mechanism: "仅代理",
      supported: false,
      effective: "仅代理",
      url: null,
      note: "没有镜像变量，只能走代理。"
    }
  ],
  path: "C:////Users////you////AppData////Roaming////dev.miseui.app////config////network.json",
  recovered: false
};

const updateReportSample: UpdateReport = {
  items: [
    {
      tool: "pnpm",
      current: "12.7.0",
      target: "12.27.0",
      requested: "12",
      policy: "line",
      lineRequest: null,
      releaseUrl: "https://github.com/pnpm/pnpm/releases/tag/v12.27.0",
      source: { type: "mise.toml", path: CONFIG_FILE }
    },
    {
      tool: "node",
      current: "24.21.0",
      target: "24.30.0",
      requested: "24.21.0",
      policy: "exact",
      lineRequest: "24",
      releaseUrl: null,
      source: { type: "mise.toml", path: CONFIG_FILE }
    },
    {
      tool: "java",
      current: "temurin-25.0.4+101.0.LTS",
      target: "temurin-25.0.5+8.0.LTS",
      requested: "temurin-25.0.4+101.0.LTS",
      policy: "exact",
      lineRequest: "temurin-25",
      releaseUrl: null,
      source: { type: "mise.toml", path: CONFIG_FILE }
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
      releaseUrl: "https://github.com/apache/maven/releases/tag/maven-3.10.3",
      source: { type: "mise.toml", path: CONFIG_FILE }
    }
  ],
  warnings: []
};

const UPDATE_SETTINGS_PATH =
  "C:////Users////you////AppData////Roaming////mise-ui////config////updates.json";

let mockUpdateSettings: UpdateSettings = {
  schemaVersion: 2,
  checkOnStartup: true,
  ignoredUpdates: []
};

function updateSettingsView() {
  return { path: UPDATE_SETTINGS_PATH, settings: mockUpdateSettings, recovered: false };
}

function ignoreEntryKey(entry: IgnoredUpdate): string {
  return `${entry.kind}:${entry.tool.toLowerCase()}:${
    entry.kind === "line" ? (entry.targetLine ?? "").toLowerCase() : ""
  }`;
}

const outdatedList: OutdatedTool[] = [
  {
    name: "pnpm",
    requested: "12",
    current: "12.7.0",
    latest: "12.27.0",
    bump: null,
    releaseUrl: "https://github.com/pnpm/pnpm/releases/tag/v12.27.0",
    source: { type: "mise.toml", path: CONFIG_FILE }
  },
  {
    name: "github:can1357/oh-my-pi",
    requested: "latest",
    current: "19.4.5",
    latest: "19.4.7",
    bump: null,
    releaseUrl: "https://github.com/can1357/oh-my-pi/releases/tag/v19.4.7",
    source: { type: "mise.toml", path: CONFIG_FILE }
  }
];

function item(
  tool: string,
  version: string | null,
  edition: string | null,
  scope: BasketItem["scope"],
  sources: string[]
): BasketItem {
  return { tool, version, edition, scope, sources };
}

// 初始清单刻意覆盖四种预检结论：复用、升级、新装、需确认。
function initialBasket(): Basket {
  return {
    schemaVersion: 1,
    items: [
      item("bun", "1.4.6", null, "global", ["tools"]),
      item("gradle", "8.10.2", null, "global", ["tools"]),
      item("java", "liberica-25.0.4+101", "liberica", "installOnly", ["tools"]),
      item("node", "24.21.0", null, "global", ["tools"])
    ]
  };
}

function trimmed(value: string | null): string | null {
  const text = value?.trim() ?? "";
  return text === "" ? null : text;
}

function normalize(basket: Basket): Basket {
  const seen = new Set<string>();
  const items: BasketItem[] = [];
  for (const entry of basket.items) {
    const tool = entry.tool.trim();
    if (!tool) continue;
    const next: BasketItem = {
      tool,
      version: trimmed(entry.version),
      edition: trimmed(entry.edition),
      scope: entry.scope,
      sources: [...new Set(entry.sources.map((source) => source.trim()).filter(Boolean))].sort()
    };
    const key = `${next.tool}@${next.version ?? "latest"}#${next.edition ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(next);
  }
  items.sort(
    (a, b) =>
      a.tool.toLowerCase().localeCompare(b.tool.toLowerCase()) ||
      (a.version ?? "").localeCompare(b.version ?? "") ||
      (a.edition ?? "").localeCompare(b.edition ?? "")
  );
  return { schemaVersion: 1, items };
}

function versionPart(version: string): string {
  const segments = version.split("-");
  const index = segments.findIndex((segment) => /^\d/.test(segment) || /^[vV]\d/.test(segment));
  return index < 0 ? "" : segments.slice(index).join("-");
}

function coreNumbers(version: string): number[] | null {
  const match = /^\d+(?:\.\d+)*/.exec(versionPart(version));
  if (!match) return null;
  const numbers = match[0].split(".").map(Number);
  while (numbers.length > 0 && numbers[numbers.length - 1] === 0) numbers.pop();
  return numbers.length > 0 ? numbers : null;
}

function compareCore(a: string, b: string): number | null {
  const left = coreNumbers(a);
  const right = coreNumbers(b);
  if (!left || !right) return null;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function sameEdition(a: string | null, b: string | null): boolean {
  const left = trimmed(a)?.toLowerCase() ?? null;
  const right = trimmed(b)?.toLowerCase() ?? null;
  return left === right;
}

function specFor(entry: BasketItem): string {
  const version = trimmed(entry.version) ?? "latest";
  const edition = trimmed(entry.edition);
  return edition && !version.toLowerCase().startsWith(`${edition.toLowerCase()}-`)
    ? `${entry.tool}@${edition}-${version}`
    : `${entry.tool}@${version}`;
}

function commandFor(entry: BasketItem): string {
  const spec = specFor(entry);
  if (entry.scope === "global" && entry.version && mockIsLineRequest(entry.tool, entry.version)) {
    return `mise install ${spec} && mise use --global ${spec}`;
  }
  return entry.scope === "global" ? `mise use --global ${spec}` : `mise install ${spec}`;
}

/** 计划结构与 `crates/mise-core/src/install.rs` 对齐，便于界面按真实字段渲染。 */
function planFor(entry: BasketItem) {
  const [planItem] = classify({ schemaVersion: 1, items: [entry] }, tools).items;
  const spec = specFor(entry);
  const writesConfig = entry.scope === "global";
  const lineInstall =
    writesConfig && Boolean(entry.version) && mockIsLineRequest(entry.tool, entry.version ?? "");
  return {
    tool: entry.tool,
    version: planItem.version,
    edition: planItem.edition,
    scope: entry.scope,
    spec,
    args: writesConfig ? ["use", "--global", spec] : ["install", spec],
    prepareArgs: lineInstall ? ["install", spec] : [],
    display: commandFor(entry),
    writesConfig,
    targetConfig: writesConfig ? CONFIG_FILE : null,
    preflight: planItem,
    requiresConfirmation: planItem.kind === "verify",
    configNote: null
  };
}

/** 示例分类：规则以 `crates/mise-core/src/preflight.rs` 为准，这里只为让示例徽标合理。 */
function classify(basket: Basket, snapshot: ToolInstall[]): PreflightReport {
  const items: PreflightItem[] = basket.items.map((entry) => {
    const tool = entry.tool.trim();
    const version = trimmed(entry.version);
    const edition = trimmed(entry.edition);
    const all = snapshot
      .filter((candidate) => candidate.name.toLowerCase() === tool.toLowerCase())
      .flatMap((candidate) => candidate.versions);
    const downloaded = all.filter((candidate) => Boolean(candidate.installPath?.trim()));
    const installedVersions = downloaded.map((candidate) => candidate.version);

    let kind: PreflightKind = "new";
    let reason: PreflightReason = "toolNotInstalled";
    let relatedVersion: string | null = null;

    if (!version) {
      kind = downloaded.length > 0 ? "verify" : "new";
      reason = downloaded.length > 0 ? "versionUnspecified" : "toolNotInstalled";
      relatedVersion = downloaded[0]?.version ?? null;
    } else {
      const exact = all.find(
        (candidate) => candidate.version === version && sameEdition(candidate.edition, edition)
      );
      if (exact?.installPath?.trim()) {
        kind = "reuse";
        reason = "alreadyInstalled";
        relatedVersion = exact.version;
      } else if (exact) {
        kind = "new";
        reason = "presentButNotDownloaded";
        relatedVersion = exact.version;
      } else if (mockIsLineRequest(tool, version)) {
        kind = downloaded.length === 0 ? "new" : "verify";
        reason = "versionLine";
        relatedVersion = downloaded[0]?.version ?? null;
      } else if (downloaded.length === 0) {
        kind = "new";
        reason = "toolNotInstalled";
      } else {
        const core = coreNumbers(version);
        const conflict = core
          ? downloaded.find(
              (candidate) =>
                compareCore(candidate.version, version) === 0 &&
                !sameEdition(candidate.edition, edition)
            )
          : undefined;
        if (conflict) {
          kind = "verify";
          reason = edition ? "editionDiffers" : "editionUnknown";
          relatedVersion = conflict.version;
        } else {
          const newest = downloaded[0];
          const order = newest ? compareCore(version, newest.version) : null;
          kind = order !== null && order < 0 ? "verify" : "upgrade";
          reason = kind === "verify" ? "versionRegression" : "otherVersionInstalled";
          relatedVersion = newest?.version ?? null;
        }
      }
    }

    return {
      tool,
      version,
      edition,
      scope: entry.scope,
      kind,
      reason,
      installedVersions,
      relatedVersion,
      command: commandFor(entry)
    };
  });

  const count = (target: PreflightKind) => items.filter((entry) => entry.kind === target).length;
  return {
    items,
    summary: {
      total: items.length,
      reuse: count("reuse"),
      new: count("new"),
      upgrade: count("upgrade"),
      verify: count("verify"),
      configWrites: items.filter((entry) => entry.scope === "global").length
    }
  };
}

let basket = initialBasket();

/**
 * 项目扫描的示例数据（预览专用）：结构与 `crates/mise-core/src/project.rs` 的 `ProjectScan` 一致，
 * 四态各一例，便于在预览里核对徽标与文案；**不是真实扫描结果**。
 */
function projectScan(path: string): ProjectScan | null {
  // 示例规则：只有包含 demo 的路径才算项目，其余按「没有配置」演示空结果。
  if (!/demo|mise-ui/i.test(path)) return null;

  const root = "E:\\work\\demo";
  return {
    root,
    files: [
      { path: `${root}\\mise.toml`, kind: "miseToml" },
      { path: `${root}\\.tool-versions`, kind: "toolVersions" }
    ],
    requests: [
      { tool: "node", version: "24", raw: 'node = "24"', source: "miseToml", state: "known", note: null },
      { tool: "java", version: "17", raw: 'java = "17"', source: "miseToml", state: "known", note: null },
      { tool: "gradle", version: "8.10.2", raw: "gradle 8.10.2", source: "toolVersions", state: "known", note: null },
      {
        tool: "python",
        version: null,
        raw: 'python = ["3.12", "3.13"]',
        source: "miseToml",
        state: "unknown",
        note: "值不是字符串，也不是含 version 的内联表"
      }
    ],
    diffs: [
      {
        tool: "node",
        requestedVersion: "24",
        requestRaw: 'node = "24"',
        source: "miseToml",
        activeVersion: "24.21.0",
        installedVersions: ["24.21.0"],
        state: "satisfied",
        reason: "activeVersionMatches",
        command: "mise use node@24"
      },
      {
        tool: "java",
        requestedVersion: "17",
        requestRaw: 'java = "17"',
        source: "miseToml",
        activeVersion: "temurin-25.0.4+101.0.LTS",
        installedVersions: ["temurin-17.0.20+101", "temurin-25.0.4+101.0.LTS"],
        state: "mismatch",
        reason: "otherVersionActive",
        command: "mise use java@17"
      },
      {
        tool: "gradle",
        requestedVersion: "8.10.2",
        requestRaw: "gradle 8.10.2",
        source: "toolVersions",
        activeVersion: null,
        installedVersions: [],
        state: "missing",
        reason: "notInstalled",
        command: "mise use gradle@8.10.2"
      },
      {
        tool: "python",
        requestedVersion: null,
        requestRaw: 'python = ["3.12", "3.13"]',
        source: "miseToml",
        activeVersion: "cpython-3.13.0",
        installedVersions: ["cpython-3.13.0"],
        state: "unknown",
        reason: "unsupportedValue",
        command: null
      }
    ],
    summary: { total: 4, satisfied: 1, mismatch: 1, missing: 1, unknown: 1 }
  };
}

/** 预览里的升级执行：逐项推送 `upgrade://batch` 事件。 */
async function simulateUpgrade(selections: UpgradeSelection[]) {
  const plan = mockUpgradePlan(selections);
  const total = plan.items.length;
  for (let index = 0; index < total; index += 1) {
    const item = plan.items[index];
    dispatchEvent("upgrade://batch", {
      kind: "started",
      index,
      total,
      tool: item.tool,
      current: item.current,
      target: item.target,
      command: item.display
    });
    for (const line of [
      `preview: 运行 ${item.display}`,
      `preview: ${item.tool} 更新到 ${item.target}（模拟，不产生任何写入）`,
      "preview: 校验完成"
    ]) {
      await delay(undefined, 260);
      dispatchEvent("upgrade://batch", {
        kind: "line",
        index,
        stream: "stdout",
        line,
        transient: false
      });
    }
    await delay(undefined, 180);
    dispatchEvent("upgrade://batch", {
      kind: "finished",
      index,
      tool: item.tool,
      current: item.current,
      target: item.target,
      status: "succeeded",
      exitCode: 0,
      durationMs: 1_100
    });
  }
  dispatchEvent("upgrade://batch", {
    kind: "done",
    cancelled: false,
    succeeded: total,
    failed: 0,
    cancelledItems: 0,
    skipped: 0,
    configReports: plan.items
      .filter((item) => item.writesConfig)
      .map((item) => ({
        tool: item.tool,
        targetConfig: item.targetConfig,
        backupPath: null,
        state: "written",
        message: null
      }))
  });
}

function mockUpgradePlan(selections: UpgradeSelection[]): UpgradePlan {
  const items = selections.map((selection) => {
    const update = updateReportSample.items.find((item) => item.tool === selection.tool);
    const candidate = updateReportSample.lineCandidates.find((item) => item.tool === selection.tool);
    const current = update?.current ?? candidate?.current ?? "1.0.0";
    const target = selection.expectedTarget ?? update?.target ?? candidate?.target ?? "1.0.1";
    const requested = update?.requested ?? candidate?.requested ?? current;
    const mode = selection.mode;
    const nextRequest =
      mode === "request"
        ? null
        : mode === "exact"
          ? target
          : (selection.lineRequest ?? candidate?.targetLine ?? update?.lineRequest ?? null);
    const args =
      mode === "request"
        ? ["upgrade", "--global", selection.tool]
        : mode === "exact"
          ? ["use", "--global", "--pin", `${selection.tool}@${target}`]
          : ["upgrade", "--global", `${selection.tool}@${nextRequest ?? ""}`];
    return {
      tool: selection.tool,
      current,
      target,
      requested,
      nextRequest,
      policy: update?.policy ?? "exact",
      mode,
      lineRequest: selection.lineRequest ?? update?.lineRequest ?? null,
      args,
      display: `mise ${args.join(" ")}`,
      writesConfig: nextRequest !== null,
      targetConfig: nextRequest !== null ? CONFIG_FILE : null
    };
  });
  return { items, writesConfig: items.filter((item) => item.writesConfig).length };
}

/** 示例历史：只演示展示形态，不写文件（页面已标注「示例数据」）。 */
let historyEvents: HistoryEvent[] = [
  {
    at: "2026-12-08T08:12:41Z",
    kind: "batch",
    tool: "bun",
    version: "1.4.4",
    edition: null,
    scope: "installOnly",
    outcome: "cancelled",
    exitCode: null,
    message: null
  },
  {
    at: "2026-12-08T08:10:05Z",
    kind: "install",
    tool: "maven",
    version: "3.9.16",
    edition: null,
    scope: "global",
    outcome: "succeeded",
    exitCode: 0,
    message: null
  },
  {
    at: "2026-12-08T08:05:33Z",
    kind: "batch",
    tool: "gradle",
    version: "8.10.2",
    edition: null,
    scope: "global",
    outcome: "failed",
    exitCode: 1,
    message: "ERROR download failed（示例数据）"
  }
];

function delay<T>(value: T, ms = 60): Promise<T> {
  return new Promise((resolve) => window.setTimeout(() => resolve(value), ms));
}

// ---- 最小事件桥：让预览走真实的事件驱动路径（listen 注册 + 后端推送） ----
const eventListeners = new Map<string, number>();
const eventCallbacks = new Map<number, (event: { event: string; id: number; payload: unknown }) => void>();
let nextCallbackId = 1;

function registerCallback(callback: unknown): number {
  const id = nextCallbackId++;
  eventCallbacks.set(
    id,
    callback as (event: { event: string; id: number; payload: unknown }) => void
  );
  return id;
}

function dispatchEvent(target: string, payload: unknown) {
  const handlerId = eventListeners.get(target);
  if (handlerId === undefined) return;
  const callback = eventCallbacks.get(handlerId);
  callback?.({ event: target, id: handlerId, payload });
}

/** 预览里的批量执行：逐项推事件，节奏放慢便于观察界面。 */
async function simulateBatch(items: BasketItem[]) {
  const plans = items.map((entry) => planFor(entry));
  const total = plans.length;

  for (let index = 0; index < total; index += 1) {
    const plan = plans[index];
    dispatchEvent("install://batch", {
      kind: "started",
      index,
      total,
      spec: plan.spec,
      command: plan.display
    });
    for (const line of [
      `preview: 准备 ${plan.spec}`,
      "preview: 下载与解压（模拟，不产生任何文件）",
      "preview: 校验完成"
    ]) {
      await delay(undefined, 240);
      dispatchEvent("install://batch", {
        kind: "line",
        index,
        stream: "stdout",
        line,
        transient: false
      });
    }
    // 模拟 mise 的下载进度：同一任务多帧，界面应替换而不是追加。
    for (const [done, speed] of [
      ["12.4", "116 kB/s"],
      ["48.2", "92 kB/s"],
      ["96.1", "88 kB/s"]
    ] as const) {
      await delay(undefined, 260);
      dispatchEvent("install://batch", {
        kind: "line",
        index,
        stream: "stderr",
        line: `${plan.spec} downloading 3.2s\n${done}/141.3 MB · ${speed}`,
        transient: true
      });
    }
    await delay(undefined, 200);
    dispatchEvent("install://batch", {
      kind: "finished",
      index,
      spec: plan.spec,
      status: "succeeded",
      exitCode: 0,
      durationMs: 1_200
    });
  }

  dispatchEvent("install://batch", {
    kind: "done",
    cancelled: false,
    succeeded: total,
    failed: 0,
    cancelledItems: 0,
    skipped: 0
  });
}

/** 示例组合：与内置数据同构，只保留两项，便于看筛选与「已在清单」两种状态。 */
const PRESET_SAMPLE = {
  catalog: {
    schemaVersion: 1,
    presets: [
      {
        id: "web-frontend",
        name: "前端 Web",
        category: "web",
        summary: "示例数据：node 与 pnpm 的常规搭配。",
        items: [
          { tool: "node", version: "24.21.0", edition: null },
          { tool: "pnpm", version: "12.27.0", edition: null }
        ]
      },
      {
        id: "java-backend",
        name: "Java 后端",
        category: "java",
        summary: "示例数据：JDK 用 temurin 发行版。",
        items: [
          { tool: "java", version: "21.0.1", edition: "temurin" },
          { tool: "maven", version: "3.9.16", edition: null }
        ]
      }
    ]
  },
  issues: []
};

/** 示例 registry：覆盖「名字命中」「别名命中」「可执行文件命中」三种情况。 */
const REGISTRY_SAMPLE = [
  { short: "node", description: "Node.js", backends: ["core"], bins: ["node"], aliases: ["nodejs"] },
  { short: "pnpm", description: "Node package manager", backends: ["core"], bins: ["pnpm", "pnpm.exe"], aliases: [] },
  { short: "python", description: "Python language", backends: ["core"], bins: ["python"], aliases: ["py"] },
  { short: "pulumi", description: "Infrastructure as code", backends: ["core"], bins: ["pulumi"], aliases: ["python-infra"] },
  { short: "java", description: "Java runtime", backends: ["core"], bins: ["java"], aliases: ["jdk"] },
  { short: "bun", description: "Fast all-in-one JavaScript runtime", backends: ["core"], bins: ["bun"], aliases: [] },
  { short: "ripgrep", description: "Recursive search", backends: ["core"], bins: ["rg"], aliases: ["rg"] },
  { short: "rust", description: "Rust toolchain", backends: ["core"], bins: ["rustc", "cargo"], aliases: [] }
];

type MockHandler = (args: Record<string, unknown>) => unknown;

/**
 * 命令 → 桩实现。
 *
 * 用对象映射而不是 `switch`：新增命令只是加一行，不必插进别人两行之间。
 * 三次并行合并都撞在同一个 `switch` 的相邻行上，改成映射后那个冲突点消失。
 */
const handlers: Record<string, MockHandler> = {
  detect_mise: () => delay(info, 120),
  list_tools: () => delay(tools, 120),
  list_registry: () => delay(REGISTRY_SAMPLE, 140),
  list_remote_versions: (args) => {
    const tool = typeof args.tool === "string" ? args.tool : "";
    // 没有示例数据的工具按真实失败路径返回，便于在预览里看到「重试」与原因。
    if (!(tool in REMOTE)) {
      throw `ERROR ${tool} not found in mise tool registry`;
    }
    return delay(remoteVersions(tool), 260);
  },
  check_outdated: () => delay(outdatedList, 900),
  check_tool_updates: () => delay(updateReportSample, 700),
  get_update_settings: () => delay(updateSettingsView(), 40),
  save_update_settings: (args) => {
    const settings = args.settings as UpdateSettings;
    mockUpdateSettings = {
      ...mockUpdateSettings,
      schemaVersion: 2,
      checkOnStartup: settings.checkOnStartup
    };
    return delay(updateSettingsView(), 40);
  },
  ignore_tool_updates: (args) => {
    const entries = (args.entries as IgnoredUpdate[]) ?? [];
    let ignored = mockUpdateSettings.ignoredUpdates;
    for (const entry of entries) {
      const key = ignoreEntryKey(entry);
      ignored = [...ignored.filter((existing) => ignoreEntryKey(existing) !== key), entry];
    }
    mockUpdateSettings = { ...mockUpdateSettings, ignoredUpdates: ignored };
    return delay(updateSettingsView(), 40);
  },
  clear_ignored_tool_updates: () => {
    mockUpdateSettings = { ...mockUpdateSettings, ignoredUpdates: [] };
    return delay(updateSettingsView(), 40);
  },
  plan_upgrade: (args) =>
    delay(mockUpgradePlan((args.selections as UpgradeSelection[]) ?? []), 500),
  start_upgrade: (args) => {
    void simulateUpgrade((args.selections as UpgradeSelection[]) ?? []);
    return delay(undefined);
  },
  cancel_upgrade: () => delay(false),
  get_settings: () =>
    delay(
      {
        location: { schemaVersion: 1, installRoot: "", dataDir: "", configDir: "" },
        locationPath: "C:////Users////you////AppData////Roaming////dev.miseui.app////config////mise.json",
        dataRoot: "C:////Users////you////AppData////Roaming////dev.miseui.app",
        configDir: "C:////Users////you////AppData////Roaming////dev.miseui.app////config",
        stateDir: "C:////Users////you////AppData////Roaming////dev.miseui.app////state",
        migrations: [],
        migrationFailures: [],
        recovered: false,
        defaultInstallRoot: "C:////Users////you////AppData////Local",
        defaultDataDir: "C:////Users////you////AppData////Local////mise",
        defaultMiseConfigDir: "C:////Users////you////.config////mise"
      },
      60
    ),
  save_mise_location: (args) =>
    delay(
      {
        location: args.location,
        locationPath: "C:////Users////you////AppData////Roaming////dev.miseui.app////config////mise.json",
        dataRoot: "C:////Users////you////AppData////Roaming////dev.miseui.app",
        configDir: "C:////Users////you////AppData////Roaming////dev.miseui.app////config",
        stateDir: "C:////Users////you////AppData////Roaming////dev.miseui.app////state",
        migrations: [],
        migrationFailures: [],
        recovered: false,
        defaultInstallRoot: "C:////Users////you////AppData////Local",
        defaultDataDir: "C:////Users////you////AppData////Local////mise",
        defaultMiseConfigDir: "C:////Users////you////.config////mise"
      },
      40
    ),
  get_network_config: () => delay(NETWORK_VIEW_SAMPLE, 80),
  preview_network: () => delay(NETWORK_VIEW_SAMPLE.rows, 40),
  save_network_config: (args) =>
    delay({ ...NETWORK_VIEW_SAMPLE, config: args.config, recovered: false }, 40),
  probe_network: () => delay([], 160),
  reveal_path: () => delay(undefined, 20),
  sync_user_environment: () =>
    delay(
      {
        binDir: "C:////Users////you////AppData////Local////mise////bin",
        dataDir: null,
        configDir: null,
        pathChanged: false,
        dataChanged: false,
        configChanged: false,
        configCopied: null
      },
      80
    ),
  append_shims_to_path: () =>
    delay({ shims: "C:////Users////you////AppData////Local////mise////shims", changed: false }, 80),
  list_presets: () => delay(PRESET_SAMPLE, 140),
  // 预览默认跳过首启：这里要看的是工作台三页，不是引导层。
  load_ui_state: () =>
    delay(
      {
        path: "C:////Users////you////AppData////Roaming////mise-ui////ui-state.json",
        state: { schemaVersion: 1, onboardingDone: true },
        recovered: false
      },
      60
    ),
  mark_onboarding_done: () =>
    delay(
      {
        path: "C:////Users////you////AppData////Roaming////mise-ui////ui-state.json",
        state: { schemaVersion: 1, onboardingDone: true },
        recovered: false
      },
      40
    ),
  detect_install_method: () => delay(installMethodReport, 120),
  detect_shell_integration: () => delay(shellIntegrationReport, 120),
  // 一键安装（M6-03）：预览里只给一个计划，不真的下载；执行返回成功占位。
  plan_mise_download: () =>
    delay(
      {
        version: "2026.12.5",
        asset: {
          name: "mise-v2026.12.5-windows-x64.zip",
          url: "https://example.invalid/mise.zip",
          sha256: "0".repeat(64),
          bytes: 96267123
        },
        installRoot: "C:////Users////you////AppData////Local",
        binDir: "C:////Users////you////AppData////Local////mise////bin",
        exePath: "C:////Users////you////AppData////Local////mise////bin////mise.exe",
        alreadyInstalled: false,
        pathContainsBin: false,
        currentPath: "",
        defaultDataDir: "C:////Users////you////AppData////Local////mise",
        defaultConfigDir: "C:////Users////you////.config////mise"
      },
      300
    ),
  install_mise_from_github: () => delay(undefined, 200),
  load_basket: () => delay({ path: BASKET_PATH, basket }),
  save_basket: (args) => {
    basket = normalize(args.basket as Basket);
    return delay({ path: BASKET_PATH, basket });
  },
  preflight_basket: (args) =>
    delay(classify(args.basket as Basket, args.tools as ToolInstall[]), 200),
  plan_batch: (args) => {
    const items = args.items as BasketItem[];
    const plans = items.map((entry) => planFor(entry));
    const report = classify({ schemaVersion: 1, items }, tools);
    return delay(
      {
        plans,
        summary: report.summary,
        requiresConfirmation: plans.filter((plan) => plan.requiresConfirmation).length,
        downloads: report.summary.new + report.summary.upgrade,
        configWrites: report.summary.configWrites
      },
      120
    );
  },
  start_batch: (args) => {
    // 预览里用模拟事件驱动同一条界面状态机：逐项 started → line* → finished → done。
    void simulateBatch(args.items as BasketItem[]);
    return delay(undefined);
  },
  cancel_batch: () => delay(false),
  scan_project: (args) => {
    // 预览里不读本机文件：按路径返回固定的示例扫描结果（或 null = 没有配置）。
    const path = typeof args.path === "string" ? args.path : "";
    return delay(projectScan(path), 260);
  },
  // 安装/更新（M4-02 / M4-03）：预览只演示界面状态机，不执行任何命令。
  // 示例固定为「可用」，另有一个 `available=false` 的手动分支可在这里改。
  plan_mise_install: () => delay(lifecyclePlan("install", true), 160),
  plan_mise_update: () => delay(lifecyclePlan("update", true), 160),
  execute_lifecycle: (args) => {
    const action = args.action === "update" ? "update" : "install";
    const plan = lifecyclePlan(action, true);
    return delay(
      {
        plan,
        outcome: {
          status: "succeeded",
          exitCode: 0,
          stdout: `${plan.display} — preview: 这是模拟输出，没有安装或更新任何东西`,
          stderr: "",
          durationMs: 1_800,
          detected: true,
          versionBefore: action === "update" ? info.version : null,
          versionAfter: info.version
        }
      },
      1_600
    );
  },
  cancel_lifecycle: () => delay(false),
  "plugin:event|listen": (args) => {
    eventListeners.set(String(args.event ?? ""), Number(args.handler ?? 0));
    return delay(0);
  },
  "plugin:event|unlisten": (args) => {
    eventListeners.delete(String(args.event ?? ""));
    return delay(0);
  },
  plan_install: (args) => delay(planFor(args.item as BasketItem), 60),
  list_history: (args) => {
    const limit = typeof args.limit === "number" ? args.limit : 20;
    return delay(
      { path: HISTORY_PATH, total: historyEvents.length, events: historyEvents.slice(0, limit) },
      80
    );
  },
  clear_history: () => {
    historyEvents = [];
    return delay({ path: HISTORY_PATH, total: 0, events: [] }, 80);
  },
  export_history: () => delay({ path: HISTORY_EXPORT_PATH, count: historyEvents.length }, 120),
  install_item: (args) => {
    // 预览里只演示界面状态，不执行任何命令（页面已标注「示例数据」）。
    const entry = args.item as BasketItem;
    return delay(
      {
        plan: planFor(entry),
        outcome: {
          status: "succeeded",
          exitCode: 0,
          stdout: `${commandFor(entry)} — preview: 这是模拟输出，没有下载或写入任何东西`,
          stderr: "",
          durationMs: 1_400
        }
      },
      1_200
    );
  }
};

/** 安装/更新计划的示例（M4-02 / M4-03）：结构与 `crates/mise-core/src/lifecycle.rs` 一致。 */
function lifecyclePlan(action: "install" | "update", available: boolean) {
  const command = action === "install" ? "winget install --id jdx.mise -e" : "mise self-update";
  const program = action === "install" ? "winget" : "mise";
  return {
    action,
    strategy: available ? (action === "install" ? "winget" : "selfUpdate") : "manual",
    program: available ? program : null,
    programPath: available ? `C:\\Users\\dev\\AppData\\Local\\Microsoft\\WindowsApps\\${program}.exe` : null,
    args: available ? (action === "install" ? ["install", "--id", "jdx.mise", "-e"] : ["self-update"]) : [],
    display: available ? command : "",
    available,
    blockedReason: available ? null : "示例数据：PATH 里没有 winget，因此不给出跑不通的命令",
    effects:
      action === "install"
        ? ["安装 mise 本身；不会安装任何开发工具", "WinGet 会把 mise 的链接目录加入当前用户 PATH（新开的终端才生效）", "不改 mise 的配置文件 config.toml"]
        : ["只更新 mise 自身；已安装的工具版本不变", "不改 mise 的配置文件 config.toml"],
    elevation: available && action === "install" ? "maybe" : "none",
    elevationNote: "示例数据：WinGet 通常不需要管理员，安装器需要提权时会弹 UAC。",
    modifiesPath: action === "install" && available,
    rollback: "示例数据：用原安装方式重新装回旧版本；已装的工具版本不受影响。",
    risks: ["示例数据：网络不可达时下载会中断", "示例数据：安装后当前进程 PATH 不会自动刷新"],
    docUrl: "https://mise.jdx.dev/getting-started.html",
    manualNote: available ? null : "示例数据：先安装「应用安装程序」，或按官方文档手动安装。",
    currentVersion: action === "update" ? info.version : null,
    debugOverride: false
  };
}

/** 与 Tauri 的 `invoke` 同签名；命令名与 Rust 命令层一一对应。 */
async function invoke(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const handler = handlers[command];
  if (!handler) {
    // 明确失败：预览没有实现的能力不会被静默当成成功。
    throw `preview mock: 未实现的命令 ${command}`;
  }
  return await handler(args);
}

const globalWindow = window as unknown as { __TAURI_INTERNALS__?: unknown };
globalWindow.__TAURI_INTERNALS__ = {
  invoke,
  transformCallback: registerCallback,
  unregisterCallback: (id: number) => eventCallbacks.delete(id),
  convertFileSrc: (path: string) => path
};
