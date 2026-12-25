# mise-ui

[![CI](https://github.com/emoyoung/mise-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/emoyoung/mise-ui/actions/workflows/ci.yml)
[![Release](https://github.com/emoyoung/mise-ui/actions/workflows/release.yml/badge.svg)](https://github.com/emoyoung/mise-ui/actions/workflows/release.yml)

> **mise 的非官方桌面界面。** 把「检测 mise、挑工具、选版本、统一安装、排查环境」从命令行搬到一个可审阅的图形流程里。
>
> 当前正式版本 **v0.2.0**，Windows / macOS / Linux 三平台可用（未签名，见下方说明）。英文摘要：[README.en.md](README.en.md)。

mise 本身很好用，但它的日常操作分散在 `mise ls`、`mise use`、`mise install`、`mise doctor`、`mise outdated` 之间。mise-ui 不替代 mise，也不改它的行为：它读 mise 的 JSON 输出，把结果变成可读的状态与可确认的计划，再把用户的选择翻译成 mise 命令。

![mise-ui 概览](docs/design/app-overview.png)

## 下载

从 [Releases](https://github.com/emoyoung/mise-ui/releases/latest) 下载对应平台：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows 10/11 x64 | `mise-ui_0.2.0_x64-setup.exe` | NSIS 按用户安装，无需管理员 |
| macOS Apple Silicon | `mise-ui_0.2.0_aarch64.dmg` | arm64 |
| macOS Intel | `mise-ui_0.2.0_x64.dmg` | x86_64 |
| Linux x64 | `.AppImage` / `.deb` | AppImage 免安装 |

### 未签名：首次打开需要你确认

v0.2.0 没有购买代码签名证书，三个平台都会提示来源不明。**风险由你判断**；确认方式：

- **Windows**：SmartScreen 提示 →「更多信息」→「仍要运行」。
- **macOS**：右键应用 →「打开」；或 `xattr -cr /Applications/mise-ui.app`。
- **Linux**：`chmod +x mise-ui_0.2.0_*.AppImage` 后运行。

应用只读写用户级目录与用户环境变量，不默认提权、不执行远程脚本；所有写入动作先展示计划、再执行。

## 主要功能

### 1. 检测与安装 mise

- 首次启动检测：版本、安装方式（独立 / WinGet / Scoop / Homebrew）、数据目录、shell 与 shims 状态。
- 已装 mise 时不出现安装入口，避免重复安装；只显示状态与下一步。
- 没有 mise 时可一键安装：官方 zip、校验 SHA-256、解压、写用户级 PATH。
- 安装时可自定义安装根：`D:\mise` 会派生本体 `D:\mise\mise`、工具 `D:\mise\mise-data`、配置 `D:\mise\mise-config`；默认不接管 mise 原生位置。
- 安装成功自动同步用户环境（PATH、`MISE_DATA_DIR`、`MISE_CONFIG_DIR`），新开终端即可看到同一份数据。

### 2. 浏览与安装工具

![浏览工具](docs/design/app-tools.png)

- 按分类浏览或搜索全部工具；版本、发行版、是否已安装都在选择前可见。
- 每个工具可以选择「设为默认」或「仅安装」，两者共用同一条计划确认路径。
- 选择可以先加入**安装清单**，最后统一预检、执行、取消；也可以直接装单个。
- 预检会统计复用 / 新装 / 升级 / 需确认数量，再执行。
- 执行过程串行、有日志、有进度：按项的总进度 + 当前项的字节进度与速度；进度行原地替换，不会刷屏。
- 成功后自动从清单移除对应项；失败、取消与未执行项保留，可一键重试失败项。

![安装清单](docs/design/app-basket.png)

### 3. 版本与默认版本

- 按工具查看本机版本、来源与发行版；切换全局默认版本。
- 卸载版本前展示影响；有配置声明时提示会改动哪一份配置。
- 同一工具多个版本都设为默认时只提示、不拦截——执行是串行的，最后一项生效。

### 4. 工具更新与一键升级

- 启动后后台检查全局已安装工具的可升级项（可在设置页关闭），也可在已安装页或诊断页手动检查。
- 目标版本直接可见；小版本 / 同线升级是主提醒，跨版本线（如 Maven 3.9 → 3.10、Node 24 → 26）是可选次级提示，默认折叠且默认不选。
- 点击单个工具的升级入口只显示该工具对应指引；先看只读计划（命令、目标版本、配置变化、目标文件与下载源），确认后执行，可取消。
- 精确锁定默认保持锁定（`mise use --global --pin`），也可显式选择升级后跟随版本线；升级结果写入操作历史。
- 升级提示可忽略当前目标版本，出现更新目标后自动重新提醒；设置页可查看已忽略条目并恢复提醒。
- 升级写配置前自动备份，失败或取消后恢复原文件并报告结果。

### 5. 诊断与环境

![诊断](docs/design/app-diagnostics.png)

- 五段结构：需要处理 → 环境 → 更新 → 工具版本 → 操作历史。
- `mise doctor` 的告警与 shell 集成分开呈现；shims 不在 PATH、shell 未激活都有具体修复入口。
- 一键把 shims 加入用户 PATH（只写 HKCU，不改系统 PATH），写入后广播环境变更。
- mise 本体更新与应用自身更新分开：前者按安装方式调用对应包管理器，后者检查 / 下载 / 安装三分离。

### 6. 项目与组合

- 项目页只读扫描 `mise.toml` / `.tool-versions`，对照本机激活版本，给可复制命令。
- 组合模板是起点不是套餐：可增删、改版本、只装其中一项，不要求全部安装。

### 7. 本地记录与设置

- 操作历史写在本地 SQLite（`%APPDATA%\dev.miseui.app\state\history.sqlite3`），可导出 JSON，不上传。
- 设置里管理应用数据目录、mise 本体 / 工具 / 配置三个位置、代理与下载源、按工具覆盖。
- 主题跟随系统，可手动切浅色 / 深色。

## 产品原则

1. **工具优先，预设后置。** 先检测 mise，再挑单个工具；不强迫先选一套环境。
2. **先检测，再执行。** 不重复安装 mise；不静默修改配置；安装前展示计划。
3. **一个安装清单。** 所有选择集中在一处调整与安装，日志、取消、重试也在同一处。
4. **按安装方式升级。** mise 被包管理器托管时调用对应包管理器，不展示无效的自更新按钮。
5. **默认不接管。** 只有用户显式设置的位置才写环境变量；默认路径不固化进配置。
6. **跨平台，Windows 优先。** Windows 垂直切片最先做扎实，macOS / Linux 走同一套构建与发布流程。

## 技术方向

- **桌面壳**：Tauri 2（Rust + 系统 WebView），安装包小，直接使用原生进程与文件系统。
- **界面**：React + TypeScript + Vite；自建令牌层与组件层（`apps/desktop/src/ui/`），不引入重型 UI 框架。
- **设计**：骨架取自 Magpie，视觉规则取自 shadcn/ui；颜色与尺寸只在 `tokens.css` 定义，规则见 [设计系统](docs/design/DESIGN-SYSTEM.md)。
- **核心边界**：Rust crate 负责进程、文件系统、包管理器检测、配置写入；前端只负责交互与呈现。
- **mise 集成**：把 mise CLI 当作稳定契约，消费 `doctor --json`、`ls --json`、`outdated --json`、`ls-remote --json`。
- **安全**：参数数组调用，不拼 shell 字符串；危险操作展示计划；不默认提权；不静默写配置；无遥测。

更多见 [架构说明](docs/ARCHITECTURE.md) 与 [决策记录](docs/DECISIONS.md)。

## 本地开发

前置：

- Node.js 22+ 与 pnpm（`packageManager: pnpm@12.7.0`）；
- Rust stable（仓库用 mise 管理：`mise use -g rust@stable`）；
- Windows：WebView2 + MSVC Build Tools / Windows SDK（Tauri 与 SQLite 共用这套 C 工具链）；
- Linux：`libwebkit2gtk-4.1-dev`、`libappindicator3-dev`、`librsvg2-dev`、`patchelf`。

```bash
pnpm install
pnpm dev                     # 只起前端（mock 数据，不调用真实 mise）
pnpm tauri dev               # 起完整桌面应用（调用真实 mise）
pnpm test:ui                 # 前端纯函数测试
pnpm test:core               # Rust 核心测试
pnpm check:plan              # 预览本分支 PR 会跑的作业
pnpm check                   # 按变更范围验证，含工作区的新文件
pnpm check:all               # 本机全量检查，含 Rust 与桌面壳
```

发布：

```bash
git tag v0.2.0
git push origin v0.2.0       # 触发三平台构建与 Release（.github/workflows/release.yml）
```

## 验证基线（v0.2.0）

- `pnpm test:ui` 161 项通过；
- `cargo test -p mise-core` 274 项通过（7 项 live 测试需真实 mise，默认忽略）；
- `cargo test -p mise-ui --lib` 1 项通过；
- `tsc`、`vite build`、`check-docs`、`check-design`、`check-prototype` 通过；
- 预览（浅色 / 深色）与真实 mise 的 Tauri 只读检查已实际打开核对工具更新、主次提示、单工具升级与忽略 / 恢复。

已知缺口：真实升级写入未在隔离环境实跑；NSIS 安装器交互、干净 Windows VM 与 macOS / Linux 实机验证尚未覆盖；三平台产物均未签名，自动更新真实端点未验证。

## 设计系统与原型

- **视觉基线**：[docs/design/DESIGN-SYSTEM.md](docs/design/DESIGN-SYSTEM.md)（规则）与 [styleguide.html](docs/design/styleguide.html)（可直接打开的组件与令牌参考）。样式指南由产品真实 CSS 构建生成，新界面从这里复制标记；`node tools/check-design.mjs` 校验约束。
- **流程原型**：[prototype.html](docs/design/prototype.html)，单文件 HTML、不依赖开发服务器，用于评审首次启动、清单、推荐组合等流程。原型中的检测、安装、升级均为示例数据，不会调用真实 mise；其视觉停留在 M0 版本，不作为界面基准。

构建两者：`node docs/design/build.mjs`。

## 文档地图

| 文档 | 用途 |
| --- | --- |
| [docs/STATUS.md](docs/STATUS.md) | 当前里程碑、已完成、下一步、验证记录 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 里程碑、任务编号、验收标准 |
| [docs/PRODUCT.md](docs/PRODUCT.md) | 用户、流程、预设与安装清单的准确含义 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 技术栈、模块边界、mise 契约、安全 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 已接受的架构与产品决策 |
| [docs/design/DESIGN-SYSTEM.md](docs/design/DESIGN-SYSTEM.md) | 设计令牌、排版、组件配方与新功能流程（强制） |
| [docs/RELEASING.md](docs/RELEASING.md) | 版本、发布、签名、更新与回滚 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 开发、提交、PR、评审与文档要求 |
| [SECURITY.md](SECURITY.md) | 漏洞报告与支持范围 |
| [CHANGELOG.md](CHANGELOG.md) | 面向用户的变更记录 |
| [AGENTS.md](AGENTS.md) | 后续会话/代理必须遵守的文档维护协议 |

## 参与贡献

v0.2.0 已发布，最有价值的贡献是：

- 在干净 Windows 上跑 smoke test，提交真实环境样本（尤其 WinGet / Scoop / Homebrew 安装的 mise）；
- 评审首启与清单的文案，指出「需要读解释才知道下一步」的地方；
- 认领路线图中的待发布项与 STATUS 的 Open decisions；
- 补充 macOS / Linux 的运行时验证。

开始前请读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

## 许可证与声明

MIT。mise-ui 与 mise、jdx 没有隶属关系；mise 是 jdx 的项目。见 [LICENSE](LICENSE)。

工具图标取自 [simple-icons](https://simpleicons.org) v15（CC0 1.0），商标归各自所有者，仅用于标识对应工具；未收录的工具用首字母标记，不编造图标。
