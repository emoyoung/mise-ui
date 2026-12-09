# 项目状态

Last updated: 2026-12-09
Current milestone: 发布前置 — M0–M4 与 M6 全部完成；只剩 M5-03 的 install/回滚验证与 M5-05 发布
Overall: M0 100%；M1 100%；设计系统 D-01~D-03 完成（D-04 随任务进行）；M2 100%；M3 100%；M4 100%；M5 3/5（M5-01/02/04 完成；M5-03 In progress——签名+时间戳+下载验签已完成，install/回滚与真实端点未验；M5-05 Not started）；M6 100%（5/5）

## Current state

**能做什么**

识别与安装 mise

- 读取本机真实 mise：版本（本机实测 2026.12.4 windows-x64）、平台、安装方式、shell 集成、工具/版本/激活数量、doctor 告警摘要。数值随环境变化，不写死。
- 安装方式带证据链（M4-01）：路径命中的包管理器目录、`doctor` 是否有安装方式字段、`self_update_available` 取值；证据冲突时降级「不确定」（ADR-0022）。mise 2026.12.4 的 `doctor --json` 无该字段，实际证据是「路径 + 自更新」两条。
- 没有 mise 时首启只给三个选择（M6-02）：一键安装 / 复制命令自己装 / 稍后再说。
- 一键安装（M6-03，ADR-0034）：`plan_mise_download` → `install_mise_from_github`，查 GitHub 最新 release → 选 `windows-{arch}.zip` → 边下边算 SHA-256 并与 `digest` 比对 → 只解压 `mise.exe` + `mise-shim.exe` 到 `%LOCALAPPDATA%\mise\bin` → 追加用户级 PATH；目标已存在 `mise.exe` 时拒绝覆盖；进度事件 `mise-install://progress`。传输优先 reqwest，失败回退系统 `curl.exe`，两条通道共用同一套哈希校验。
- mise 自身安装/更新（M4-02/M4-03，ADR-0029）：按安装方式分派计划（WinGet / Scoop / Homebrew / 自更新 / 手动），探测不到包管理器时只给文档链接；执行后重新检测。

浏览与选择工具

- 工具表：每行「版本 / 配置请求 / 安装路径 / 来源 / 状态」，可按工具、版本、来源过滤；已在清单的行可直接看到。
- 工具详情（M2-02）：显示已安装版本（带发行版标签）；「加载可安装版本」按需调 `list_remote_versions`，加载前不访问远端；多发行版时出下拉（列前 6 + 总数），选定后列该发行版版本（最多 40 条 + 总数）；失败给原因与重试。实测 java 53 个发行版 / 4142 个版本。
- 项目页（M5-01，ADR-0025）：输入目录向上找项目根，读 `mise.toml` / `.tool-versions`（同目录 `mise.toml` 优先），显示四态差异与来源文件，可复制 `mise use …`；全程只读，不写配置、不调用 mise。

组装清单与安装

- 清单草稿（M2-01，ADR-0012）：工具页每行「加入清单」；顶栏抽屉逐项切范围（全局 / 仅安装）、移除、显示草稿路径；跨重启恢复；损坏时阻塞写入且不改原文件。
- 预检（M2-03，ADR-0017）：四态「复用 / 新装 / 升级 / 需确认」+ 原因 + 命令预览 + 顶部汇总（数量 / 下载数 / 写配置数）。`preflight.rs` 纯函数，快照由前端传入，不调用任何 mise 子命令。
- 单项安装（M2-04）：计划（命令 / 是否写配置 / 目标文件 / 执行前预检）→ 确认 → 执行 → 退出码、用时、输出尾部；核心层拦截未确认的「需确认」调用（ADR-0018）。
- 批量安装（M2-05，ADR-0019）：批量计划 → 串行执行 → 当前项、进度条、滚动日志（按 `\r` 拆行、尾部 300 行）→ 汇总；取消记「取消 / 未执行」不计失败，Windows 用 `taskkill /T /F` 终止进程树；失败项可重试。
- 推荐组合（M3-01~M3-04，ADR-0024）：5 个内置组合以数据内嵌（`presets.json`），启动时校验；按 全部/Web/Java/Python/Rust 过滤；详情默认全选可逐项取消；加入清单一次写盘、来源显示为「推荐组合 · java-backend」。

