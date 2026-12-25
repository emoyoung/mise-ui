# 贡献指南

感谢你愿意参与 mise-ui。v0.2.0 已发布（见 [docs/STATUS.md](docs/STATUS.md)）。现在最有价值的贡献是干净 Windows 上的 smoke test、工具更新与升级流程的文案评审，以及 macOS / Linux 的运行时验证。

参与即表示同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)；安全问题请走 [SECURITY.md](SECURITY.md)，不要公开提 issue。

## 先读什么

1. [README.md](README.md) — 项目是什么、不是什么
2. [docs/STATUS.md](docs/STATUS.md) — 当前状态与下一步
3. [docs/ROADMAP.md](docs/ROADMAP.md) — 任务 ID 与验收标准
4. [docs/PRODUCT.md](docs/PRODUCT.md) — 工具/预设/清单的准确含义
5. [AGENTS.md](AGENTS.md) — 文档维护协议
6. 改架构前读 [docs/DECISIONS.md](docs/DECISIONS.md) 与 [独立决策](docs/decisions/)，不要静默推翻已接受决策

## 当前可做的事

### 设计原型

只需要 Node.js 22+：

```bash
node docs/design/build.mjs
```

然后打开 `docs/design/prototype.html`。原型源码在 `docs/design/src/`：

```text
index.html      页面结构与 overlay
css/            令牌、布局、组件、overlay
js/data.js      示例数据与推荐组合
js/app.js       页面渲染与路由
js/basket.js    安装清单、预检状态、安装模拟
js/overlays.js  首启、预设详情、操作面板
build.mjs       拼成单文件 prototype.html
```

修改后必须：

- 重新构建并提交 `prototype.html`；
- 在浏览器中实际走通受影响流程；
- 检查控制台无错误；
- 更新 `docs/design/README.md` 与相关截图（如界面变化）。

### 提交兼容性样本

如果你在 Windows 上使用 mise，欢迎提供：

- mise 版本、安装方式（WinGet/Scoop/独立脚本等）；
- `mise doctor --json` 的脱敏输出（删除用户名/项目路径）；
- 遇到过的 GUI 需求或命令坑。

不要提交 token、私有仓库地址、真实用户目录。

## 开发环境

当前仓库已包含 M1 脚手架：

- Node.js 22+ 与 pnpm（根目录 `packageManager: pnpm@12.7.0`）；
- Rust stable + `cargo`（本项目通过 mise 安装：`mise use -g rust@stable`）；
- Tauri 2 的 Windows 前置：WebView2、MSVC Build Tools/Windows SDK；
- **C 编译器（必需）**：`crates/mise-core` 依赖 `rusqlite` 的 `bundled` 特性，会把 SQLite 源码编进二进制，因此本地需要 C 工具链（Windows 即 MSVC Build Tools 的 `cl.exe`，随上面的 Windows 前置一并安装）。CI 的 `windows-latest` runner 自带 MSVC，无需额外步骤；Linux/macOS 构建需要 `gcc`/`clang`。
- **一键安装 mise 的依赖只在 Windows 编译**（ADR-0034）：`reqwest`（`native-tls` + `system-proxy`）、`sha2`、`hex`、`zip`、`winreg` 都放在 `[target.'cfg(windows)'.dependencies]` 里，因此 Linux/macOS 的 CI 不需要 OpenSSL 或 rustls 的 C 工具链。`native-tls` 在 Windows 上落到 schannel，无需额外前置。
- Windows 10/11 为第一目标；macOS/Linux 后续。

```bash
pnpm install
pnpm dev          # 浏览器壳：只显示“需要 Tauri 桌面壳”，不使用假数据
pnpm preview:ui   # UI 预览：示例数据驱动真实组件，独立端口 1421，改代码即时生效
pnpm tauri dev    # 桌面壳：调用真实 mise（需要 Rust 与 Windows 构建工具）
pnpm build        # TypeScript 检查 + 前端构建
pnpm test:ui      # 前端纯逻辑测试（node:test，无需 DOM）
pnpm test:core    # Rust 契约与解析测试（不依赖本机 mise）
mise x rust -- cargo fmt --all -- --check   # 格式检查（CI 会跑）
```

