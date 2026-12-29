# 架构说明

Last updated: 2026-12-17
Status: M1–M4、M6 与 M11 已接入命令层与界面；M5 的打包、自签名与更新链路已实现，发布未执行

## 目标

在 Windows 上提供一个 **小体积、可审阅、跨平台可扩展** 的 mise 桌面界面：

- 不重复实现 mise 的下载与解析逻辑；
- 不把用户配置写坏；
- 不依赖云端服务；
- 原型与正式应用共享同一套信息架构。

## 技术栈

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 桌面壳 | **Tauri 2** | 体积小、原生进程/文件系统、内置 updater、Windows WebView2 现成 |
| 核心 | **Rust**（`crates/mise-core`） | 进程管理、取消、路径/包管理器检测、配置写入、签名校验都在可信侧 |
| 界面 | **React + TypeScript + Vite** | 生态成熟、类型安全、贡献者熟悉；不引入重型组件库 |
| 样式 | CSS 变量 + 手写布局 | 保持 Magpie 式紧凑面板，避免主题系统与组件库冲突 |
| 测试 | Rust `cargo test` + 前端 `node:test` + CDP 脚本 | 契约固定夹具；UI 流程用 `check-desktop.mjs` 回归（无 Vitest/Playwright） |
| 打包 | Tauri bundler（NSIS，按用户安装） | 先 Windows，后 macOS/Linux；MSI 不在 v0.1 范围 |

### 为什么不选 Electron

Electron 迭代快、JS 贡献者多，但空包体大、内存高，且对本项目“管理本机可执行文件”的能力没有额外帮助。Tauri 的 Rust 边界更小，适合把危险操作集中到一个可审计的 crate。

代价：Rust 贡献门槛更高。缓解方式：核心逻辑保持薄、契约测试充分、前端贡献者不需要改 Rust。

### 为什么不做本地 Web 应用

本地 HTTP 服务会引入端口、来源校验、CSRF 与浏览器权限问题；桌面壳直接 IPC 更小。原型阶段用单文件 HTML 只是为了评审，不是最终形态。

## 模块边界

```text
┌──────────────────────────────────────────────┐
│ apps/desktop (React + TS)                    │
│ 页面、清单、预检、日志、设置、只读项目页       │
└───────────────┬──────────────────────────────┘
                │ Tauri IPC（命令 + 事件）
┌───────────────▼──────────────────────────────┐
│ src-tauri（薄命令层）                         │
│ 参数校验、窗口、更新检查、权限                 │
└───────────────┬──────────────────────────────┘
                │
┌───────────────▼──────────────────────────────┐
│ crates/mise-core（可测试核心）                │
│ - mise 定位与能力探测                         │
│ - JSON 契约与类型                             │
│ - 工具/版本/发行版解析                        │
│ - 预检分类（复用/新装/升级）                  │
│ - 进程执行、流式日志、取消                    │
│ - 安装方式检测与更新命令                      │
│ - mise 一键安装（CDN/GitHub 下载/哈希/解压/PATH）│
│ - 网络配置（代理/镜像/按工具覆盖）            │
│ - 应用数据路径与 mise 位置                    │
│ - 配置范围与路径校验                          │
└───────────────┬──────────────────────────────┘
                │ 进程调用（参数数组，不经过 shell）
┌───────────────▼──────────────────────────────┐
│ mise CLI / winget / scoop / brew / apt        │
└──────────────────────────────────────────────┘
```

前端**不得**直接 spawn 进程、读写任意文件或拼 shell；所有系统能力通过 Tauri 命令暴露，命令参数在 Rust 侧校验。

### 数据边界（M10 / ADR-0043）

应用数据只有一个入口，避免「每加一个文件就多一个路径约定」：

```text
<Tauri app_data_dir>（identifier: dev.miseui.app）
├── config/                 # 可备份的设置
│   ├── basket.json         # 安装清单草稿
│   ├── network.json        # 代理 / 镜像 / 按工具覆盖
│   ├── mise.json           # mise 本体位置与 MISE_DATA_DIR
│   └── updates.json        # 启动时工具更新检查开关与已忽略的升级目标
└── state/                  # 运行记录，可丢弃
    ├── ui-state.json       # 首启引导是否完成
    ├── history.sqlite3     # 操作历史（含 -wal / -shm）
    ├── history-export.md
    └── upgrade-backups/    # 升级写配置前的原文件备份（M11 / ADR-0055）
```

- `mise-core::paths::AppPaths` 是唯一拼路径的地方；命令层通过 `app_paths(&app)` 取它，不再各自 `join`。
- 0.1.x 的文件在启动时 `migrate_legacy()`：不覆盖、不删除、幂等；SQLite 的 `-wal` / `-shm` 一起搬。
- **不在这里的东西**：mise 本体与工具。它们的位置在 `config/mise.json`，只用于注入子进程环境变量，卸载本应用不碰。

mise 位置解析优先级：`MISE_UI_MISE_BIN`（仅调试）→ `installRoot/mise/bin/mise`（文件存在才命中）→ 当前进程 `PATH` → 非 Windows 平台常规安装目录兜底（macOS `/opt/homebrew/bin`、`/usr/local/bin`、`/opt/local/bin`、`~/.local/bin`；Linux `/home/linuxbrew/.linuxbrew/bin`、`/usr/local/bin`、`~/.local/bin`）。兜底用于 Finder/Dock 启动的 macOS 应用只拿到 launchd 最小 PATH、看不到 Homebrew 的情况；`find_program`（`brew` 等包管理器探测）共用同一套目录。这样「设置里指定了位置」与「实际用的那个」不会各说各话。