诊断与记录

- 诊断页：安装方式与证据、可执行文件、数据/配置/缓存/shims 目录、shell 四态与依据（M4-04）、配置文件、doctor 告警全文（折叠）。
- 只读更新检查：用户点击才调 `mise outdated --json`，不执行升级，不在启动时联网。
- 操作历史（M4-05，ADR-0030）：安装与批量结果写入本机 SQLite，可看最近 20 条、清空（二次确认）、导出 Markdown；损坏时报错并停用写入，不删库不重建。
- 应用自身更新（M5-03，ADR-0032）：公钥入库、检查/下载/安装三分离、端点强制 HTTPS；本地端到端验到「下载并通过签名校验」。

界面与工程

- 设计系统（D-01~D-03，ADR-0015）：`ui/` 三层样式（tokens / base / components），明暗令牌成对，跟随系统主题；`check-design` 拦颜色字面量、<12px 字号、`!important` 与样式指南不同步。
- 文案策略（M6-01 / M6-04，ADR-0035）：解释性内容进 `?` 提示（`.hint`，`Hint.tsx`，悬停与键盘聚焦都出气泡、`aria-describedby` 关联），页面正文只留「做什么」。
- 契约与测试：`cargo test -p mise-core` 168 项通过 + 10 项夹具；`pnpm test:ui` 108 项通过；另有 5 项真实环境测试默认 `#[ignore]`（`live.rs` 4 项 + 一键下载 1 项），用 `-- --ignored` 按需运行。
- 打包与签名（M5-04，ADR-0033）：NSIS 按用户安装、无需提权、带中英语言选择；自签名 + DigiCert 时间戳；产物 4,148,296 字节（约 3.96 MiB）。
- 开发工具：`pnpm preview:ui`（1421）用示例数据跑同一套组件，不调用 mise、不写草稿；`check-desktop.mjs` 走 CDP 做真机断言并出截图；`check-docs` / `check-design` / `check-prototype` 进 `pnpm check` 与 CI。
- 原型 `docs/design/prototype.html` 可独立打开走通全流程；M0 已签收，页面结构冻结，视觉停留在 M0、不随设计系统回写。

**不能做什么**

安装与执行

- 单项安装是阻塞命令，没有实时日志（只有结果与输出尾部 40 行 / 8000 字符）；流式与取消只在批量路径。
- 没有并行安装：N 项耗时线性叠加（日志归属与资源控制优先）。
- `ls-remote` 只有 30s 超时，界面没有「取消远端查询」入口。
- 取消或失败后 mise 可能留下半个版本目录，需手工 `mise uninstall <tool>@<version>`，界面不提供清理。

清单与预检

- 清单项的版本/发行版只能在工具详情改；抽屉内只能移除后重加。
- 没有「清空全部」与撤销；损坏态只能手工修文件后「重新读取」。
- 草稿只在应用加载时读取，不监听外部修改。
- 预检结论只对当前 `mise ls` 快照成立，无自动失效标记。
- 版本比较只比数字核心，`1.0.0-beta.2` 与 `1.0.0` 视为不同版本，不排序预发布；复用以 `install_path` 为准。
- 工具详情每个发行版只列最新 40 个版本，不能二次搜索或分页。
- 装完不清空清单（徽标变「复用」）。

界面与平台

- 托盘未实现（`src-tauri` 无 TrayIcon）；页面结构已冻结，新增需先写 ADR。
- 图标仍是 `>_` 占位资产。
- macOS/Linux 只过了 CI `cargo check`，无真机运行时验证；CSP 只在 Windows 打包产物上验证（dev 模式不注入）。
- 无组件级前端测试；无屏幕阅读器实测；浅色主题未逐页重跑 CDP 断言。

