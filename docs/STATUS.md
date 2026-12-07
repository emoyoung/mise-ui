# 项目状态

Last updated: 2026-12-07
Current milestone: M1 — Windows 只读垂直切片（In progress；M0 评审未签收）
Overall: M0 约 85%；M1 约 35%（脚手架与前端构建通过，Rust 已用 mise 安装；Tauri 链接被 MSVC 阻塞）

## Current state

**能做什么**

- 打开 `docs/design/prototype.html`，走通：检测 mise → 跳过/挑选工具 → 安装清单 → 预检 → 模拟统一安装 → 完成。
- 从推荐组合逐项勾选、改版本/发行版、加入统一清单；不要求全部安装。
- 查看工具页、环境页、托盘面板、设置、只读项目页、操作面板、亮/暗主题。
- M1 脚手架：`pnpm build` 通过；浏览器壳明确提示需要 Tauri，不使用假数据。
- Rust 通过 mise 安装成功：rust 1.100.1、cargo/rustc、rustup 1.29.3。
- Rust `mise-core` 已有只读检测/工具列表代码与单元测试；rustfmt 与 `cargo metadata` 通过。
- Tauri 配置、命令层、React 只读页已接好；Tauri CLI 2.13.0 可用，`pnpm tauri info` 已能识别 mise 管理的 Rust。

**不能做什么**

- 还不能在桌面壳里运行：链接器解析到 Git 的 `link.exe`，缺 MSVC C++ Build Tools/Windows SDK。
- 用户已选择 **先不安装 MSVC**；因此 `cargo check`、`tauri dev` 和 Rust 测试无法完成。
- 不能安装/升级任何工具，不能写配置；M1 只读。
- 安装包、自动更新、托盘尚未实现。
- 原型里的路径、版本、日志、检测结果均为示例数据。
- 项目页只读且为原型，不解析真实项目。

## Next actions

1. **M1-01** 安装 MSVC Build Tools/Windows SDK（命令见 `CONTRIBUTING.md`）后：`cargo test -p mise-core && pnpm tauri dev`；未安装前保持 Blocked。
2. **M1-02** 工具链可用后，用真实 mise 验证定位/doctor 解析与错误状态。
3. **M1-03** 捕获 `doctor/ls/ls-remote/registry/outdated` 夹具，建立类型与容错解析。
4. **M0-05/M0-06** 产品负责人评审原型并签收 M0。
5. **M1-04** 把 M1 只读页扩展到工具/诊断；不接写操作。

## Verification

最后一次验证（2026-12-07，原型）：

```text
node docs/design/build.mjs
→ prototype.html: 137.7 KB（单文件，无外部依赖）

node tools/check-prototype.mjs
→ prototype check ok (137.7 KB, 1 inline script block)

node tools/check-docs.mjs
→ docs check ok (14 markdown files, links verified)

CDP 浏览器流程（file:// 原型，1440×1000 + 1280×800）
→ 首启步骤 1/2/3 前进/后退正常
→ 未检测到 mise：WinGet 命令与安装按钮可见
→ 单工具 + 仅安装：1 项 → 清单 → 完成；范围显示“仅安装”
→ 预设只选 Gradle：1/4 → 加入清单；没有“必须全部安装”门槛
→ 步骤 2 点“暂时跳过”：回到概览，清单为空
→ 快速带入 Web 组合：4 项；分类过滤 JVM：1 项
→ 加入工具抽屉 → 清单计数 1 → 安装 → 完成后计数 0、清单清空
→ 环境页 Java 过滤：1 张卡
→ 控制台错误：0
→ 1280×800：内容区可滚动，首启卡片完整；截图在 1440×1000 生成
```

最终截图（15 张，含未检测到 mise）已生成并在 [docs/design/README.md](design/README.md) 列出。M0-05 仍标记 In progress，因为产品负责人尚未确认流程。

M1 脚手架（2026-12-07）：