### 网络边界（M8 / ADR-0041）

网络配置不改写 mise 的配置文件，而是由 `mise-core` 在**每次 spawn 子进程时**注入环境变量：

```text
network.json（应用数据目录）
   │ 启动时读取一次 → 全局 RwLock
   ▼
binary::run / stream::Runner::spawn
   │ apply_active(&mut Command)
   ▼
mise 子进程：HTTPS_PROXY / MISE_NODE_MIRROR_URL / MISE_GO_DOWNLOAD_MIRROR /
            MISE_URL_REPLACEMENTS / RUSTUP_DIST_SERVER / RUSTUP_UPDATE_ROOT
```

- 本应用自己的下载（mise 本体、连通性探测）走 `network::proxy_url()`，不依赖进程环境里的代理。
- `ProxyMode::None` 会 `env_remove` 代理变量，避免「用户关掉了代理、curl 却仍从环境里捡到一个坏代理」。
- mise 本体：`mise.jdx.dev/VERSION` → `SHASUMS256.txt` → zip；失败回退 GitHub Release。两条通道都校验 SHA-256。
- 工具镜像的能力差异写在 `network::TOOL_SPECS`，界面只渲染这张表，不另写一份规则。

## mise 是契约，不是库

不对接 mise 的内部 Rust API（不稳定、与版本耦合），只调用 CLI：

- 人类表格输出不解析；优先 `--json`。
- JSON 字段按“已知字段 + 容忍未知字段”解析；缺字段时降级，不崩溃。
- 启动时探测能力，不按版本号硬编码所有行为。
- 任何新命令先在 M1 用真实输出捕获夹具，再写类型。

已在本机 mise `2026.12.4 windows-x64` 验证的输出：

| 命令 | 用途 | 已知字段（节选） |
| --- | --- | --- |
| `mise doctor --json` | 安装/环境诊断 | `self_update_available`、`dirs`、`paths`、`activated`、`shims_on_path`、`build_info`、`config_files`、`toolset` |
| `mise ls --json` | 已安装/配置工具 | map: tool → `[{version, requested_version, install_path, source:{type,path}, installed, active}]` |
| `mise ls-remote <tool> --json` | 可安装版本 | `[{version, created_at}]` |
| `mise registry --json` | registry 搜索 | `[{short, backends[], bins[], description, aliases[]}]` |
| `mise config --json` | 配置文件与工具 | `[{path, tools[], override}]` |
| `mise settings --json` | 设置 | JSON object（可为空） |
| `mise outdated --json` | 可升级工具（需网络） | map: tool → `{name, requested, current, bump, latest, release_url, source}` |
| `mise ls --global --json` | 全局配置工具（M11） | 同 `ls --json`，只含全局配置请求 |
| `mise outdated --global --json` / `--bump --json` | 范围内 / 总体可升级（M11） | 同 `outdated --json`；`--bump` 的 `latest` 为总体最新 |
| `mise latest <tool>@<request>` | 解析版本线最新（M11） | 纯文本一行版本；无 JSON |
| `mise upgrade --global <tool>[@<request>]` | 范围内 / 指定版本线升级（M11，写操作） | 成功后读回配置确认 |
| `mise use --global --pin <tool>@<version>` | 保持精确锁定的升级（M11，写操作） | 写入完整版本字符串 |

M1 已捕获 `doctor` / `ls` / `ls-remote` / `registry` / `outdated` 夹具（`crates/mise-core/tests/fixtures/`，路径脱敏为 `C:\Users\dev`）；M11 新增的 `--global` / `latest` 命令契约由真实只读 live 测试与离线单测验证。

**发行版不是字段，是前缀**：`ls --json` 与 `ls-remote --json` 都没有 `edition`，发行版编码在版本字符串里（`cpython-3.12.0`、`temurin-21.0.1+12`、`graalvm-community-innovation-25.0.3`）。因此 `raw` 层保留 mise 原样字段，`model` 层增加**派生**字段 `edition`（`crates/mise-core/src/edition.rs`，规则见 ADR-0016）。派生字段不可直接反序列化，只能经 `raw` → `model` 转换产生。

仍需在 M1 补齐：

- 最低支持版本与能力探测（例如 `ls --json`、`ls-remote --json` 是否存在）；
- 更多错误输出（stderr）与退出码的稳定模式。

### JSON 分层与解析边界

```text
binary.rs   定位 mise、执行命令、判定输出可用性（含退出码容忍）
   │  raw JSON text
   ▼
raw.rs      只做反序列化：字段名与 mise 一致（snake_case）
   │  From<Raw*> 转换
   ▼
model.rs    只做输出：camelCase，交给 Tauri 命令与前端
   ▲
   │  parse.rs 负责组装 + 错误上下文；tests/fixtures.rs 对夹具断言
```

两条硬规则（ADR-0010）：

1. **反序列化结构不挂 `rename_all = "camelCase"`**。`mise ls --json` 输出 `requested_version`、`install_path`，一旦按 camelCase 解析，字段会静默变成 `None`，界面显示 `—` 而不报错。该缺陷在 2026-12-08 由单测捕获并修复。
2. **退出码不等于输出无效**。`mise doctor --json` 存在告警时可能以非零码退出，但 stdout 仍是完整 JSON。`binary::check_json_output` 只在「输出为空且失败」或「失败且不是合法 JSON」时报 `Command` 错误，其余情况把文本交给 `parse`，由契约层决定是否报 `Json` 错误。