需要真实 mise 的验证（默认忽略，避免 CI 下载工具）：

```bash
pnpm test:live    # cargo test -p mise-core --test live -- --ignored --nocapture
```

Rust 用 mise 管理，不直接安装 rustup 全局版本；这样与项目的“用 mise 管工具”原则一致。根脚本 `pnpm tauri` 会用 `mise x rust -- ...` 执行 Tauri CLI，把真实 `.cargo/bin` 放进子进程 PATH；否则 Windows 上 Tauri/Node 可能找不到 mise 的 `.cmd` shim。Windows 上如果 `tauri dev` 链接失败，先补 MSVC Build Tools，而不是改回全局 rustup。

### 推送前检查

运行 `pnpm check:plan` 预览 PR 作业，`pnpm check` 执行对应本地检查。以本地 origin/main 的共同祖先为基准，包含分支提交、暂存、未暂存和未忽略的新文件。需要刷新基准时运行 `git fetch origin`，无需合并。`pnpm check:all` 执行本机全量检查。

| PR 改动 | 除文档、版本、设计、原型和范围测试外的作业 |
| --- | --- |
| docs/、根目录 Markdown、PR 与 issue 模板 | 无 |
| 桌面 src/、public/、index.html、preview.html | 前端构建与测试 |
| mise-core 或 src-tauri 的 src/ 下 Rust 源文件 | 格式、核心测试、Windows/Linux/macOS 桌面检查（含前端构建） |
| 依赖、工作流、工具、其他路径或无法确定范围 | 全部 |

多类改动取并集。Rust 格式在本地优先检查，桌面编译只验证本机平台。CI 对 PR 使用测试合并提交相对第一父提交的差异，识别失败时全量执行。main 除单次纯文档提交外全量执行，手动触发始终全量。发布前手动运行 CI 并确认三平台通过。

### CI 的缓存与取消规则

- Rust 作业都用 `Swatinem/rust-cache@v2` 缓存 `~/.cargo` 与 `target/`，缓存键分别为 `desktop`、`rust-core` 与各平台的 `desktop-cross-*`，互相不污染。**改动依赖（`Cargo.toml` / `Cargo.lock`）会让缓存失效**，下一次运行会回到“从零编译”，属正常现象。
- Rust 命令带 `--locked`：`Cargo.lock` 与 `Cargo.toml` 不一致时 CI 直接失败。改了依赖请本地跑一遍 `pnpm test:core` 并提交更新后的 `Cargo.lock`。
- 同一 PR 连续推送会**取消上一轮运行**（`concurrency` + `cancel-in-progress`），只保留最新一次；推送到 `main` 时不取消。
- 各作业有 `timeout-minutes`（文档/前端/Rust 15 分钟，desktop 25 分钟），避免卡死时白占并发。

MSVC 构建工具不在 mise registry 中；需要本机管理员/UAC。安装命令（本机已按此安装，Windows SDK 10.0.26100 同时就绪）：

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

安装后重新打开终端，再运行：

```bash
pnpm test:core
pnpm tauri dev
```

### 桌面壳 UI 验收（CDP）

修改 UI 后必须实际启动桌面壳验证，不能只改 CSS：

1. 在 `apps/desktop/src-tauri/` 建一个**本地**配置文件（不要提交），例如 `tauri.cdp.conf.json`，内容为在 window 上追加：

   ```json
   { "app": { "windows": [ { "title": "mise-ui", "width": 1280, "height": 800, "minWidth": 1024, "minHeight": 680, "resizable": true, "fullscreen": false, "theme": "Dark", "additionalBrowserArgs": "--remote-debugging-port=9223" } ] } }
   ```

2. `pnpm tauri dev --config src-tauri/tauri.cdp.conf.json`
3. `node tools/check-desktop.mjs`

