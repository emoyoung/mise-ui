# 项目状态

Last updated: 2026-12-08
Current milestone: M1 — Windows 只读垂直切片（In progress；M0 评审未签收）
Overall: M0 约 85%；M1 约 75%（三只读页已在真实桌面壳跑通；剩 Windows CI 实跑与前端测试）

## Current state

**能做什么**

- `pnpm tauri dev` 启动桌面壳，读取本机真实 mise，走通三个只读页：
  - 概览：版本 2026.12.4、平台、安装方式（独立安装）、shell 集成、7 工具 / 8 版本 / 7 激活、doctor 告警摘要。
  - 工具：8 行「版本 / 配置请求 / 安装路径 / 来源 / 状态」，可按工具、版本、来源过滤。
  - 诊断：安装方式与理由、可执行文件、数据/配置/缓存/shims 目录、shell、配置文件、告警全文（默认折叠）。
- 诊断页「检查更新」按用户点击调用 `mise outdated --json`，真实返回 2 项可升级（`github:can1357/oh-my-pi` 19.4.5→19.4.7、`pnpm` 12.7.0→12.27.0），不执行升级。
- 契约层：`cargo test -p mise-core` 33 项全绿（24 单测 + 9 夹具）；真实环境测试 3 项全绿。
- 前端逻辑测试：`pnpm test:ui` 7 项全绿（安装方式文案、shell 摘要、告警截断、工具扁平化、过滤）。
- 清单核心（M2-01 部分）：`Basket` / `BasketItem` / `Scope` 模型与草稿读写完成，规则见 ADR-0012（判重键、原子写入、损坏报错、读取归一）。
- 应用图标已生成（`>_` 占位标记），`cargo check` 与 `cargo build` 通过。
- 原型 `docs/design/prototype.html` 仍可独立打开，走通首启/清单/预设全流程。

**不能做什么**

- 不能安装/升级任何工具，不能写配置；M1 只读。
- 无前端组件级测试（DOM 环境）；UI 回归依赖 CDP 脚本与纯逻辑单测。
- Windows CI 作业已写入 `ci.yml`，但尚未在 GitHub 上实跑。
- 托盘、安装包、自动更新未实现；`bundle.active=false`。
- 项目页仍为原型，不解析真实项目。

## Next actions

1. **M2-01** 接入命令层与最小 UI：`load_basket` / `save_basket`（应用数据目录）、工具页「加入清单」、清单抽屉显示范围；验证重启后草稿恢复。
2. **M1-06** 推送后确认 `desktop (windows)` 作业与 `pnpm test:ui` 在 CI 上通过；据此关闭 M1-01/M1-06。
3. **M0-05/M0-06** 产品负责人评审原型并签收 M0（可与 M1 并行）。
4. **M2-02** 版本/发行版选择（`ls-remote` 按需加载）。
5. 收紧 `tauri.conf.json` 的 CSP（当前 `null`），在引入任何外部资源前完成。

## Verification

2026-12-08 全量验证：

```text
pnpm test:core   (mise x rust -- cargo test -p mise-core)
→ 单测 24 passed；夹具 9 passed；0 failed

pnpm test:live   (--test live -- --ignored)
→ 3 passed
→ detect: mise.EXE / 2026.12.4 windows-x64 / Standalone / shell=(unknown) / warnings=1
→ tools: 7 个工具 8 个版本，requested_version 与 install_path 全部非空
→ registry: 1084 条

pnpm build
→ tsc --noEmit + vite build 通过；dist JS 239.36 kB（gzip 74.22 kB）

pnpm test:ui
→ node:test 7 passed（viewModel：文案/摘要/截断/扁平化/过滤）

node tools/check-docs.mjs
→ docs check ok（14 markdown files, links verified）

node docs/design/build.mjs && node tools/check-prototype.mjs
→ prototype.html 137.7 KB；prototype check ok

cargo check（apps/desktop/src-tauri）
→ 通过（补齐 icons/ 后）

pnpm tauri dev（标准启动，无调试参数）
→ 窗口标题 mise-ui，响应正常；msedgewebview2 renderer 进程 6 个

node tools/check-desktop.mjs（CDP，需本地 cdp 覆盖配置）
→ overview: 本机 mise
→ tools: 8 行，列 工具/版本/配置请求/安装路径/来源/状态
→ 更新检查返回 2 项；控制台错误 0；未捕获异常 0
→ desktop check ok；截图 docs/design/app-{overview,tools,diagnostics,update-check}.png
```