### 能力模型

```rust
struct MiseCapabilities {
    version: String,
    has_doctor_json: bool,
    has_ls_json: bool,
    has_outdated_json: bool,
    has_ls_remote_json: bool,
    has_registry_json: bool,
    self_update_available: bool,
    install_method: InstallMethod,
    shell_activated: bool,
    shims_on_path: bool,
}
```

缺能力时隐藏对应操作或显示解释，不调用会失败的参数。

## mise 定位与安装方式

定位顺序（M1 已实现）：

1. 开发/测试环境变量 `MISE_UI_MISE_BIN`（仅调试用，不写入用户配置）。指向不存在的文件时**报错而不回退**，避免掩盖配置错误；
2. 当前进程 `PATH` 线性扫描：Windows 按 `PATHEXT` 依次尝试（缺省 `.EXE/.CMD/.BAT/.COM`），再尝试无扩展名；
3. 非 Windows 平台在 `PATH` 未命中后补查常规安装目录（macOS 的 Homebrew / MacPorts / `~/.local/bin`，Linux 的 Linuxbrew / `~/.local/bin`）——Finder/Dock 启动的 GUI 应用拿不到终端里的 Homebrew `PATH`，这是兜底而非覆盖用户自己的优先级；`find_program`（`brew` 等探测）同样适用；
4. 未实现：包管理器链接目录兜底（如 `%LOCALAPPDATA%\Microsoft\WinGet\Links`）；这类 shim 不在 PATH 时找不到 mise，需要后续补探测；
5. 未找到 → `Error::MiseNotFound`，UI 进入「安装 mise」引导。

安装方式判定前先解析可执行文件的符号链接：Intel 版 Homebrew 的 `/usr/local/bin/mise` 本身不含 Homebrew 标记，解析到 `/usr/local/Cellar/...` 后按路径即可判定为 Homebrew。

安装方式判定（目标优先级）：

1. `doctor.build_info` + `doctor.self_update_available`；
2. 可执行文件路径包含 `WinGet`、`scoop`、`Homebrew`、`Cellar` 等特征；
3. 包管理器查询（`winget list --id jdx.mise`、`scoop list`、`brew list`）；
4. 无法判断 → `Unknown`，只显示“由包管理器管理/手动更新”，不执行自更新。

**不要**用“有 `self-update` 子命令”推断可以自更新。实际 doctor 可能返回 `self_update_available: false`。

M1 当前实现只做了「路径关键字 + `self_update_available`」两步；包管理器查询与证据链属于 `M4-01`。因此界面在 `Unknown` 时只展示信息，不给更新命令。

## 命令矩阵

| 操作 | 命令（参数数组） | 说明 |
| --- | --- | --- |
| 诊断 | `mise doctor --json` | 只读；启动/刷新 |
| 已装工具 | `mise ls --json` | 只读；可带 `--installed` |
| 可升级（旧） | `mise outdated --json` | 只读；保留兼容，新界面用 M11 服务 |
| 更新检查（M11） | `mise outdated --global [--bump] --json`、`mise latest <tool>@<line>` | 只读；启动后台或手动触发，见下节 |
| 可用版本 | `mise ls-remote <tool> --json` | 只读；按需加载，不启动时全量拉 |
| registry | `mise registry --json` | 只读；缓存（建议 24h），搜索时懒加载 |
| 仅安装 | `mise install <tool>@<version>` | 不写配置；用于 scope=install |
| 安装并全局 | `mise use --global <tool>@<version>` | 写全局配置；需预检展示；版本线请求先 `mise install` 再 `use` |
| 卸载 | `mise uninstall <tool>@<version>` | 需要用户确认；不自动清理配置 |
| 升级工具（M11） | `mise upgrade --global <tool>[@<line>]` | 范围/版本线升级；必须经计划确认 |
| 自更新 | `mise self-update` | 仅在 `self_update_available` |
| WinGet 更新 | `winget upgrade --id jdx.mise -e` | 可能需要 UAC，由系统处理 |
| Scoop 更新 | `scoop update mise` | 需要 scoop 在 PATH |
| Homebrew 更新 | `brew upgrade mise` | macOS/Linux |

执行约定：

- 使用 `Command::new(binary).args([...])`，禁止 `cmd /c` / `sh -c` 拼接。
- 设置 `stdin(null)`；非交互命令不得等待输入。
- `NO_COLOR=1`、关闭分页/进度动画（以实际支持的环境变量为准，M1 验证）。
- 工作目录显式传入；默认用户 home，项目页才用项目根。
- 捕获 stdout/stderr/exit code；日志按行推送，保留最后 N 行。
- 超时仅用于只读探测；安装不设硬超时，由用户取消。

## 进程与进度

```text
UI 点击安装
  → Rust preflight（读 ls + 目标清单）
  → 逐项 spawn（先串行，保证归属清晰）
  → stdout/stderr reader → line buffer → event
  → 退出码 → 单工具结果
  → 全部完成/取消 → 汇总
```

事件建议：

- `mise://detect`：检测结果
- `install://planned`：预检计划
- `install://log`：`{ itemId, stream, line }`
- `install://item`：`{ itemId, status, exitCode }`
- `install://done`：汇总

取消：