发布

- 没有发布工作流（`.github/workflows` 只有 `ci.yml`）；v0.1.0 是 draft Release。
- 自签名未经受信任分发，SmartScreen 仍会拦截首次运行（ADR-0033，已接受的代价）。

## M0 签收记录

```text
Date: 2026-12-08
Confirmed by: 产品负责人（仓库所有者）
Basis: docs/design/prototype.html（15 张原型截图）、桌面壳三页真实数据截图、CDP 验收记录
```

确认范围：

1. **工具优先**：单工具安装先于推荐组合。
2. **预设非套餐**：只带入清单，不直接安装、不要求整组。
3. **统一清单**：逐项可改版本、发行版、范围（全局 / 仅安装）。
4. **首启不强制**：可跳过挑选、可只装一个。
5. **更新按安装方式分派**：WinGet 安装不展示无效的 `self-update`。
6. **项目页 v0.1 只读**，允许复制建议命令（ADR-0013）。

同时决定：仓库**公开**；产品名与仓库名继续使用 `mise-ui`。

冻结：页面结构与导航（概览 / 工具 / 推荐组合 / 项目 / 设置 / 首启 / 托盘）。新增大块页面需先写 ADR。其中**设置与托盘在 v0.1 未实现**，导航里不出现。

签收时未决，后续处理：Windows 包格式 → NSIS（M5-04）；代码签名预算 → 不申请证书，自签名发布（ADR-0033）；图标品牌资产 → 仍未决；组件级前端测试 → 仍未决。

## Next actions

1. **M5-05 发布**：干净 Windows smoke test（[notes/smoke-test-clean-windows.md](notes/smoke-test-clean-windows.md)）→ draft 转 prerelease 验真实端点 → 更新 README 状态后正式发布。
2. **M5-03 收尾**：在 prerelease 上验 `install()` 实际替换与回滚（含真实 GitHub 端点）；把四步复现结果写回 [RELEASING.md](RELEASING.md)。
3. **补 M6 真机断言**：首启「未装 mise」分支需要一台干净机器或新本地账户；`check-desktop` 目前未覆盖一键安装与 M6 新文案。
4. **（可选）组件级测试评估**：需要 DOM 断言时再决定是否引入 Vitest + Testing Library，见 Open decisions。

## Verification

2026-12-09 文档一致性审计（对照代码与文档）与合并：

```text
pnpm test:ui                 → 108 passed / 0 failed
cargo test -p mise-core 计数 → 168 可运行（源码 169 个 #[test]，1 个 #[ignore]）+ 10 夹具
invoke_handler 计数          → 28 条命令（含 plan_mise_download / install_mise_from_github）
node tools/check-docs.mjs    → ok（25 个 markdown，链接通过；清理后再跑一次仍 ok）
node tools/check-design.mjs  → ok（36 对令牌；颜色字面量 0；字号下限 12px）
冲突标记扫描                 → 0 处
pnpm check                   → docs / design / prototype / tsc + vite 全过（JS 331.23 kB / gzip 99.76）
PR #23 合并（squash）        → main @ f8fdc30；CI 六作业全绿
                               docs 7s / web 14s / rust core 16s / windows 1m40s / ubuntu 54s / macos 46s
```

2026-12-09 文案瘦身（M6-04）：

```text
pnpm --filter @mise-ui/desktop build → tsc --noEmit + vite build 通过
  dist/assets/index-*.js 331.23 kB / gzip 99.76 kB（瘦身前 332.05 / 99.79）
pnpm test:ui → 108 passed
node tools/check-design.mjs → ok
未跑 check-desktop：本轮只改文案与结构，新文案没有对应断言。
```

2026-12-09 首启重构与一键安装接入（M6-01 / M6-02 / M6-03）：