关键修复证据（修复前失败、修复后通过）：

```text
修复前：cargo test -p mise-core → parses_ls_json_with_optional_fields FAILED
        left: None, right: Some("latest")
修复后：mise ls --json 的 requested_version / install_path / source 全部解析成功
        （夹具断言 + live 测试双重覆盖）
```

## Known gaps

- `ToolVersion` 曾同时承担反序列化与序列化职责，已按 ADR-0010 拆分；新增 mise 命令时必须沿用 raw/model 分层。
- 未激活版本没有 `source`，界面显示 `—`；这是 mise 的真实输出，不要补零值。
- doctor 告警可能包含数十行 PATH 列表：概览只显示标题行，诊断页折叠全文。
- 只读更新检查会访问 registry 网络端点，耗时取决于网络；无超时与取消（M2-05 统一处理）。
- 本机调试注意：仅用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port` 启动会出现 WebView2 创建失败（0x80004005）或渲染进程不启动；改用 `--config` 传 `additionalBrowserArgs`，必要时临时加 `--no-sandbox --disable-gpu`。这些参数不得提交。
- 无键盘焦点陷阱/完整 aria/屏幕阅读器验证；窄窗口未适配（body 最小 960px）。
- `tauri.conf.json` CSP 为 null；图标为占位资产。
- 未确定 Windows 安装包格式与签名预算；自动更新只有文档。

## Open decisions

| 问题 | 推荐 | 需要谁决定 |
| --- | --- | --- |
| 产品/仓库名是否用 `mise-ui` | 先查重/商标；内部暂用 | 产品负责人 |
| Windows 包格式 | 先 NSIS，企业需求出现再 MSI | 维护者 |
| 代码签名证书 | 公开 beta 前购买 | 维护者/预算 |
| 清单草稿持久化 | 先本地 JSON | 架构 |
| 项目页 v0.1 是否支持复制命令 | 只读 + 复制命令，不写入 | 产品 |
| 图标资产来源 | 当前为 `>_` 占位；Beta 前替换品牌资产 | 产品/设计 |
| 前端测试框架 | 纯逻辑用 Node 内置 `node:test`；需要 DOM 时再评估 Vitest | 架构 |
| 英文文档时机 | MVP 前补 README/CONTRIBUTING 摘要 | 维护者 |

## Task snapshot

| ID | 任务 | 状态 |
| --- | --- | --- |
| M0-01 | 产品原则与术语 | Done |
| M0-02 | 信息架构与流程 | Done |
| M0-03 | 可交互原型 | Done |
| M0-04 | 开源流程文档 | Done |
| M0-05 | 截图与评审 | In progress（截图已完成，等产品确认流程） |
| M0-06 | M0 签收 | Not started |
| M1-01 | Tauri/React 脚手架 | In progress（本地已启动并渲染；缺 CI 实跑证据） |
| M1-02 | mise 定位与能力探测 | Done |
| M1-03 | JSON 契约与夹具 | Done |
| M1-04 | 只读概览/工具页 | Done |
| M1-05 | 诊断/更新检查 | Done |
| M1-06 | 测试与 CI | In progress（Rust 测试 + 前端逻辑测试完成；Windows 作业未实跑） |
| M2-01 | 清单数据模型与持久化 | In progress（模型与草稿读写完成；待命令层与 UI） |
| M2-02 | 工具详情/版本/发行版 | Not started |
| M2-03 | 预检分类 | Not started |
| M2-04 | 安装与全局写入 | Not started |
| M2-05 | 流式日志与取消 | Not started |
| M2-06 | 首启接入真实流程 | Not started |
| M3-01 | 组合数据模型与校验 | Not started |
| M3-02 | 分类与组合列表 | Not started |
| M3-03 | 组合详情选择 | Not started |
| M3-04 | 合并到统一清单 | Not started |
| M3-05 | 首启快速带入（可选） | Not started |
| M4-01 | 安装方式检测 | Not started |
| M4-02 | mise 安装引导 | Not started |
| M4-03 | 按方式更新 | Not started |
| M4-04 | shell 集成诊断 | Not started |
| M4-05 | 操作历史与诊断导出 | Not started |
| M5-01 | 项目扫描（只读） | Not started |
| M5-02 | macOS/Linux 构建 | Not started |
| M5-03 | 签名与自动更新 | Not started |
| M5-04 | Beta 包与文档 | Not started |
| M5-05 | v0.1.0 发布 | Not started |

跨切面缺口（不单列任务）：`tauri.conf.json` CSP 为 `null`、无托盘、`bundle.active=false`、无签名与更新通道、无键盘焦点陷阱/aria、未适配窄窗口、英文文档缺失、图标为占位资产。

完整验收标准见 [ROADMAP.md](ROADMAP.md)。

## Session log

- **2026-12-08** — M2-01 核心：`Basket`/`BasketItem`/`Scope` 与草稿读写（判重键 tool+version+edition、来源合并、原子写入、损坏报错、读取归一），新增 11 项测试使核心 33 项全绿；写入 ADR-0012。
- **2026-12-08** — M1-06 前端逻辑测试：抽出 `viewModel.ts`（安装方式文案、shell 摘要、告警截断、工具扁平化/过滤），用 Node 内置 `node:test` + `--experimental-strip-types` 跑 7 项测试，CI web 作业加入 `pnpm test:ui`；重构后重跑 CDP 三页回归通过。
- **2026-12-08** — 按类型拆分 5 个提交：契约修复、只读页、图标、验收脚本与 CI、状态文档。
- **2026-12-08** — M1 只读切片落地：契约按 raw/model 分层修复 snake_case 漏解析（22 项测试全绿）；补图标后 `cargo check` 通过；新增工具页与诊断页（含折叠告警、只读更新检查）；CDP 实测三页真实数据、控制台 0 错误；新增 `tools/check-desktop.mjs` 与 Windows CI 作业。
- **2026-12-08** — 复核进度：MSVC Build Tools 2022 + Windows SDK 已装，Rust 可编译；`cargo test` 暴露契约缺陷；`cargo check` 因缺 `icons/icon.ico` 失败。
- **2026-12-07** — M1-01 脚手架：pnpm workspace、React/TS、Tauri 配置、Rust `mise-core` 只读检测；前端构建通过；Tauri 脚本改为 `mise x rust`。
- **2026-12-07** — 生成最终原型截图（15 张），验证单工具/仅安装、组合单项、跳过首启、统一清单；待产品评审。
- **2026-12-07** — 确定工具优先/预设非套餐/统一清单；完成 Magpie 风格原型改造、开源流程文档基线。
- **2026-12-07** — 基于本机 `mise 2026.12.4` 验证 JSON 契约。

## Handoff

```text
Last verified: cargo test 33 pass (24 unit + 9 fixture) + live 3 pass; pnpm test:ui 7 pass; pnpm build pass; docs check ok (14); tauri dev renders 3 pages; check-desktop ok (2026-12-08)
Next: wire load_basket/save_basket + minimal basket UI (M2-01), then confirm CI jobs (M1-06)
Blocked by: none technical; M0-06 owner review; CI evidence pending
Read first: docs/STATUS.md, docs/ROADMAP.md, docs/DECISIONS.md (ADR-0004/0005/0010/0011/0012)
```