- Windows 使用 Job Object 或 `taskkill /T /F` 终止子进程树；
- Unix 发送进程组信号；
- 取消后保留已成功的版本，清单标记未执行项；
- 不把“取消”误报为失败。

并发：

- v0.1 串行，便于日志归属与资源控制；
- 后续可提供“并行安装（实验）”，默认关闭。

## 预检与状态分类

输入：`mise ls --json` 快照 + 清单项。**只计算与展示，不执行任何 mise 命令**（ADR-0017）。

```text
同工具 + 同版本字符串 + 同发行版 + 有 install_path
  → reuse
同版本字符串存在但没有 install_path（配置里请求过、未下载）
  → new
该工具在本机没有任何已下载版本
  → new
同核心版本但发行版不符或缺失（含清单项没有发行版信息）
  → verify（绝不判为 reuse）
目标版本低于已装最高版本
  → verify（版本回退需确认）
未指定版本（交给 mise 解析 latest）且有已装版本
  → verify
其余「已有旧版本、目标不同」
  → upgrade
```

实现与契约：

- `crates/mise-core/src/preflight.rs`：`classify(&Basket, &[ToolInstall]) -> PreflightReport`，纯函数、无 IO；
- `PreflightKind = reuse | new | upgrade | verify`，`PreflightReason` 携带原因码（`alreadyInstalled` / `toolNotInstalled` / `presentButNotDownloaded` / `otherVersionInstalled` / `versionRegression` / `editionDiffers` / `editionUnknown` / `versionUnspecified`），中文文案在前端组；
- 每个结果带 `installedVersions`（同工具已下载版本，新到旧）、`relatedVersion`（与判定直接相关的版本）与 `command`（`mise use --global <spec>` / `mise install <spec>`，仅预览）；
- 版本比较只看数字核心（`edition::version_part` + 前导 `数字(.数字)*`，裁尾零）；无法解析时按「不同版本」处理，不排序。
- Tauri 命令 `preflight_basket(basket, tools)`：快照由前端传入，命令不调用 mise、不联网、不写文件；快照过期由用户的「重新检测」刷新。
- 执行前必须重新预检：`command` 只是预览文本，M2-04 不得直接把它当执行计划。

安装后重新执行 `ls --json` 刷新，不靠命令输出猜测最终状态。

## 配置写入

- 优先通过 `mise use` 写配置，不手写 TOML。
- 范围只允许：
  - `global`：全局 config（路径来自 `doctor.dirs.config`）；
  - `install`：不写配置。
- 项目写入不在 v0.1；项目页只读。
- 写入前展示目标路径与当前值；写入后读取回显。
- 不在用户未确认时修改 shell profile；`mise activate` 只展示/引导。
- 配置文件备份作为 M5 增强项；不能替代预检。

## 清单草稿（M2-01）

本应用只写两处自有文件，都与 mise 配置无关：`basket.json`（清单草稿）与 `ui-state.json`（首启标记，见下节）。两者都不执行任何 mise 命令，也不触碰 `mise.toml`。

```text
前端（乐观推演，规则与 Rust 一致）
   │  load_basket / save_basket（IPC）
   ▼
src-tauri  解析 app_data_dir → basket.json；错误转成结构化 { path, kind, message }
   ▼
mise-core::basket  判重键、归一、原子写入（tmp + rename）、损坏报错
```

约定（ADR-0012 / ADR-0014）：

- 路径：`AppPaths::basket()`，即应用数据根下的 `config/basket.json`（见「数据边界」）；核心层不猜目录，路径随结果返回并展示在界面上。
- 读取：文件不存在 → 空清单；JSON 损坏 → 返回 `kind: "corrupt"`，**保留原文件**；界面进入 blocked 态并停用全部写入入口，直到用户「重新读取」成功。
- 写入：前端即时更新 → 保存串行化（按点击顺序）→ 成功后以 Rust 回传的归一结果覆盖本地状态；失败则回读磁盘，磁盘是唯一事实。
- 读取时机：只在应用加载时读取；外部修改需重新读取或重启。
- 前端不得直接读写文件；草稿路径不作为参数暴露给前端，避免任意路径写入。

## 首启引导与界面状态（M2-06）

首启要判两件互不替代的事：**用户有没有看过引导**（界面状态）与**本机有没有 mise**（检测结果）。前者只决定浮层是否出现，后者决定给「引导装 mise」还是「直接挑工具」（ADR-0020）。

```text
启动
   │  load_ui_state（IPC）→ app_data_dir/ui-state.json
   ▼
onboardingDone = false → 浮层（检测 → 挑选 → 完成）
       检测：detect_mise 的结果决定分支；未装时按平台给命令（只展示/复制，不执行）
       挑选：list_registry（mise registry --json）→ 过滤 → 加入清单（version = null）
   │  mark_onboarding_done（IPC，原子写入）
   ▼
深链不变：detect_mise 失败（MiseNotFound）始终显示完整引导，与标记无关
```

约定：

- `ui_state.rs` 与 `basket.rs` 共用同一套写入纪律（父目录按需创建、tmp + rename、`schemaVersion`），但**失败语义不同**：草稿损坏必须阻塞写入；首启标记损坏只回传 `recovered = true` 并按首次启动处理，读取阶段不改文件。
- 状态文件不含任何用户数据，只有 `onboardingDone`；删除它等价于「再看一次引导」，不需要迁移逻辑。
- `list_registry` 是只读命令，但输出上千条且可能首次联网，只在用户进入挑选步骤时调用一次；过滤在前端纯函数里做（`registryMatches`），便于单测。
- 首启加入清单的项带 `sources: ["onboarding"]`、`version: null`；具体版本/发行版仍走工具详情，不在首启里复制一套版本选择逻辑。
- 界面用 `.app[data-onboarding-state]`（`loading` / `detect` / `pick` / `done` / `hidden`）暴露判定进度：异步读取必须先区分「还在读」与「确认不显示」，否则验收脚本与用户都可能误判。