```text
cargo check -p mise-ui（src-tauri）→ 通过（新增 2 条命令）
pnpm --filter @mise-ui/desktop build → tsc --noEmit + vite build 通过
  dist/assets/index-*.js 332.05 kB / gzip 99.79 kB
pnpm test:ui → 108 passed（新增 formatBytes、首启引导句两条）
node tools/check-design.mjs → ok（颜色字面量 0；字号下限 12px；!important 0）
node docs/design/build.mjs → styleguide.html 57.7 KB（.hint 已纳入）
node tools/check-docs.mjs → ok
未跑：node tools/check-desktop.mjs —— 首启缺 mise 分支需要一台没有 mise 的机器。
```

2026-12-09 一键安装引擎（M6-03）：

```text
cargo fmt --all -- --check → 通过
cargo test -p mise-core → 168 passed（158 + mise_install 10）+ 10 夹具
cargo test -p mise-core --lib mise_install::tests::downloads -- --ignored
  → ok，15.7s：下载 mise-v2026.12.5-windows-x64.zip 91.8 MB
    → SHA-256 与 GitHub digest 一致（57e7f70b…b63d6e）
    → 解压出 mise.exe 270.9 MB（临时目录，未写 %LOCALAPPDATA%，未改 PATH）
该测试需能访问 github.com；本机需 HTTPS_PROXY=http://127.0.0.1:7897。
```

历史验证（M0–M5，已归档，逐次命令与输出见 `git log` 与对应 PR）：

| 日期 | 范围 | 结论 |
| --- | --- | --- |
| 2026-12-09 | 签名链路（M5-03 第一步） | 下载 → 验签通过；install/回滚未验 |
| 2026-12-08 | 六分支集成态（M3/M4/M5） | 158 单测 + 105 前端 + 真机 11 图全绿 |
| 2026-12-08 | 应用更新链路 | 版本不匹配被拒、正确载荷下载并验签 |
| 2026-12-08 | M2-01~M2-06 | 清单、预检、单项/批量安装、首启均在真机断言 |
| 2026-12-08 | 设计系统 D-01~D-03 | 负向注入 10px/`#ff0000` 被拦截 |
| 2026-12-08 | M1 收口 | 三页真实数据、CDP 控制台 0 错误 |

## Known gaps

安装与执行

- 单项安装无流式日志；取消/失败可能留半个版本目录，无自动清理。
- 无并行安装；`ls-remote` 无界面取消（只有 30s 超时）。
- 清单无清空/撤销，损坏态无一键重置；草稿不监听外部变化。
- 预检只对快照成立；版本比较是启发式；复用只看 `install_path`。

未在真机验证

- macOS/Linux 只有 `cargo check`，无运行时验证；CSP 只在 Windows 打包产物上验过（macOS/Linux 的 `ipc://localhost` 未验）。
- BOM / 非 UTF-8 项目配置未验（非 UTF-8 会报 Io 错误，BOM 可能让首行 `[tools]` 识别失败）。
- 浅色主题未逐页重跑 CDP 断言；无屏幕阅读器实测。
- 「复制命令」只用 CDP 可信点击验过，未做真人操作验证。
- WinGet / Scoop / Homebrew 安装方式只有单测样本（本机是独立安装）。
- 应用内真实下载需要代理：本机访问 GitHub 必须走 7897，应用进程未配代理时 `mise install <新版本>` 会失败；这是环境限制，不是实现缺陷。

工程与流程

- 无组件级前端测试；UI 回归依赖 CDP 脚本与纯逻辑单测。
- 无发布工作流；发布目前靠本机脚本与手工 `gh release`。
- `rusqlite` 的 `bundled` 需要 C 编译器（Windows = MSVC），空 target 冷跑 `cargo check` 约 3 分钟。
- CI 缓存按 ref 隔离：PR 缓存不能给 `main` 复用，合并后首次运行会重建一次。
- 文档改动会触发整轮 CI（含 Windows 约 105s），因为它们是 `main` 的必需检查；这是刻意取舍。