```text
pnpm install
→ lockfile 生成；esbuild 构建脚本已批准（pnpm-workspace.yaml allowBuilds）

pnpm build
→ tsc --noEmit + vite build 通过；32 modules；dist ~231 KB JS

pnpm tauri --version
→ tauri-cli 2.13.0

mise use -g rust@stable
→ mise 安装 rust 1.100.1；cargo/rustc/rustup 可用（rustup 1.29.3）
→ 全局 mise 配置新增 rust

cargo fmt --all -- --check
→ 通过（首次格式化后）

cargo metadata --no-deps --format-version 1
→ 通过；workspace 包含 mise-ui 与 mise-core

cargo check --manifest-path crates/mise-core/Cargo.toml
→ 失败：link.exe 解析到 Git 的 link，缺少 MSVC C++ Build Tools/Windows SDK
→ 用户选择 defer，不安装 VS Build Tools

pnpm tauri info
→ WebView2 158.0.4370.61
→ rustc/cargo/rustup 均可检测（通过 mise x rust 执行 Tauri CLI）
→ 唯一环境阻塞：缺 Visual Studio/MSVC 与 Windows SDK；Tauri CSP: unset

CDP 打开 http://127.0.0.1:1420/
→ 浏览器壳显示“需要桌面壳”，无假数据；控制台 0 错误（favicon 已补）
```

桌面壳尚未运行；M1-01 仍 In progress/Blocked，等待 MSVC 构建工具。

## Known gaps

- 原型使用示例数据，尚未验证真实 mise 的 `outdated --json` 字段与 `use/upgrade` 标志。
- 原型未实现键盘焦点陷阱、完整 aria、屏幕阅读器验证。
- 未做移动/窄窗口适配；1280×800 靠内容区滚动，未验证更小窗口。
- 托盘图标为示意，未设计正式品牌资产。
- 未确定 Windows 安装包格式与代码签名预算。
- Rust 已由 mise 管理；Windows Tauri 链接还缺 MSVC C++ Build Tools/Windows SDK（用户已选择暂不安装）。
- Tauri 桌面壳未启动验证；`tauri.conf.json` 的 CSP 暂为 null，M1-04 前收紧。
- Tauri bundle 暂关闭；图标、安装包、签名未配置。
- Rust 单元测试与 `cargo check` 因链接器未运行；只完成了 rustfmt 与 manifest 验证。
- 自动更新、签名、回滚流程只有文档，没有实现。

## Open decisions

| 问题 | 推荐 | 需要谁决定 |
| --- | --- | --- |
| 产品/仓库名是否用 `mise-ui` | 先查重/商标；内部暂用 | 产品负责人 |
| Windows 包格式 | 先 NSIS，企业需求出现再 MSI | 维护者 |
| 代码签名证书 | 公开 beta 前购买 | 维护者/预算 |
| 清单草稿持久化 | 先本地 JSON | 架构 |
| 项目页 v0.1 是否支持复制命令 | 只读 + 复制命令，不写入 | 产品 |
| 英文文档时机 | MVP 前补 README/CONTRIBUTING 摘要 | 维护者 |

## Task snapshot

| ID | 状态 |
| --- | --- |
| M0-01 产品原则与术语 | Done |
| M0-02 信息架构与流程 | Done |
| M0-03 可交互原型 | Done |
| M0-04 开源流程文档 | Done |
| M0-05 截图与评审 | In progress |
| M0-06 M0 签收 | Not started |
| M1-01 Tauri/React 脚手架 | Blocked (MSVC) |
| M1-02…M1-06 | Not started |
| M2-01…M2-06 | Not started |
| M3-01…M3-05 | Not started |
| M4-01…M4-05 | Not started |
| M5-01…M5-05 | Not started |

完整验收标准见 [ROADMAP.md](ROADMAP.md)。

## Session log

- **2026-12-07** — M1-01 脚手架：pnpm workspace、React/TS、Tauri 配置、Rust `mise-core` 只读检测；前端构建通过；Rust 已通过 mise 安装；Tauri 脚本改为 `mise x rust`，CLI 能识别 Rust；链接仍被 MSVC 阻塞，用户选择先不安装。
- **2026-12-07** — 生成最终截图（15 张，含未检测到 mise），验证单工具/仅安装、组合单项、跳过首启、统一清单；控制台 0 错误，文档/链接检查通过；待产品评审。
- **2026-12-07** — 确定工具优先/预设非套餐/统一清单；完成 Magpie 风格原型改造、开源流程文档基线。
- **2026-12-07** — 基于本机 `mise 2026.12.4` 验证 JSON 契约；发现 WinGet 安装的 `self_update_available=false`，据此确定按安装方式更新。

## Handoff

```text
Last verified: prototype 137.7 KB; pnpm build pass; Rust 1.100.1 via mise; cargo fmt/metadata pass; browser CDP 0 errors (2026-12-07)
Next: install MSVC Build Tools/SDK, then cargo test + pnpm tauri dev; otherwise continue M1 frontend-only work
Blocked by: MSVC Build Tools (owner deferred); M0 owner review
Read first: docs/STATUS.md, docs/ROADMAP.md, docs/ARCHITECTURE.md, AGENTS.md
```