## mise 自身的安装与更新（M4-02 / M4-03）

「怎么把 mise 装上」与「怎么把 mise 升上去」共用一套计划语义（ADR-0006 / ADR-0029）：

```text
plan_mise_install(platform)            plan_mise_update()
  Probe::current()                       detect_mise()（只读）
  → winget 在 PATH?                      → install_method（kind）+ self_update_available
  → LifecyclePlan                        → Probe::current()
     action / strategy / program          → LifecyclePlan（按 kind 分派）
     args[] / display / available
     effects / elevation / rollback
     risks / doc_url / blocked_reason

execute_lifecycle(action, platform, confirmed)   cancel_lifecycle()
  命令层重新出计划（不信任前端命令）              runner.cancel() → taskkill /T /F
  → execute(plan, confirmed, runner)
     未确认 / 手动策略 / 程序已消失 → InvalidArgument（零执行）
     → run_streaming(...) → 重新 detect_mise()
     → LifecycleOutcome { status, exit_code, stdout, stderr, duration_ms,
                          detected, version_before, version_after }
```

约束：

- **探测决定给不给命令**：`winget` / `scoop` / `brew` 不在 PATH 时 `display` 为空、`available = false`，
  界面只有文档链接与手动说明，没有执行按钮。`unknown` 安装方式同理（不给命令）。
- **只动 mise**：不升级用户工具、不写 `config.toml`；工具升级仍在清单里走预检 + 计划。
- **执行后必须复检**：安装后 `detected = false` 是正常现象（WinGet 写的是用户 PATH 注册表，
  当前进程不刷新），界面写「重启应用或新开终端」，不写「安装成功」。
- **安装入口只在缺失态出现**：首启检测步骤与缺失态卡片；已装 mise 时诊断页只有更新卡片（ADR-0020）。
- **按需探测**：计划与探测都由用户点击触发，不在启动或页面加载时运行。
- **不执行远程脚本**：Linux 的 `curl … | sh` 只作可复制文本；Windows 上会真实执行的只有 WinGet 命令与一键安装（见下节）。

## mise 一键安装（M6-03）

没有 mise 时的推荐路径不再依赖包管理器：从 GitHub 官方 release 取 zip，自己校验、自己解压、自己写用户级 PATH（ADR-0034）。

```text
plan_mise_download()                    install_mise_from_github(confirmed)
  GET api.github.com/releases/latest      plan_mise_download()
  → 选 windows-{arch}.zip                 → 目标已存在 mise.exe → 拒绝（不覆盖）
  → MiseDownloadPlan                      → 下载（reqwest；失败回退 curl.exe）
     version / url / bytes / sha256         → 边下边算 SHA-256，比对 GitHub digest
     target_dir / path_entry / available    → 只解压 mise.exe 与 mise-shim.exe
                                            → 追加用户级 PATH（HKCU\Environment）
                                            → 事件 mise-install://progress
```

约束：

- **写入范围固定**：只写 `%LOCALAPPDATA%\mise\bin` 与当前用户的 PATH；不写系统 PATH、不请求提权、不碰 `config.toml`。
- **不覆盖已有安装**：目标目录已有 `mise.exe` 时直接拒绝并说明原因，避免与包管理器托管的 mise 冲突。
- **校验是硬门槛**：SHA-256 与 release `digest` 不一致即失败，不落盘解压。
- **两条传输通道**：reqwest 优先；实测经代理时它在拿到响应头前会被断连，故回退系统 `curl.exe`，但校验逻辑与写盘逻辑复用同一份。
- **唯一新增的外网出站**：除 mise 子命令与 updater 端点外，这是应用自己发起网络请求的第二个位置；目标域名固定为 `api.github.com` 与 release 下载域名，不支持自定义源。

## 安装执行（M2-04 阶段 A）

单项安装分两步，**计划不写、执行才写**（ADR-0018）：

```text
plan_install(item)                    install_item(item, confirmed)
  读 doctor + ls（只读）                 重新读 ls 并重算预检
  → InstallPlan                          → 需确认且未确认 → InvalidArgument
     args: ["use","--global","m@1"]      → Command::new(mise).args(args).stdin(null)
     display / writes_config             → InstallOutcome { status, exit_code, stdout, stderr, duration_ms }
     target_config / requires_confirmation
```

约束：

- **参数数组**，不经 shell；`NO_COLOR=1`；输出截断保留尾部（40 行 / 8000 字符），流式日志与取消属 M2-05。
- **失败不是错误**：非零退出码作为结果回传（含 `stderr` 尾部），只有无法启动进程才是 `Err`。
- **规格单一来源**：`preflight::spec` 同时供预检预览与执行参数，界面不另拼字符串。
- **装后刷新**：界面重新 `detect_mise` + `list_tools`，徽标从「新装/升级」变「复用」才算闭环。
- 批量安装、进度事件、取消（`taskkill /T /F` 或进程组信号）不在本阶段。

## 批量安装与进度（M2-05）