## Open decisions

| 问题 | 推荐 | 需要谁决定 |
| --- | --- | --- |
| 图标资产来源 | 当前为 `>_` 占位；公开发布前替换品牌资产 | 产品/设计 |
| 组件级前端测试 | 需要 DOM 断言时再评估 Vitest + Testing Library | 架构 |
| 发布工作流 | M5-05 之后把「构建 → 签名 → 上传 → 生成 latest.json」写进 Actions | 维护者 |

已关闭：产品/仓库名（`mise-ui`）、仓库可见性（公开）、清单草稿持久化（ADR-0012）、项目页复制命令（ADR-0013）、发行版如何确定（ADR-0016）、预检如何分类（ADR-0017）、Windows 包格式（NSIS，M5-04）、代码签名（自签名发布、不申请证书，ADR-0033）、英文文档（`README.en.md` / `CONTRIBUTING.en.md` 已完成，M5-04）。

## Session log

- **2026-12-09（文档对齐合并）** — PR #23 以 squash 合并，`main` 于 `f8fdc30`，六作业全绿；分支已删除。这次改动只动文档与 `check-docs` 的必需清单，没有业务代码变化。
- **2026-12-09（文档一致性审计与清理）** — 以代码为准修正过期陈述：测试计数 71/52 → 168/108、命令 26 → 28、`--ignored` 3 → 5、签名与「自动更新只有文档」两处已被 ADR-0033 / M5-03 推翻的结论、`check-docs` 已支持冲突标记却被记为缺口、安装包体积三个版本统一为 4,148,296 B。补齐 M6 三条能力与 M3–M5 的界面行为；PRODUCT 删掉与「用户流程」重复的首启小节，并修正「完成清空清单」「串行或受限并发」「托盘入口」「WinGet 优先」「一键安装属 M4-02」；ARCHITECTURE 补 `mise_install.rs`、一键安装边界、28 条命令、`node:test`/CDP 与 CSP 验证方式，网络出站表加入 GitHub；RELEASING 的 smoke test、签名实测块与「当前缺口」同步；design/README 的「正式实现」扩到 M1–M6；README / README.en / CONTRIBUTING / RELEASE-NOTES 的里程碑与状态同步。删除与 CONTRIBUTING 重复且含过期签名建议的 `OPEN_SOURCE.md`（同时从 `check-docs` 必需清单移除）。STATUS 的 Verification 由约 500 行收敛为「最近三轮 + 归档表」，Known gaps 去重为分组条目。
- **2026-12-09（M6-04 文案瘦身）** — 概览删掉「升级策略」卡片，收进「安装方式」的 `?` 提示；工具页与清单把解释收进提示，页尾免责段删除。诊断页刻意保留解释（它是解释页）。M6 四项全部 Done。
- **2026-12-09（M6-01 / M6-02 + M6-03 收尾）** — 新增 `Hint` 组件与 `.hint` 样式；首启未装 mise 改为三选一、已装收敛为一行状态；命令层新增 `plan_mise_download` / `install_mise_from_github`，一键安装真正可用。
- **2026-12-09（M6-03 引擎）** — 新增 `mise_install.rs`：查 release → 下载并校验 SHA-256 → 解压到 `%LOCALAPPDATA%` → 追加用户级 PATH；已存在则拒绝覆盖；传输失败回退 `curl.exe`。
- **2026-12-09（签名路线定案）** — 自签名发布，不申请 SignPath、不购买证书（ADR-0033）；发布说明补齐 SHA256 与证书指纹；修正安装包体积为 4,148,296 字节。
- **2026-12-09（修复 DECISIONS 冲突残留）** — 重建 ADR-0028/0029 被冲突标记吞掉的内容，顺序恢复；`check-docs` 增加冲突标记断言。
- **2026-12-09（工作区收尾）** — 清理 8 个工作树、11 个本地分支、10 个远程分支（38 GB → 4.1 GB），删前逐字节核对 `integration/m3-m4-m5` 与 `main` 一致，并为各分支头打了 `archive/*` 标签。
- **2026-12-08（第二波收口）** — 六条分支合并：M3-03/04/05、M4-02~M4-05、M5-02/03/04；集成态 158 单测 + 105 前端 + 真机 11 图全绿。
- **2026-12-08（并行开发）** — M3-01/02、M4-01、M5-01 三条工作树并行，独立端口与 identifier；合并 9 处冲突均为注册点。
- **2026-12-08（M2 收尾）** — M2-01 清单草稿、M2-02 版本/发行版、M2-03 预检、M2-04 单项安装、M2-05 批量与取消、M2-06 首启真实流程依次落地。
- **2026-12-08（设计系统）** — `ui/` 三层样式替换单文件样式，正文 12px 下限，`check-design` 进 CI（ADR-0015）。
- **2026-12-08（上线与 CI）** — 仓库公开、`main` 开分支保护（4 项必需检查 + enforce_admins）；CI 加缓存与取消，墙钟 130s → 105s。
- **2026-12-08（M0 签收）** — 确认工具优先、预设非套餐、统一清单；页面结构与导航冻结。
- **2026-12-07** — M1-01 脚手架、Magpie 原型改造、基于本机 mise 2026.12.4 验证 JSON 契约。

