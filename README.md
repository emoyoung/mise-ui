# mise-ui

[![CI](https://github.com/emoyoung/mise-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/emoyoung/mise-ui/actions/workflows/ci.yml)

> **Unofficial, Windows-first desktop GUI for [mise](https://mise.jdx.dev).**
> Status: pre-release (v0.1.0 not published yet). Read-only pages, one install basket with preflight and batch install, first-run onboarding with one-click mise install, recommended presets, a read-only project page, local operation history. English summary: [README.en.md](README.en.md).

mise-ui 是 mise 的非官方桌面界面。目标不是替代 mise，而是把「检测 mise、管理工具、挑选版本、统一安装」变成可审阅的图形流程。

![mise-ui overview](docs/design/preview-overview.png)

## 它解决什么

- 电脑上已有 mise：识别安装方式、版本、数据目录与更新渠道，不重复安装。
- 没有 mise：一键安装（下载官方 zip、校验 SHA-256、装到用户目录并追加用户级 PATH），或复制命令自行安装。
- 安装开发工具：Node、Bun、pnpm、Java、Maven、Gradle、Python、uv、Rust 等，可按需只装一个。
- 版本与发行版可调：JDK 可选 Temurin / OpenJDK / Zulu，Python 可选 CPython / PyPy。
- 统一安装：从工具页或推荐组合里挑选，全部汇入一个安装清单，最后一次预检与执行。
- 推荐组合只是推荐：取消任意工具、改版本、只装其中一项都成立，没有「装完才能用」。
- mise 更新：按安装方式调用 WinGet / Scoop / Homebrew / 官方自更新，而不是无条件执行 `mise self-update`。

## 产品原则

1. **工具优先，预设后置。** 首次启动先检测 mise，再让用户挑单个工具；不强迫先选一套环境。
2. **预设是起点，不是套餐。** 推荐组合可以任意增删、改版本、换发行版；不要求全部安装。
3. **一个安装清单。** 所有选择集中在一个地方调整与安装，操作日志和取消也在同一处。
4. **先检测，再执行。** 不重复安装 mise；不静默修改配置；安装前展示计划。
5. **按安装方式升级。** mise 被包管理器托管时，调用对应包管理器，不展示无效的自更新按钮。
6. **Windows 优先，跨平台设计。** 先把 Windows 垂直切片做扎实，再补 macOS / Linux 的构建与签名。

## 当前状态

| 项目 | 状态 |
| --- | --- |
| 产品方向与交互原型 | M0 已签收（2026-12-08），页面结构冻结 |
| Tauri 应用 | M1 只读三页、M2 清单/预检/单项与批量安装、M3 推荐组合、M4 mise 生命周期与诊断、M5-01 项目页、M6 首启与文案已落地；CI 四作业全绿 |
| 真实 mise 调用 | 检测、工具清单、诊断、更新检查、预检、安装与批量均用本机 mise 验证 |
| 设计系统 | Magpie 骨架 + shadcn 视觉已固定为规则与令牌，由 CI 校验（2026-12-08） |
| 一键安装 mise | 从 GitHub 官方 release 下载 zip、校验 SHA-256、解压到 `%LOCALAPPDATA%` 并追加用户级 PATH；不覆盖已有安装（ADR-0034） |
| 项目页 | 只读扫描 `mise.toml` / `.tool-versions`，四态差异 + 可复制命令（M5-01） |
| 打包与更新 | NSIS 按用户安装、自签名 + 时间戳；应用自身更新为「检查 / 下载 / 安装」三分离，下载与验签已验证，发布未执行（ADR-0033） |
| 当前版本 | v0.1.0 尚未正式发布；GitHub 上为 draft Release |

详见 [项目状态](docs/STATUS.md) 与 [路线图](docs/ROADMAP.md)。

## 技术方向

- **桌面壳**：Tauri 2（Windows 优先，小体积，原生进程与文件系统能力）
- **界面**：React + TypeScript + Vite；自建令牌层与组件层（`apps/desktop/src/ui/`），不引入重型 UI 框架
- **设计**：骨架取自 Magpie，视觉规则取自 shadcn/ui；颜色与尺寸只在 `tokens.css` 定义，规则见 [设计系统](docs/design/DESIGN-SYSTEM.md)
- **核心边界**：Rust crate 负责进程、文件系统、包管理器检测、配置写入；前端只负责交互与呈现
- **mise 集成**：把 mise CLI 当作稳定契约，优先消费 `doctor --json`、`ls --json`、`outdated --json`、`ls-remote --json`
- **安全**：参数数组调用，不拼 shell 字符串；危险操作展示计划；不默认提权；不静默写配置

更多见 [架构说明](docs/ARCHITECTURE.md) 与 [决策记录](docs/DECISIONS.md)。

## 本地构建前置

- Node.js 22+ 与 pnpm（`packageManager: pnpm@12.7.0`）；
- Rust stable（仓库用 mise 管理：`mise use -g rust@stable`）；
- Windows：WebView2 + MSVC Build Tools/Windows SDK（Tauri 与 SQLite 共用这套 C 工具链）；
- **C 编译器**：`crates/mise-core` 通过 `rusqlite` 的 `bundled` 特性内嵌 SQLite，编译时需要 `cl.exe`（Windows）/ `gcc` 或 `clang`（Linux/macOS）。CI 的 Windows runner 自带 MSVC，不需要额外安装。

```bash
pnpm install
pnpm tauri dev    # 桌面壳：调用真实 mise
pnpm test:core    # Rust 契约、预检与历史库测试
pnpm test:ui      # 前端纯逻辑测试
```

## 设计系统与原型

两件事分开看：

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

项目处于 v0.1.0 发布前（M6 已完成，只剩发布与发布后验证），最有价值的贡献是：

- 在干净 Windows 上跑 smoke test，提交真实环境样本（尤其 WinGet / Scoop / Homebrew 安装的 mise）；
- 评审首启与清单的文案，指出「需要读解释才知道下一步」的地方；
- 认领路线图中的待发布项与 STATUS 的 Open decisions；
- 补充 macOS / Linux 的运行时验证。

开始前请读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

## 许可证与声明

MIT。mise-ui 与 mise、jdx 没有隶属关系；mise 是 jdx 的项目。见 [LICENSE](LICENSE)。

工具图标取自 [simple-icons](https://simpleicons.org) v15（CC0 1.0），商标归各自所有者，仅用于标识对应工具；未收录的工具用首字母标记，不编造图标。