「统一安装」= 逐项复用 M2-04 的计划，串行执行，事件推送（ADR-0019）：

```text
plan_batch(items)            start_batch(items, confirmed)          cancel_batch()
  读 doctor + ls（只读）        读快照 → 逐项 InstallPlan             runner.cancel()
  → BatchPlan                  → 线程串行执行                       → 置位 + taskkill /T /F
     plans / summary            → 逐行读 stdout+stderr                （终止进程树）
     downloads / 需确认数        → emit install://batch
     config_writes                 started / line / finished / done
```

事件 → 界面状态由前端纯函数 `applyBatchEvent` 完成（可单测），阶段固定：`started` → `line*` → `finished`，整批以 `done` 结束；无法开始时只发 `failed`。

约束：

- **串行**：一次一个 `mise` 进程；并行属未来实验项，默认关闭。
- **取消不是失败**：当前项 `cancelled`、剩余项 `skipped`；`failed` 只统计非零退出（ADR-0019）。
- **进程树**：Windows `taskkill /T /F /PID`；只杀父进程会留下下载孤儿（实测）。
- **输出上限**：单行 ≤ 2000 字符、按 `\r` 拆行、每流尾 60 行；前端日志环 300 行。
- **一批一锁**：`BatchRunner` 互斥，避免两个 mise 同时写配置。
- **需确认整批确认**：批内含 `verify` 项时，整批必须显式确认。
- **远端查询超时**：`ls-remote` 30s 上限，超时终止并报 `Error::Timeout`；界面取消入口尚未提供。

当前阶段边界：M2-01~M2-06、M3、M4、M5-01、M6 与 M11 均已接入；托盘、并行安装、远端查询取消不在 v0.1 范围。

## 工具更新与一键升级（M11 / ADR-0052~0056）

```text
启动/手动触发 check_tool_updates()（后端可注入，离线用 JSON 夹具单测）
  ├─ mise ls --global --json                     （20s 超时，stream::run_collect）
  ├─ mise outdated --global --json               （范围内升级，45s 超时）
  ├─ 精确 pin：规则表 → line_request → mise latest <tool>@<line>（单次 30s、总计 60s 预算）
  ├─ 版本线请求：line_from_request 得当前线（Python 特判：cpython 无前缀、pypy 用 edition）
  └─ 精确 pin + 版本线：mise outdated --global --bump --json（最新总体版本 → 新版本线候选）
  ▼
UpdateReport { items[], lineCandidates[], warnings[] }
  ├─ items：默认升级项（range / exact 同线）         policy = latest | line | channel | exact
  ├─ lineCandidates：跨版本线候选（默认不选中）      currentLine / targetLine / target
  └─ warnings：单个版本线解析失败、提前取消或 latest 总预算耗尽等非致命提示

UpgradeDialog → plan_upgrade(selections)（只读；占用升级槽位，可取消）
  → UpgradePlan.items { current, target, requested, nextRequest, args[], display,
                        writesConfig, targetConfig }
  → 确认 → start_upgrade(selections, confirmed)（RAII 租约保证正常/panic 都释放槽位）
      → run_upgrade 重新生成计划并校验 expectedTarget/current 未过期、目标确实更新
      → 写配置项执行前备份到 state/upgrade-backups/；失败/取消恢复原配置
      → 串行 stream + 事件 upgrade://batch（started / line* / finished / done / failed）
        done 携带 configReports（written / restored / restoreFailed / notBackedUp）
      → 历史 event_for_upgrade（kind = upgrade，version = 目标版本）
      → 完成刷新工具快照并重新检查更新
```

版本线规则表（`updates::line_depth`，没有条目就保持精确锁定）：

| 粒度 | 工具 | 例子 |
| --- | --- | --- |
| major | node / nodejs / java / dotnet | `24.21.0 → 24`、`temurin-25.0.4+101.0.LTS → temurin-25`、`8.0.428 → 8` |
| major.minor | maven / gradle / python / rust / bun / pnpm / ruby / php | `3.9.16 → 3.9`、`cpython-3.12.16 → 3.12`（无 `cpython-` 前缀）、`pypy3.12-8.1.1 → pypy3.12`、`1.85.1 → 1.85` |
| 无规则 | 其他（含 `github:*`、Go） | 不生成版本线，保持精确锁定 |

命令映射（**执行路径不使用 `--bump`**）：

| 选择 | 命令 | 配置 |
| --- | --- | --- |
| 范围/通道内升级 | `mise upgrade --global <tool>` | 不改 |
| 精确 pin → 保持锁定（默认） | `mise use --global --pin <tool>@<target>` | 写全新精确版本 |
| 精确 pin → 跟随版本线（显式选择） | `mise upgrade --global <tool>@<line>` | 改为版本线请求 |
| 跨版本线候选（需勾选） | `mise upgrade --global <tool>@<new-line>` | 改为新版本线请求 |

安装侧联动：工具详情加载远端版本时 Rust 填充 `RemoteVersion.lineRequest`。具体版本行默认精确锁定（「锁定此版本」），有规则时另给「跟随 X 线」；LTS 视图每行是版本线，主操作为「跟随 X 线」、次操作为「锁定此版本」。`InstallPlan.prepare_args` 在全局版本线安装时先跑 `mise install <spec>`（避免 `mise use tool@24` 复用旧补丁），再跑 `mise use --global <spec>`。预检对版本线请求使用独立 `PreflightReason::versionLine`，不把它当作精确版本比较；`InstallPlan.config_note` 在「设为默认」会把版本线请求改成精确版本时给出提醒。