## Handoff

### 新窗口接手清单（按顺序做，10 分钟能进入状态）

1. 读 [AGENTS.md](../AGENTS.md) → 本文件 → [ROADMAP.md](ROADMAP.md) → [DECISIONS.md](DECISIONS.md)（重点 ADR-0012/0017/0020/0033/0034/0035）。
2. 确认环境可跑：`pnpm install` → `pnpm test:core`（168 单测 + 10 夹具）→ `pnpm test:ui`（108 项）→ `pnpm build` → `pnpm check`。
3. 想动 UI 前先读 [design/README.md](design/README.md) 与 `DESIGN-SYSTEM.md`：**先令牌、再组件、再页面**，否则 `check-design.mjs` 会拦颜色字面量与 <12px 字号。
4. 直接在 `main` 上开发会被拒绝（分支保护 + `enforce_admins`）：**建分支 → 提交 → 开 PR → 四作业绿 → squash 合并**。

### 本机特殊事项（踩过的坑，别重踩）

- **`gh` 已装但不在 PATH**：`E:\workspace\Program Files\GitHub CLI\gh.exe`，用绝对路径调用；已登录 `emoyoung`（`repo`/`workflow`）。
- **`git push` 需要代理**：`git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push`；不加会超时。
- **真机验证必须用 `--config` 传调试参数**：`pnpm tauri dev --config "E:/workspace/Code/github/mise-ui/.mise-ui/tauri.cdp.conf.json"`（含 `--remote-debugging-port=9223 --no-sandbox --disable-gpu`），再跑 `node tools/check-desktop.mjs`。直接用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 会导致 WebView2 创建失败（0x80004005）。这些参数**不得提交**。
- **不要两个会话同时改同一工作区**：并发协议见 [notes/PARALLEL-WORK.md](notes/PARALLEL-WORK.md)；开工前先 `git status`。
- **改依赖要带 `Cargo.lock`**：CI 用 `--locked`，lock 与 `Cargo.toml` 不一致会直接失败。

### 下一步的起点（发布线）

- **CSP 已完成，不要再改**：`tauri.conf.json` 的 `security.csp` 已是最小可用策略，`connect-src` 只放行 `ipc: http://ipc.localhost`，`style-src-attr 'unsafe-inline'` 是唯一放宽项。改动前先读 ADR-0028。
- **发布阻塞按 Next actions 走**：干净 Windows smoke test → draft 转 prerelease 验真实端点（M5-03 的 install/回滚）→ 更新 README 状态 → 正式发布 v0.1.0。
- **裸机复测**：本机已装 7 个工具，代表不了全新环境。找一台只装 mise（或不装）的 Windows：首启 → 一键安装或挑 node → 加入清单 → 统一安装 → `node -v`；重点看 `version: null`（最新版）在预检里判为 `new`，以及下载是否需要代理。
- **远端查询取消**：`ls-remote` 已有 30s 超时但界面没有「停止」；接 `Runner` 后复用 `taskkill /T /F`，并区分「用户取消」与「超时」文案。
- 验收写进本文件 Verification，并扩展 `tools/check-desktop.mjs`。