脚本会断言：概览/工具/诊断三页的真实文案、工具表 7 列、安装路径与来源非空、更新检查可完成、清单流程（加入 / 切范围 / 刷新后仍在 / 移除）、预检徽标、安装计划面板（只生成计划、取消不写入）、批量计划面板（项数 / 命令 / 取消后清单不变）、控制台 0 错误，并把截图写入 `docs/design/app-*.png`。

清单草稿会被真实写入应用数据目录（Windows：`%APPDATA%\dev.miseui.app\basket.json`），脚本默认在结束时清空；`--keep-basket` 保留一项草稿，配合重启后的 `--expect-item <工具@版本>` 验证恢复。

注意：

- 不要把 `additionalBrowserArgs` 写进提交的 `tauri.conf.json`；`--no-sandbox` 这类参数只允许本地临时使用，禁止提交。
- 部分环境（本机 WebView2 158 / Tauri 2.13）仅传 `--remote-debugging-port` 时渲染进程不启动；可临时追加 `--no-sandbox --disable-gpu`。若窗口正常但页面空白，先确认 `msedgewebview2.exe` 里是否存在 `--type=renderer` 进程。

## 分支与提交

- `main` 受保护，所有改动通过 PR。
- 分支名：`feat/<topic>`、`fix/<topic>`、`docs/<topic>`、`chore/<topic>`。
- 提交信息使用 [Conventional Commits](https://www.conventionalcommits.org/)：
  - `feat: add mise detection state`
  - `fix: handle missing self-update capability`
  - `docs: update M1 acceptance criteria`
- 提交保持原子；不要把无关格式化混进功能 PR。
- 合并使用 squash；PR 标题即最终提交标题。

## PR 要求

- 如有 issue 或路线图 ID，在 PR 中关联。
- 说明改了什么、为什么、如何验证。
- 附测试结果；UI 变化附截图或录屏。
- 用户可见变化在 `docs/changes/<topic>.md` 写一条面向用户的变更说明。发布时汇总到 CHANGELOG 并移除已收录片段。
- 架构/行为变化更新对应 ADR/产品/架构文档。
- 不提交密钥、签名私钥、真实用户路径。
- 不引入静默写配置、默认提权、远程脚本执行。
- 合并前确认必需检查（docs / prototype、web build、rust core、desktop shell (windows)）通过或按规则跳过，并解决所有对话。外部贡献需一名维护者 review。Linux/macOS 为补充检查，已知失败应排查。

## 评审标准

- 是否解决了真实用户问题，而不是只让界面“看起来完整”？
- 是否保持“工具优先、预设非套餐、统一清单”的原则？
- 错误路径、取消、权限、空状态是否处理？
- 是否把危险操作限制在 Rust 核心并展示计划？
- 文档是否与代码一致？
- 是否有测试或可复现的手工验证？

## 文档是交付的一部分

本项目要求“后来者能接手”。每个 PR 都要回答：

```text
验证与待办写在 PR 里了吗？STATUS 和 ROADMAP 在里程碑或计划变化时统一更新。
用户可见变化有独立片段吗？
决策/架构变化有 ADR 或 ARCHITECTURE 更新吗？
截图/设计说明过期了吗？
```

细节见 [AGENTS.md](AGENTS.md)。

## 好第一个 issue

适合新贡献者的标签：`good first issue`，通常包括：

- 文案/英文翻译；
- 原型可访问性（键盘焦点、对比度、aria）；
- 文档链接检查；
- 夹具脱敏与测试数据；
- 小型 UI 修正。

认领前先评论，避免重复劳动；不确定就直接问。

## 范围控制

当前不做：项目配置写入、运行 mise task、多机同步、遥测、自动更新静默安装。提出这类需求时，先对照 [docs/PRODUCT.md](docs/PRODUCT.md) 与路线图，讨论后再开任务。

## 许可证

贡献按 MIT 许可证授权，见 [LICENSE](LICENSE)。提交前确认你有权提交相关代码/文案/图片。