`config/updates.json` 控制启动检查开关（默认开启）并保存 `ignoredUpdates`（ADR-0056）：每条记录 `{ tool, kind: "item" | "line", target, targetLine }`，只隐藏匹配当前目标的提示，目标变化后自动恢复提醒。`ignore_tool_updates` / `clear_ignored_tool_updates` 负责原子读写；`save_update_settings` 保存启动开关时保留磁盘上的忽略列表。前端用纯函数 `filterUpdateReport` / `applyIgnoredUpdates` 过滤检查结果，用 `scopeUpdateReport` 把单工具入口收窄到该工具 / 该版本线；主提醒只统计 `items`，`lineCandidates` 作为次要提示折叠展示。

`check_tool_updates` 只读且异步放入 blocking 线程池。启动失败静默降级：`UpdateState.error` 保留 trigger，概览与已安装页只展示 `manual` 触发错误，诊断页始终显示结果/错误并允许重试。只检查全局配置中的已安装工具；项目配置、环境变量、未安装项不参与。`plan_upgrade` 与 `start_upgrade` 共用同一升级槽位（`UpgradeRunner` + RAII 租约），规划可取消；取消与超时经 `Runner` 终止子进程树，`run_collect` 并行排空 stdout/stderr。执行写配置项的备份/恢复报告随 `done` 事件返回界面。

## 安全模型

| 风险 | 措施 |
| --- | --- |
| 命令注入 | 参数数组；工具名/版本白名单校验；不使用 shell |
| 任意文件写入 | 固定范围；路径 canonicalize；禁止 `..` 逃逸 |
| 提权 | 不主动 `sudo`/管理员；包管理器需要时由系统弹窗 |
| 远程内容 | CSP；不加载远程脚本；registry 数据只展示 |
| 网络请求 | mise 子命令（`outdated`/`latest`/`ls-remote`/`registry`）、一键安装（`api.github.com` + release 下载）、updater 端点；工具更新启动检查由 `config/updates.json` 开关控制（默认开启，ADR-0052），其余由用户显式触发；域名固定、不可配置；不引入遥测与自建上报（ADR-0011 / ADR-0034） |
| 更新劫持 | Tauri updater 公钥验签；HTTPS；发布工件签名 |
| 日志泄露 | 默认本地；导出前提示；不自动上传 |
| 恶意 mise 配置 | 只读解析；不自动执行 task；安装前展示来源 |
| 供应链 | 锁定依赖；Dependabot；发布构建可复现；签名密钥隔离 |

路径校验：

```text
canonical(path) starts_with(canonical(allowed_root))
```

`allowed_root` 为 mise 数据/配置目录或用户显式选择的项目根；不使用字符串前缀判断（防 `C:\foo` vs `C:\foobar`）。

## 平台策略

- **Windows 10/11 x64 优先**：WebView2、NSIS（按用户安装，不提权）、路径大小写不敏感、UAC。
- Windows 路径可能含空格/中文；所有路径用 `PathBuf`，不拼字符串。
- **macOS**：后续支持 arm64/x64；签名与 notarization 是发布门槛。
- **Linux**：后续支持 AppImage/deb；依赖 WebKitGTK；shell 检测更复杂。
- 不假设 Unix shell；`doctor.shell.name` 可能为 `(unknown)`（本机实测），需提供手动选择。

## 性能

- 启动跑 1 次 `doctor --json` 与 `ls --json`；工具更新检查在首屏就绪后后台运行一次（受 `updates.json` 开关控制，45s/30s 子命令超时，ADR-0052）；其余 `outdated` 只在手动触发时运行。
- registry 全量约数 MB，禁止启动时加载；搜索时懒加载并缓存。
- `ls-remote` 按工具/版本弹窗加载，缓存短期结果。
- 前端不轮询；后端事件推送；窗口隐藏时暂停刷新。
- 安装日志环形缓冲（例如 2000 行），避免无限内存。

## 目录规划（M1 落地，M2 收尾调整前端分层）

```text
apps/
  desktop/                 React + TS + Vite
    src/App.tsx            应用外壳：取数、跨页状态编排、页面切换（不定义页面内部状态）
    src/appTypes.ts        跨页视图类型（View / LoadState / 清单与预检状态）与导航元数据
    src/ErrorBoundary.tsx  渲染错误边界；异常降级为卡片，只写本机控制台
    src/api.ts             命令封装与 DTO（invoke 的唯一边界）
    src/viewModel.ts       纯函数视图模型（文案、过滤、reducer），可单测
    src/pages/             页面：只接 props，不取数（概览 / 工具 / 诊断）
    src/features/          有业务含义的功能组件（onboarding / tools / basket / install）
    src/components/        无业务语义的通用组件（加载、浏览器预览、缺 mise、错误卡片）
    src/ui/                设计令牌与组件层（tokens/base/components，见设计系统）
    src/styles.css         应用外壳：导入 ui/ 并定义侧栏、顶栏、内容区
    src-tauri/             Tauri 壳、命令层、图标、配置
crates/
  mise-core/               CLI 契约、进程、预检、安装、生命周期
    src/lib.rs             public API + Error
    src/binary.rs          定位、执行、退出码判定
    src/raw.rs             mise JSON 反序列化（snake_case）
    src/model.rs           输出模型（camelCase）
    src/parse.rs           JSON → 模型 + 诊断字段组装
    src/edition.rs         发行版前缀解析（ADR-0016）
    src/updates.rs         版本线规则、更新检查、升级计划/执行（M11）
    src/update_settings.rs 启动检查开关与忽略记录（config/updates.json）
    src/basket.rs          清单模型、判重、归一、草稿原子读写
    src/preflight.rs       预检分类（纯函数）
    src/install.rs         单项计划与执行
    src/stream.rs          流式执行、取消、超时
    src/batch.rs           串行队列与事件
    src/ui_state.rs        首启标记
    src/presets.rs         推荐组合校验
    src/presets.json       内置组合数据
    src/project.rs         项目配置解析与四态
    src/install_method.rs  安装方式证据链
    src/shell_integration.rs  shell 四态
    src/lifecycle.rs       mise 自身安装/更新
    src/mise_install.rs    一键安装（GitHub zip + SHA-256 + PATH）
    src/history.rs         操作历史（SQLite）
    tests/fixtures.rs      夹具契约测试
    tests/fixtures/        脱敏后的真实输出
    tests/live.rs          真实 mise 验证（默认 #[ignore]）
docs/
  design/                  原型与截图
tools/                     校验脚本
.github/                   CI/模板
```