```text
Last verified: 2026-12-09 — main @ f8fdc30（PR #23 合并后）；cargo test 168 + 10 夹具；pnpm test:ui 108 pass；
              check-docs / check-design / check-prototype / build 全过；check-desktop 未跑（无新断言）
Next: 干净 Windows smoke test → draft 转 prerelease 验 endpoint 与 install/回滚 → 正式发布（M5-05）
Blocked by: 一台干净 Windows（smoke test 与 M6 未装分支）
Read first: docs/STATUS.md（本节 + Known gaps）, docs/RELEASING.md, docs/RELEASE-NOTES-0.1.0.md,
            docs/DECISIONS.md（ADR-0033 签名 / ADR-0034 一键安装 / ADR-0035 文案策略）
```

### 结构与边界速查

- `crates/mise-core/` — 契约层：`raw`（mise 原样字段）→ `model`（camelCase 只读模型，含派生 `edition`）→ `parse`；`basket.rs` 清单草稿；`preflight.rs` 预检分类（纯函数）；`install.rs` 单项计划与执行；`stream.rs` 流式执行/取消/超时；`batch.rs` 串行队列与事件；`ui_state.rs` 首启标记；`presets.rs` + `presets.json` 推荐组合；`project.rs` 项目配置解析与四态；`install_method.rs` 安装方式证据链；`shell_integration.rs` shell 四态；`lifecycle.rs` mise 自身安装/更新；`mise_install.rs` 一键安装（GitHub zip + SHA-256 + PATH）；`history.rs` 操作历史（SQLite）。
- `apps/desktop/src-tauri/src/lib.rs` — 命令层（28 条）：`detect_mise` / `list_tools` / `list_remote_versions` / `check_outdated` / `list_registry` / `list_presets` / `load_basket` / `save_basket` / `load_ui_state` / `mark_onboarding_done` / `preflight_basket` / `plan_install` / `install_item` / `plan_batch` / `start_batch` / `cancel_batch` / `detect_install_method` / `detect_shell_integration` / `scan_project` / `list_history` / `clear_history` / `export_history` / `plan_mise_install` / `plan_mise_update` / `execute_lifecycle` / `cancel_lifecycle` / `plan_mise_download` / `install_mise_from_github`。
- `apps/desktop/preview.html` + `apps/desktop/src/preview/` — 仅开发用的 UI 预览（`pnpm preview:ui`，端口 1421）：mock `invoke` 提供示例数据，命令桩按名注册在 `handlers` 映射里；不进生产构建，不调用 mise、不写草稿。
- `apps/desktop/src/` — `App.tsx`（外壳：取数、跨页状态、导航）、`appTypes.ts`、`pages/`（概览/工具/推荐组合/诊断/项目）、`features/`（onboarding / tools / basket / install / presets / lifecycle / updater）、`components/`（`Hint`、状态卡片）、`viewModel.ts`（纯逻辑，node:test 直接跑）、`api.ts`、`ErrorBoundary.tsx`。
- `apps/desktop/src/ui/` — 令牌与组件层，唯一样式来源；`styles.css` 只留页面级编排。
- `tools/` — `check-docs` / `check-design` / `check-prototype` / `check-desktop`（CDP 真机验收）。
- `docs/` — STATUS 放当前事实、ROADMAP 放计划、DECISIONS 放理由、CHANGELOG 放用户可见变化。**不要把同一句话抄三份。**