原型（`docs/design/src`）保持独立，不参与 Tauri 构建，也不参与产品样式；正式 UI 继承原型的布局与信息架构，视觉基线由设计系统决定（ADR-0015）。

前端分层的判定标准只有一条：**新增文件放哪里，取决于它是否需要取数**。需要取数与跨页状态编排的只有 `App.tsx`；页面只接收 props；有业务含义的交互放 `features/`；纯展示放 `components/`。多会话并行时的文件归属与验证约定见 [notes/PARALLEL-WORK.md](notes/PARALLEL-WORK.md)（ADR-0021）。

## 样式分层

界面样式分四层，单向依赖，禁止越层：

```text
ui/tokens.css      令牌：颜色 / 字阶 / 间距 / 圆角 / 阴影（明暗两套，唯一事实源）
ui/base.css        元素基线：重置、排版、焦点环、滚动条
ui/components.css  组件：按钮 / 徽章 / 卡片 / 表格 / 输入 / 分段 / 抽屉 / 提示
styles.css         外壳：侧栏 / 顶栏 / 内容区 / 页面标题，仅导入上述三层
```

- 页面组件（`App.tsx` 内的各个 Page）不拥有独立样式，只能用组件类与工具类组合。
- 颜色只能出现在 `tokens.css`；其余文件使用 `var(--token)`，由 `tools/check-design.mjs` 强制。
- 字号下限 12px，同样由脚本强制；这是为了避免回到「9px 微缩界面」。
- `docs/design/styleguide.html` 由同一批 CSS 生成，改样式不重建会 CI 失败，因此文档与实现不会分叉。

## 测试策略

- **契约夹具**：`tests/fixtures/` 存放本机 mise 2026.12.4 的真实 `doctor/ls/outdated/ls-remote/registry` JSON，路径统一脱敏为 `C:\Users\dev`。`cargo test -p mise-core` 默认运行，不依赖本机 mise。
- **真实环境验证**：`cargo test -p mise-core --test live -- --ignored` 需要本机有 mise；断言 `install_path` 等字段在真实输出中非空，防止契约再次被改坏。
- **错误夹具**：mise 不存在、命令非零退出、JSON 截断、旧版本缺字段、含 BOM/CRLF。
- **预检单测**：reuse/new/upgrade、发行版未知、重复清单项、大小写路径。
- **进程测试**：参数数组、取消、stderr、退出码；Windows CI 上可用假 `mise` 脚本。
- **前端逻辑**：`apps/desktop/src/viewModel.test.ts` 用 Node 内置 `node:test` + `--experimental-strip-types` 直接跑 TS，覆盖安装方式文案、shell 摘要、告警截断、工具扁平化与过滤，以及清单判重/范围/排序/摘要（`pnpm test:ui`）。
- **设计约束**：`node tools/check-design.mjs` 校验令牌唯一源、明暗令牌成对、颜色字面量、字号下限、`!important` 与样式指南同步。
- **前端集成**：`tools/check-desktop.mjs` 通过 CDP 断言真实页面的文案、表格列、更新检查与清单流程（加入 → 切范围 → 刷新后仍在 → 移除）；`--keep-basket` 与 `--expect-item <spec>` 用于重启应用后验证草稿恢复。需要 DOM 级组件测试时再引入 Vitest + Testing Library。
- **桌面壳验证**：必须用 `pnpm tauri dev --config .mise-ui/tauri.cdp.conf.json` 传 `additionalBrowserArgs`（`--remote-debugging-port` + `--no-sandbox --disable-gpu`）；只用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 会导致 WebView2 创建失败（0x80004005）。随后用 `tools/check-desktop.mjs` 断言真实页面文案、表格列与控制台错误数。
- **发布前**：Windows 真机安装、检测已有 mise、安装一个工具、升级 mise（按安装方式）。

## 未决问题

- Rust core 是否拆成可发布的 crate；当前先内部 crate。
- Tauri updater 的发布通道（stable/beta）与签名密钥托管。
- 包管理器检测的优先级在 Windows 上是否要覆盖 Volta/asdf 等“非 mise”工具链。

已决定：操作历史用本机 SQLite（ADR-0030，已实现）；清单草稿用本地 JSON（ADR-0012）。
