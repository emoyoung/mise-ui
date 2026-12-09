# 项目状态

Last updated: 2026-12-09
Current milestone: M5 — 交付（M3 5/5、M4 5/5 完成；M5 3/5：只剩 M5-03 的 install/回滚验证与 M5-05 发布）
Overall: M0 100%；M1 100%；设计系统 100%（D-04 随任务进行）；M2 100%；M3 100%（5/5）；M4 100%（5/5）；M5 85%（M5-01/02/04 完成；M5-03 签名+时间戳+更新链路已实现并本地验到「下载验签」，剩 install/回滚/真实端点；M5-05 待发布）

## Current state

**能做什么**

- `pnpm tauri dev` 启动桌面壳，读取本机真实 mise，走通三个只读页：
  - 概览：版本 2026.12.4、平台、安装方式（独立安装）、shell 集成、7 工具 / 8 版本 / 7 激活、doctor 告警摘要。
  - 工具：8 行「版本 / 配置请求 / 安装路径 / 来源 / 状态」，可按工具、版本、来源过滤。
  - 诊断：安装方式与理由、可执行文件、数据/配置/缓存/shims 目录、shell、配置文件、告警全文（默认折叠）。
- 诊断页「检查更新」按用户点击调用 `mise outdated --json`，真实返回 2 项可升级（`github:can1357/oh-my-pi` 19.4.5→19.4.7、`pnpm` 12.7.0→12.27.0），不执行升级。
- 契约层：`cargo test -p mise-core` 71 项全绿（61 单测 + 10 夹具）；真实环境测试 3 项按需运行（`--ignored`）。
- 前端逻辑测试：`pnpm test:ui` 52 项全绿（文案、预检、安装计划、批量 reducer、首启平台与 registry 过滤等纯逻辑）。
- 清单核心（M2-01）：`Basket` / `BasketItem` / `Scope` 模型与草稿读写完成，规则见 ADR-0012（判重键、原子写入、损坏报错、读取归一）。
- 清单命令层与界面（M2-01 阶段 B）：`load_basket` / `save_basket` 走应用数据目录草稿；工具页每行可「加入清单」（7 列）；顶栏「安装清单」抽屉可逐项切换范围、移除，并显示草稿路径；草稿跨重启恢复（ADR-0014）。
- 草稿损坏时顶栏提示「需处理」，抽屉说明原因与文件位置并停用写入，工具页「加入清单」全部禁用，原文件不被修改。
- 工具详情（M2-02）：点击工具名打开抽屉，显示已安装版本（带发行版标签）；「加载可安装版本」按需调用 `mise ls-remote --json`，加载前不访问远端；同一工具有多个发行版时出现下拉框并说明「该工具有 N 个发行版」（只列前 6 个 + 总数），选定后才列出该发行版的版本（最多 40 条并标注总数）；失败显示原因与「重试」。实测 java 有 53 个发行版、4142 个可安装版本，选择 `corretto（170 个版本）` 后正确列出并以 edition 写入清单。
- 设计系统（D-01~D-03）：`apps/desktop/src/ui/` 三层样式（tokens / base / components）落地，颜色、字阶、间距、圆角、阴影全部令牌化，明暗两套；界面跟随系统主题。
- 预检分类（M2-03）：清单抽屉逐项显示「复用 / 新装 / 升级 / 需确认」徽标、判定原因与命令预览（`mise use --global …` / `mise install …`），顶部汇总「各项数量 / 需要下载几项 / 写入全局配置几项」。分类是 `crates/mise-core/src/preflight.rs` 的纯函数，命令层 `preflight_basket(basket, tools)` 只接收前端已有的 `mise ls` 快照，**不调用任何 mise 子命令**（ADR-0017）。
- 预检的两条硬约束已在真机断言：工具页加入的已装版本判为 `reuse`；工具详情里加入的远端版本绝不判为 `reuse`（实测 `java@corretto-27.0.1.1.4` → `upgrade`）。范围从全局切到仅安装时，命令从 `mise use --global …` 变为 `mise install …`，汇总的「写入全局配置」随之变为 0。
- 不确定性有独立出口：发行版不符 / 清单项缺发行版信息 / 目标版本低于已装版本 / 未指定版本 → `需确认`，并给出原因，不会被说成复用或升级。
- 单项安装（M2-04 阶段 A）：清单每项「安装这一项」→ 计划（命令 / 是否写配置 / 目标配置文件 / 执行前预检）→ 确认 → 执行 → 结果（退出码、用时、输出尾部）；成功后自动重读快照。`install_item` 执行前自己重读 `ls`，`requires_confirmation` 的项在核心层拦截未确认调用（ADR-0018）。
- 真机已验证：`maven@3.9.16` 全局写入成功（退出码 0、0.2s，计划面板显示目标 `E:\workspace\Env\Mise\config\config.toml`，输出 `tools: maven@3.9.16`）；`bun@1.4.4` 判为「需确认（版本回退）」并被要求确认，确认后因应用进程未走代理而下载失败，失败结果与 stderr 正确回传（见 Known gaps）。
- 批量安装（M2-05）：抽屉底部「统一安装 · N 项」→ 批量计划（逐项命令 + 复用/新装/升级/需确认 + 下载数与写配置数）→ 确认 → 串行执行：当前项、进度条、滚动日志（真实 mise 输出，按 `\r` 拆行、尾部 300 行）→ 汇总（成功/失败/取消/未执行）；失败项可重试，重试会重新出计划。
- 取消语义已在真机验证：取消后当前项记「取消」、剩余项记「未执行」，不计失败；Windows 用 `taskkill /T /F` 终止整棵进程树，下载子进程不会残留；同一时间只允许一个批次。
- 远端版本查询加了 30s 超时（超时即终止进程树并报超时错误），避免 `ls-remote` 网络卡住时界面无限等待。
- 首启真实流程（M2-06，ADR-0020）：首次启动展示一次性浮层，三步「检测 → 挑选 → 完成」；已装 mise 时显示版本与安装方式并直接进入挑选，未装时按当前平台给命令（Windows WinGet / macOS Homebrew / Linux 官方脚本 / 未知平台只给文档链接），可「复制命令」与「重新检测」，**不代替执行**。
- 首启挑工具接真实数据：新命令 `list_registry` 读 `mise registry --json`（本机实测 1084 条），按名称/别名/可执行文件过滤、列出前 24 条并给出「共 N 个」计数；选中后以「最新版本」加入清单（`sources = onboarding`），版本与发行版仍在工具详情里改，不新增第二套版本逻辑。
- 首启状态可重启保持：`app_data_dir/ui-state.json`（只存 `onboardingDone`），原子写入；缺失或损坏都按「首次启动」处理且不覆盖原文件，损坏时界面如实提示「记录读不出来」。侧栏「重新查看引导」可再次打开；标记只表示「看过引导」，不代表 mise 已安装。
- 首启可用性已双主题真机核对：深色冷启动停在「检测」并落盘标记；浅色下核对同一浮层与列表（WebView2）。
- 开发预览：`pnpm preview:ui`（端口 1421）用示例数据驱动同一套 React 组件，改代码即时生效；批量执行用最小事件桥（mock `plugin:event|listen`）模拟推送，便于观察界面状态机。不调用 mise、不写草稿，页面固定标注「示例数据」，与 `tauri dev`（1420）互不影响。
- 样式指南 `docs/design/styleguide.html` 由产品 CSS 构建生成（`node docs/design/build.mjs`），展示令牌、字阶、间距与全部组件，可直接复制标记。
- 规范文档 `docs/design/DESIGN-SYSTEM.md`（规则）与 ADR-0015（取舍）；`tools/check-design.mjs` 进入 `pnpm check` 与 CI。
- 界面可读性：正文字号由 9–11px 提升到 13/14px，12px 为下限；表格、卡片、按钮、徽章、抽屉按统一组件重做。
- 应用图标已生成（`>_` 占位标记），`cargo check` 与 `cargo build` 通过。
- 推荐组合（M3-01/M3-02）：侧栏「推荐组合」页按 全部/Web/Java/Python/Rust 过滤；5 个内置组合以数据形式内嵌（`crates/mise-core/src/presets.json`），结构校验随启动执行；每项可逐项「加入清单」（来源 `preset:<id>`），没有「全部安装」入口。
- 项目页（M5-01）：输入任意目录向上找项目根，读 `mise.toml` / `.tool-versions`（同工具 `mise.toml` 优先，ADR-0025），显示四态差异与来源文件，可复制 `mise use …`（项目级、复制不等于执行）；全程只读。
- 诊断页安装方式带证据链（M4-01）：路径命中的包管理器目录、`doctor` 是否有安装方式字段、`self_update_available` 取值三类证据，冲突时降级「不确定」（ADR-0022）。实测 mise 2026.12.4 的 `doctor --json` 无安装方式字段，故实际证据为「路径 + 自更新」两条。
- GitHub CI 四作业全绿：rust core、web build（含 `pnpm test:ui`）、docs/prototype、desktop shell（windows）。
- 原型 `docs/design/prototype.html` 仍可独立打开，走通首启/清单/预设全流程；**M0 已签收，页面结构冻结**。

**不能做什么**

- 一次安装是阻塞式命令、批量是串行队列：单项安装仍看不到实时日志（只有结果与输出尾部），批量才有流式日志；两者共用同一套计划与预检。
- 没有并行安装：N 项耗时线性叠加，这是 v0.1 的取舍（日志归属与资源控制优先）。
- 远端版本查询只有 30s 超时，还没有界面上的「取消远端查询」入口。
- 取消后可能出现「部分下载目录」：mise 会留下半个版本目录，需要 `mise uninstall <tool>@<version>` 清掉（本次验证后已清理）；界面暂不提供自动清理。
- 单项安装的输出只保留尾部（40 行 / 8000 字符）；要完整日志请走「统一安装」，批量路径才有流式事件。
- 预检结论只对当前 `mise ls` 快照成立（启动或上次「重新检测」时读取）；外部安装/卸载后需「重新检测」才会更新。
- 「需确认」不提供「静默按默认继续」：核心层对未确认调用直接返回 `InvalidArgument`，界面必须显式确认；批量里只要有一项需确认，整批都要确认。
- 预检的版本比较只看数字核心：`1.0.0-beta.2` 与 `1.0.0` 视为不同版本而非「更低」，也不排序预发布。
- 清单项的版本/发行版只能在**工具详情**里挑选后再加入；已有清单项不能在清单抽屉里改版本或发行版，只能移除后重加。
- 清单没有「清空全部」与撤销；损坏态没有一键重置（刻意，避免丢用户选择）。
- 草稿只在应用加载时读取：外部工具改动文件后需「重新读取」或重启才生效。
- 当前沙箱只有经本地 7897 代理才能访问 `github.com`；直接 `git push` 会被拦截，需显式指定代理；沙箱内没有 `gh` CLI。
- 无前端组件级测试（DOM 环境）；UI 回归依赖 CDP 脚本与纯逻辑单测。
- CI 中的 GitHub Actions 仍有 Node 20 弃用告警（仅告警，不影响通过）；需要时统一升级 action 版本。
- 托盘未实现；安装包与自动更新已实现（NSIS 按用户安装、minisign 验签、检查/下载/安装三分离），但产物只有本机自签名证书，未经受信任签名分发，SmartScreen 仍会拦截首次运行。
- 项目页是只读实现：只解析 `mise.toml` 的 `[tools]` 段与 `.tool-versions`，不写配置、不调用 mise、不联网；BOM 与非 UTF-8 配置尚未验证。
- 原型 `docs/design/prototype.html` 的视觉停留在 M0 版本（配色与字号），只作为流程证据；不随设计系统回写。
- 明暗两套主题都在 WebView2 真机看过：深色为默认（CDP 截图覆盖三页、抽屉、首启）；浅色在 WebView2 下核对过页面与首启浮层，但未逐页重跑一遍 CDP 断言。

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

同时决定：仓库**公开**；产品名与仓库名继续使用 `mise-ui`（公开发布前查商标）。

冻结：页面结构与导航（概览 / 工具 / 推荐组合 / 项目 / 设置 / 首启 / 托盘）。新增大块页面需先写 ADR。

签收时仍未决：Windows 包格式、代码签名预算、图标品牌资产、组件级前端测试。

## Next actions

M6（首次使用体验）在 2026-12-09 试用反馈后插到发布之前：先把「新用户不知道该先做什么」和「每步都有解释」解决掉，再发 v0.1.0。签名路线已定案（ADR-0033：自签名发布，不申请任何证书）。

1. **补 M6 的真机断言**：首启「未装 mise」分支需要一台没有 mise 的机器（或用干净账户）；本轮文案改动只有构建与静态校验，`check-desktop` 未覆盖新文案。
2. **M5-05 发布**：干净 Windows smoke test（[notes/smoke-test-clean-windows.md](notes/smoke-test-clean-windows.md)）→ draft 转 prerelease 验真实端点 → README 与正式发布。

## Verification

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
未跑：node tools/check-desktop.mjs（真机 CDP 断言）——首启缺 mise 分支需要一台
没有 mise 的机器，本机已装，无法覆盖该分支；已记入 Known gaps。
```

2026-12-09 一键安装引擎（M6-03）：

```text
cargo fmt --all -- --check → 通过
cargo test -p mise-core → 168 passed（158 + mise_install 10）+ 10 夹具
cargo test -p mise-core --lib mise_install::tests::downloads -- --ignored
  → ok，15.7s：下载 mise-v2026.12.5-windows-x64.zip 91.8 MB
    → SHA-256 与 GitHub digest 一致（57e7f70b…b63d6e）
    → 解压出 mise.exe 270.9 MB（临时目录，未写 %LOCALAPPDATA%，未改 PATH）
注意：该测试需要能访问 github.com；本机需 `HTTPS_PROXY=http://127.0.0.1:7897`，
沙箱默认注入的 62300 代理不放行 github（表现为 tunnel error / 502）。
```

2026-12-08 六条分支合并后的**最终集成态**（`integration/m3-m4-m5` = 6992126）：

```text
cargo fmt --all -- --check → 通过
cargo test -p mise-core → 158 单测（110 + shell 15 + history 12 + lifecycle 21）+ 10 夹具
pnpm test:ui → 105 passed / 0 failed
pnpm --filter @mise-ui/desktop build → 通过（JS 322.56 kB / gzip 96.78 kB）
node tools/check-design.mjs / check-docs.mjs → ok（24 个 md）
node tools/check-desktop.mjs --port 9337（identifier=verify-final，vite 1441）→ desktop check ok，11 张截图
→ 含首启三步、三页文案、工具表 7 列、清单加入/切范围/移除、预检复用与升级、
  推荐组合分类过滤与详情逐项取消、组合加入后计数 +1 再移除回到原值、
  诊断页 shell 四态与操作历史卡片、更新计划输出 `lifecycle update: true | mise self-update`
```

合并共解决 20 处冲突（8 个文件），无逻辑冲突；其中 6 处是 git 把共享的闭合花括号提到冲突区外导致的解析错误，逐个补回而不是删掉相邻块。

2026-12-08 应用更新链路（M5-03，本地端到端）：

```text
0.1.0 应用 + 本地测试端点（覆盖配置；dangerousInsecureTransportProtocol 仅测试用）
点「检查更新」→ available（0.2.0 + 说明）
点「下载」→ 载荷签名为 0.1.0 而端点称 0.2.0 → 失败，原样报
   The update was signed for version 0.1.0 but the update endpoint announced version 0.2.0
换成真 0.2.0 载荷（配置覆盖 version 构建）→ 下载 → downloaded
   界面：0.2.0 已下载并通过签名校验；装不装由你决定。
未验证：install() 实际替换、回滚、GitHub 真实端点（draft 不可读）
```

2026-12-08 版本号与时间戳（M5-03 / M5-04）：

```text
版本统一 0.1.0（package.json / tauri.conf.json / Cargo.toml）
tauri build --config .mise-ui/tauri.sign.conf.json（含 timestampUrl=digicert）
→ target/release/bundle/nsis/mise-ui_0.1.0_x64-setup.exe（2.89 MiB）
Get-AuthenticodeSignature → Status=UnknownError（自签名预期）
   SignerCertificate = CN=mise-ui self-signed / TimeStamperCertificate = DigiCert TSA
gh release create v0.1.0 --draft --target integration/m3-m4-m5 → 草稿已挂该安装包（未公开）
发现并修正：安装包名曾为 0.0.0，源自残留 version 字段
```

2026-12-08 多平台 CI（M5-02，run 48020291345，`workflow_dispatch` on `integration/m3-m4-m5`）：

```text
desktop shell (ubuntu-latest): success     ← WebKitGTK 4.1 + appindicator 依赖装齐后 cargo check 通过
desktop shell (macos-latest):  success
desktop shell (windows):       success
rust core / web build / docs:  success
```

只证明两侧能编译链接；运行时检测与工具清单仍需真机（见 Known gaps）。

2026-12-08 打包与签名（M5-04 / M5-03 第一步）：

```text
pnpm --dir apps/desktop exec tauri build
→ release 二进制编译通过；NSIS 首次打包因下载 nsis-3.13.zip 被代理掐断而失败
→ 手动下载解压到 %LOCALAPPDATA%\tauri\NSIS 后重跑：
   Finished 1 bundle: target/release/bundle/nsis/mise-ui_0.0.0_x64-setup.exe（2.14 MiB）
Get-AuthenticodeSignature（未签名构建）→ NotSigned
Get-AuthenticodeSignature（自签名构建）→ UnknownError
   SignerCertificate = CN=mise-ui self-signed, O=mise-ui, C=CN（指纹由 tools/sign-selfsigned.ps1 生成，不入库）
   TimeStamperCertificate = 空 → 未配 timestampUrl，记为发布阻塞项
```

2026-12-08 三条并行分支的**集成态**验证（本地分支 `integration/m3-m4-m5`，从 `7785f8c` 依次合并 m3 → m4 → m5）：

```text
合并冲突 9 处，全部是「注册点 + 末尾追加块」冲突，无逻辑冲突：
  core lib.rs / src-tauri lib.rs 的模块与 handler 表、appTypes 的 View 联合、
  App.tsx 的 nav 与 import、viewModel(.test).ts 的追加块、api.ts 与 mock.ts 的相邻插入、
  DECISIONS.md 两份 ADR 在同一条锚点交错（取一方整份后把另一份完整插回）
tsc --noEmit → 通过
pnpm test:ui → 75 passed / 0 failed（52 + m3:7 + m4:4 + m5:12）
cargo test -p mise-core → 110 单测（61 + 12 + 16 + 21）+ 10 夹具全绿
cargo fmt --all -- --check → 通过；cargo check（src-tauri）→ 通过
node tools/check-design.mjs / check-docs.mjs → ok
node tools/check-desktop.mjs --port 9328（identifier=dev.miseui.app.verify-integration，vite 1434）
→ desktop check ok，10 张截图（含推荐组合页断言）
CDP 直查侧栏顺序 → 概览 | 工具 · 7 | 推荐组合 | 项目 | 诊断；项目页可正常打开
```

2026-12-08 前端结构重构（ADR-0021）验证：

```text
pnpm --filter @mise-ui/desktop build（tsc + vite）→ 通过（46 modules，JS 282.82 kB / gzip 86.15 kB）
pnpm test:ui → 52 passed / 0 failed
node tools/check-design.mjs → design check ok（36 对令牌、颜色字面量 0、字号下限 12px）
node tools/check-docs.mjs → ok（16 文件、链接通过）
node docs/design/build.mjs → styleguide 56.4 KB（新增 .actions 组件类后重建）
node tools/check-desktop.mjs --port 9324（默认 identifier）→ desktop check ok，8 张截图
node tools/check-desktop.mjs --port 9325（identifier=dev.miseui.app.verify-m3，vite 1431）→ desktop check ok，9 张截图
→ 断言覆盖：首启检测步骤与落盘、概览文案、工具表 7 列、清单加入/切范围/移除、
  预检（远端 java@corretto-27.0.1.1.4 判 upgrade、已装 bun@1.4.5 判 reuse）、控制台 0 错误
```

真机启动前提：`additionalBrowserArgs` 必须带 `--no-sandbox --disable-gpu`，否则 WebView2 起不来 renderer（详见 `docs/notes/PARALLEL-WORK.md`）。

2026-12-08 M2-06（首启真实流程）验证：

```text
cargo fmt --all -- --check → 通过
cargo test -p mise-core
→ 单测 61 passed（新增 5 项 ui_state：缺失=首次启动、标记往返、
  损坏按首次启动且不改原文件、未知字段忽略、建父目录）
→ 夹具 10 passed；live 3 ignored
pnpm test:ui → 52 passed（新增 8 项：平台判断、未知平台不给命令、
  WinGet 权限说明、registry 排名/别名/bins 命中、空查询切片、
  计数文案、完成页「加入清单 ≠ 安装」）
pnpm build → tsc + vite 通过（CSS 27.89 kB / JS 281.35 kB）
node docs/design/build.mjs && node tools/check-design.mjs → ok
node tools/check-docs.mjs → ok（15 个 markdown，链接通过）

真机（WebView2 + CDP，深色；删除 ui-state.json 后冷启动）
node tools/check-desktop.mjs
→ 首启停在「检测」，显示 2026.12.4 / 独立安装
→ 点跳过 → load_ui_state.onboardingDone = true
→ 侧栏「重新查看引导」存在
→ 截图 9 张（含 app-onboarding.png）；控制台错误 0；desktop check ok
→ 顺带修掉脚本自身的竞态：Page.reload 是「已发起」而非「已完成」，
  原来等 `.app` 会匹配旧文档、后续点击落在旧 React 树（表现为「刷新后的工具表」超时）；
  改为先埋一个只存在于旧文档的标记再等新文档

真机手动（一次性脚本，不入库）
A. list_registry 实测 1084 条；挑工具页 24 行；搜索 python → 2 条
   （python、pulumi：后者 bins 含 pulumi-language-python）
B. 侧栏「重新查看引导」可再次打开浮层（误关可恢复）
C. 浅色（theme=Light，WebView2）逐屏核对检测与挑工具，截图 2 张；
   列表行在浅色下从「名称+描述+后端串」改为「名称一行 + 描述一行」
   后才对齐（长后端串会挤断名称，已修）
环境：安装清单为 0（basket.json 已清空）；未改动 mise 配置
```

2026-12-08 M2-05（批量安装 / 流式日志 / 取消）验证：

```text
mise x rust -- cargo fmt --all -- --check → 通过
mise x rust -- cargo test -p mise-core
→ 单测 56 passed（新增 9 项：取消标志粘滞/跨线程可见、尾部 60 行、
  批量汇总与下载/写配置计数、需确认计数、串行完成计数、
  取消后剩余项 skipped、取消项不计失败、已取消的批不再启动）
→ 夹具 10 passed；0 failed

pnpm test:ui
→ node:test 44 passed（新增 7 项：批量计划/确认/结果文案、
  reducer 的 started/line/finished/done、非运行态忽略行事件、
  批次级失败、日志环 300 行上限）

pnpm build → tsc + vite 通过；CSS 25.76 kB / JS 269.59 kB
node tools/check-design.mjs → design check ok
node tools/check-docs.mjs → docs check ok

真机（WebView2，CDP）：node tools/check-desktop.mjs
→ 批量计划面板：共 1 项 / 命令 / 确认执行；取消后清单不变（计划阶段零执行）
→ 截图 8 张；控制台错误 0；desktop check ok

真机手动（一次性脚本，不入库）
A. node@24.21.0 + maven@3.9.16（均仅安装）→ 计划「复用 2 · 下载 0 · 写配置 0」
   → 执行「全部完成：成功 2」，data-batch-outcome=success
B. bun@1.4.4（需确认）+ gradle@8.10.2 → 执行中点「取消执行」
   → 「已取消：成功 0 · 取消 1 · 未执行 1」，data-batch-outcome=cancelled
   运行中日志可见真实 mise 进度行（mise ░░░ 0/1 · 3.0s、downloading）
环境复原：config.toml sha256 未变（dae38f13…）；gradle 未安装；
   bun 仍只有 1.4.5；bun@1.4.4 半版本目录已 mise uninstall 清理
```

2026-12-08 M2-04 阶段 A（单项安装与全局写入）验证：

```text
mise x rust -- cargo fmt --all -- --check → 通过
mise x rust -- cargo test -p mise-core
→ 单测 47 passed（新增 6 项安装用例：全局/仅安装的 args 与目标文件、
  target_config 缺文件退化为目录、verify 需确认、未确认被拒、输出截断）
→ 夹具 10 passed；0 failed

pnpm test:ui
→ node:test 37 passed（新增 5 项：计划文案含命令与目标配置、仅安装不写配置、
  未知配置路径不猜、结果含退出码与用时、缺失退出码不编造）

pnpm build → tsc + vite 通过；CSS 24.60 kB / JS 260.76 kB
node tools/check-design.mjs → design check ok（颜色字面量 0、字号下限 12px）
node tools/check-docs.mjs → docs check ok

真机（WebView2，CDP）：node tools/check-desktop.mjs
→ 安装计划面板：显示 mise use --global … / 写入全局配置 / 执行前预检
→ 取消计划后清单项不变（计划阶段零写入）
→ preflight(installed): reuse · 共 1 项 · 复用 1；写入全局配置 1 项
→ 截图 7 张；控制台错误 0；desktop check ok

真机手动（一次性脚本，不入库）：
→ maven@3.9.16（全局）：计划显示目标 E:\workspace\Env\Mise\config\config.toml；
   结果「安装成功 · 退出码 0 · 用时 0.2s」，输出 tools: maven@3.9.16
→ bun@1.4.4（仅安装）：预检「需确认（版本回退）」→ 确认后 mise 下载失败
   （应用进程未走代理），结果正确回传 exit code 与 stderr，无崩溃
→ 环境已复原：config.toml 与备份 sha256 一致（dae38f13…）；bun 仍只有 1.4.5；
   验证用的 pnpm@12.27.0 / bun@1.4.4 已 mise uninstall

CLI 佐证（同一命令、带代理）：
HTTP_PROXY/HTTPS_PROXY mise install pnpm@12.27.0 → 12.9s 成功装好
（说明应用内失败是网络环境而非实现问题）
```

2026-12-08 M2-03（预检分类）验证：

```text
mise x rust -- cargo fmt --all -- --check
→ 通过

mise x rust -- cargo test -p mise-core
→ 单测 41 passed（新增 13 项预检用例：复用 / 配置未下载 / 发行版不符 / 发行版未知 /
  升级 / 版本回退 / 新装 / 未指定版本 / 大小写与命令拼接 / 汇总）；
  夹具 10 passed（新增 1 项：用真实 ls 快照断言 reuse + upgrade + new）
→ 0 failed

pnpm test:ui
→ node:test 32 passed（新增 12 项：四态标签与语气、八种原因文案、截断、汇总、按判重键索引）

pnpm build
→ tsc --noEmit + vite build 通过；CSS 23.68 kB（gzip 4.78 kB），JS 257.32 kB（gzip 79.35 kB）

node docs/design/build.mjs && node tools/check-design.mjs
→ styleguide.html 51.1 KB（内联产品 CSS）；design check ok（令牌 36 对、颜色字面量 0、
  字号下限 12px、!important 0）

mise x rust -- cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
→ 通过（新增 preflight_basket 并注册进 invoke_handler）

pnpm tauri dev --config <本地 cdp 覆盖配置>（真机 WebView2，深色）
node tools/check-desktop.mjs
→ preflight(remote): upgrade | mise use --global java@corretto-27.0.1.1.4
→ preflight(installed): reuse | mise use --global bun@1.4.5 |
  共 1 项 · 复用 1；需要下载 0 项，写入全局配置 1 项。
→ 范围切到「仅安装」后命令变为 mise install、汇总「写入全局配置 0 项」
→ 控制台错误 0；未捕获异常 0；截图 6 张；desktop check ok

同一套断言在浅色主题下复跑（--out .mise-ui/shots-light）
→ desktop check ok，汇总条、徽标、命令与说明无重叠/截断，绿色「复用」在浅色底上清晰
```

2026-12-08 CI 提速（PR #3，缓存 / 取消 / 超时 / action 升级）验证：

```text
改前基线（main，run 47982007730）
docs / prototype   7s
web build         13s
rust core         31s      cargo test 13s
desktop          130s      cargo check 95s   ← 墙钟天花板

改后第一次运行（缓存未建立，run 47988797993）
docs 10s / web 32s / rust core 26s / desktop 167s
→ cargo check 93s，另加缓存保存 20s；首次必然不快，属预期

改后第二次运行（缓存命中，run 47989228374，四项全绿）
docs / prototype   5s
web build         27s
rust core         10s      cargo test 2s（13s → 2s）
desktop          105s      cargo check 25s（95s → 25s），缓存恢复 17s
→ 墙钟 130s → 105s（−19%）；cargo check −74%

观察：pnpm/action-setup@v6 在 Windows 上 19–27s，而 v4 历史上是 9–10s；
两次同版本运行分别为 19s 与 27s，暂判为下载 pnpm 的网络波动，未做进一步优化。

合并到 main 后的首次运行（run 47989964826）
→ desktop 164s：缓存步骤仅 2s（未命中）、保存花 24s、cargo check 88s
→ 原因：GitHub Actions 缓存按 ref 隔离，PR 的缓存作用域是 `refs/pull/N/merge`，
   `main` 不能复用，必须自建一次（`gh api .../actions/caches` 可见 main 与 pull/3
   各持一份 278MB 的 rust-desktop 缓存）
→ 预期 main 的下一次运行回落到约 105s，需一次后续合并确认

后续合并确认（run 47990738915，main = 9116c97）
docs 9s / web 22s / rust core 11s / desktop 108s → 墙钟 111s
→ 符合预期：main 自建缓存后回落；PR 缓存不复用属 GitHub 的模型，不是缺陷
```

2026-12-08 M2-02（工具详情 / 版本 / 发行版）验证：

```text
mise x rust -- cargo test -p mise-core
→ 单测 28 passed（edition 5 项）；夹具 9 passed；0 failed

pnpm test:ui
→ node:test 20 passed（新增：多段发行版名、摘要截断与总数、发行版排序、数值倒序）

pnpm build
→ tsc --noEmit + vite build 通过；CSS 22.90 kB / JS 254.20 kB

node docs/design/build.mjs && node tools/check-design.mjs
→ design check ok（令牌 36 对、颜色字面量 0、字号下限 12px、!important 0）

mise x rust -- cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
→ 通过

pnpm tauri dev --config <本地 cdp 覆盖配置>（真机 WebView2）
node tools/check-desktop.mjs
→ tools: 8 行，7 列；单元格横向溢出 0
→ 工具详情：加载前无远端结果 → 点「加载可安装版本」→ 摘要「该工具有 53 个发行版…」
→ 下拉首项为占位、未选时无版本列表且有原因说明 → 选 corretto（170 个版本）后列表出现
→ 加入清单后顶栏计数 1，发行版选择未被重置
→ 关闭抽屉；失败路径 invoke(list_remote_versions, 不存在的工具) 回传 mise 原因（非静默空列表）
→ 截图 6 张（新增 app-tool-detail.png）；控制台错误 0
→ desktop check ok
```

2026-12-08 设计系统（D-01 ~ D-03）验证：

```text
node docs/design/build.mjs
→ prototype.html 137.8 KB（结构未变）；styleguide.html 48.9 KB（内联产品 CSS）

node tools/check-design.mjs
→ design check ok（主题成对令牌 36 个；颜色字面量 0；字号下限 12px；!important 0）

负向测试：向 components.css 注入 `font-size: 10px` 与 `color: #ff0000`
→ design check failed，命中 3 条（颜色字面量 / 10px 字号 / 样式指南不同步）；还原后重新 ok

pnpm check
→ docs check ok（15 markdown files）；design check ok；prototype check ok（137.8 KB）
→ tsc --noEmit + vite build 通过；CSS 21.93 kB（gzip 4.54 kB），JS 248.10 kB（gzip 76.81 kB）

pnpm test:ui
→ node:test 15 passed

界面核对：本机无头 Chromium，1280 宽，内联与应用完全相同的 CSS（`.mise-ui/preview.html`，不入库）
→ 深色概览 / 深色工具表 / 浅色概览 / 清单抽屉 / 空状态与错误态 五种状态截图逐项核对：
  无 12px 以下文字、无元素重叠或溢出，路径按分隔符换行，抽屉分段控件与页脚按钮对齐
→ 未在 Tauri/WebView2 真机复验（见 Known gaps）
```

2026-12-08 阶段 C 起步（M2-02 命令层）验证：

```text
mise x rust -- cargo fmt --all -- --check
→ 通过

mise x rust -- cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
→ 通过（新增 list_remote_versions 命令并注册进 invoke_handler）

node tools/check-docs.mjs
→ docs check ok

实测 mise ls-remote --json python → [{version, created_at}]，无 edition 字段
实测 mise ls-remote --json jdk    → ERROR jdk not found in mise tool registry
git push origin feat/m2-basket-ui → 7d13e78..2564cef（fast-forward，无强推）
```

2026-12-08 阶段 B（M2-01 收尾）验证：

```text
mise x rust -- cargo fmt --all -- --check
→ 通过

pnpm test:core   (mise x rust -- cargo test -p mise-core)
→ 单测 24 passed；夹具 9 passed；0 failed（live 3 项默认 ignored）

pnpm test:ui
→ node:test 15 passed（新增 8 项：范围文案、判重键/规格、来源合并、发行版分项、
  空工具名与裁剪、排序、移除/改范围、摘要）

pnpm build
→ tsc --noEmit + vite build 通过；dist JS 248.09 kB（gzip 76.79 kB）

mise x rust -- cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
→ 通过（新增 load_basket / save_basket）

node tools/check-docs.mjs        → docs check ok
node tools/check-prototype.mjs   → prototype check ok（137.8 KB）

node tools/check-desktop.mjs
→ tools: 8 行，列 工具/版本/配置请求/安装路径/来源/状态/清单
→ 清单：加入 1 项 → 范围切到「仅安装」→ 说明立即更新 → 刷新后仍在 → 移除后顶栏计数归零
→ 「统一安装」保持禁用；草稿路径已展示；控制台错误 0；未捕获异常 0；截图 5 张
→ desktop check ok

node tools/check-desktop.mjs --keep-basket
→ basket kept: bun@1.4.5 (installOnly)
→ 落盘核对：%APPDATA%\dev.miseui.app\basket.json = schemaVersion 1 / scope "installOnly" / sources ["tools"]

退出应用进程后重新 pnpm tauri dev，再跑：
node tools/check-desktop.mjs --expect-item bun@1.4.5
→ desktop check ok（草稿、范围与范围说明在重启后完整恢复）

一次性脚本 .mise-ui/corrupt-check.mjs（不入库，验证 ADR-0012/0014 的损坏路径）
→ 写入截断 JSON 后刷新：顶栏「安装清单 · 需处理」；抽屉提示「清单草稿已损坏 / 已停用写入 / 原文件未被修改」并给出路径
→ 工具页 8 个「加入清单」全部禁用；磁盘文件字节未变；恢复内容后「重新读取」回到 1 项
→ corrupt check ok

收尾：node tools/check-desktop.mjs → 草稿清空（items: []）
```

本机调试备注：本次仍需在本地 CDP 覆盖配置里临时追加 `--no-sandbox --disable-gpu` 才能启动渲染进程（参数不提交，见 Known gaps）。

2026-12-08 全量验证（M1 收口）：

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
→ desktop check ok；截图写入本机 docs/design/app-*.png（含真实路径，已 gitignore，不入库）
```

公开前脱敏（2026-12-08）：

```text
docs/design/src/{index.html,overlays.html,js/data.js} 与 prototype.html
→ 本机 mise 数据/配置目录统一改为 `C:\Users\dev\AppData\Local\mise\*`
→ 16 张原型截图按脱敏后的数据重新生成；4 张交互态截图核对无本机路径后保留
→ 扫描已跟踪文本文件：本机用户名目录、E 盘工作区路径、令牌前缀均 0 命中
```

GitHub CI（run `47972607921`，2026-12-08）：

```text
rust core               ✓ 17s   （cargo fmt --check + 33 项测试）
web build               ✓ 18s   （tsc + vite + pnpm test:ui 7 项）
docs / prototype        ✓ 15s   （构建 + 链接检查 + 产物与源码一致）
desktop shell (windows) ✓ 2m18s （前端构建 + cargo check）
```

首次推送（run `47972082407`）时 `rust core` 失败：`finds_binary_through_pathext`
只创建 `mise.cmd`，在 Linux 上找不到裸文件名；已改为跨平台写法（提交 `65a69eb`）。

关键修复证据（修复前失败、修复后通过）：

```text
修复前：cargo test -p mise-core → parses_ls_json_with_optional_fields FAILED
        left: None, right: Some("latest")
修复后：mise ls --json 的 requested_version / install_path / source 全部解析成功
        （夹具断言 + live 测试双重覆盖）
```

## Known gaps

- **本轮（并行开发）未验证项**，不要把下列当成已完成：① BOM / 非 UTF-8 的项目配置（非 UTF-8 会报 Io 错误卡片，BOM 可能让首行 `[tools]` 识别失败）；② 浅色主题未逐屏核对，只有深色截图与断言；③ WinGet / Scoop / Homebrew 的真实机器只有单测，本机是独立安装；④ 复制命令的「真人手点」未验，只用 CDP 可信点击；⑤ `check-desktop` 尚未覆盖「组合加入清单」的点击（会改草稿并破坏 `--keep-basket` 流程，留到 M3-04）。
- **M4-01 的能力上限**：mise 2026.12.4 的 `doctor --json` 没有安装方式字段，证据实际只有「路径特征 + `self_update_available`」；刻意不查 `winget list` / `scoop list` / `brew list`，所以装在非常规目录的包管理器安装会判「不确定」。要提升需在 M4-03 加包管理器可用性探测并解决结果过期问题。
- **本机 git 传输需显式代理（2026-12-08）**：默认环境代理会让 git 报 `schannel: server closed abruptly`。用 `git -c http.proxy=http://127.0.0.1:7897` 即可推送（已实测，PR #12~#15 由此建立）。`gh` 用默认代理正常。不要用关闭 TLS 校验的方式绕过。
- **新增依赖的构建成本（2026-12-08）**：`rusqlite` 的 `bundled` 会在本机编译 SQLite C 代码，空 target 冷跑 `cargo check -p mise-core` 约 3 分钟；CI 冷缓存同样多一次。要求本机有 C 编译器（Windows = MSVC），已写进 README/CONTRIBUTING。
- **CSP 只在 Windows WebView2 实测（2026-12-08）**：macOS/Linux 的 `ipc://localhost` 是按 Tauri 源码 scheme 写的，未在真机验证；dev 模式不注入 CSP，只能在打包产物上验证。
- **真机 CDP 验收的固定坑（2026-12-08 已在本次闭环）**：`additionalBrowserArgs` 只写 `--remote-debugging-port` 时，WebView2 起不来 renderer——窗口在、dev server 200，但 `/json/list` 只有 `url: ""` 的 page 目标，`Runtime.evaluate` 超时，`check-desktop` 报「没有可用的页面目标」。必须加 `--no-sandbox --disable-gpu`。这条此前被误判为「覆盖 identifier/devUrl 导致」，实际两者都能覆盖。配方与端口分配见 `docs/notes/PARALLEL-WORK.md`。
- **`check-docs` 不检查合并冲突标记（2026-12-09）**：`docs/DECISIONS.md` 自 #16 起带着两处未解决的 `<<<<<<<` / `=======` / `>>>>>>>`，ADR-0028 的 Evidence 段被吞、ADR-0029 被挪到文件末尾，而 `check-docs` 一直报 ok。原因是它只校验标题与相对链接，不做内容完整性检查。已手工修复（见 Session log）；若要防回归，应在 `tools/check-docs.mjs` 里加一条「全文不得出现冲突标记」的断言。
- `ToolVersion` 曾同时承担反序列化与序列化职责，已按 ADR-0010 拆分；新增 mise 命令时必须沿用 raw/model 分层。
- 清单项的版本/发行版只能在工具详情里挑选后加入；清单抽屉内不能改已有项的版本/发行版（需移除重加）。
- 工具详情的可安装版本只显示每个发行版最新 40 条，且只能按发行版切换、不能二次搜索；大工具（java 4142 条）需要 M2-03 之后补搜索或分页。
- **发行版没有独立字段**：`mise ls-remote --json` 只返回 `version` + `created_at`，发行版编码在版本前缀（`pypy2.7-7.3.4`、`cpython-3.12.0`、`temurin-21.0.1`）；`registry` 中也没有 `jdk` 这类别名（实测报 `jdk not found in mise tool registry`）。规则已由 ADR-0016 定为前缀解析（不维护白名单），并锁定测试；工具详情已按此规则给出发行版下拉（多个发行版时必须显式选择）。
- CI 的 Windows 作业仍是墙钟上限（缓存命中后 105s，其中 `cargo check` 25s、缓存恢复 17s、`pnpm/action-setup` 19–27s）。改动依赖会让缓存失效并回到 ~167s。
- **缓存按 ref 隔离**：PR 上建立的缓存作用域是 `refs/pull/N/merge`，合并后 `main` 不能复用，会先重建一次（实测 164s）再恢复常态（2026-12-08 已确认 main 后续运行 111s）。这不是缺陷，是 GitHub 的缓存模型；排查"合并后变慢"时先看 `Cache cargo registry and target` 步骤是否只有 2s（未命中）。
- **预检只对快照成立**：分类吃的是启动或上次「重新检测」时的 `mise ls`，外部装/卸后结论会过期；界面已写明依据，但没有自动失效标记。
- **应用内真实下载未在本机验证**：本机访问 GitHub 需代理，应用进程未配置代理，`mise install <新版本>` 会失败（同一命令在 CLI 配代理后 12.9s 成功）。这是环境限制，不是实现缺陷；下一次验证用 `HTTP(S)_PROXY` 启动 `tauri dev`。
- **单项安装仍无流式日志**：单项是阻塞式命令 + 尾部输出（40 行 / 8000 字符）；流式与取消只做在批量路径上。
- **取消会留下半版本目录**：mise 会保留部分下载，需要手工 `mise uninstall <tool>@<version>`；界面没有清理入口。
- **安装后不自动清空清单**：装完仍保留该项（徽标变「复用」），是否自动移除留待与 M2-05 的批量语义一起定。
- **装 pnpm 自身会改变开发用的 pnpm**：`mise install pnpm@X` 会让 `pnpm` 别名指向新版本；若安装中断，别名可能指向半个目录，导致 `pnpm` 启动挂起（本次实测踩到，`mise uninstall pnpm@X` 后恢复）。验证 pnpm 相关改动时必须先确认别名指向。
- **「需确认」只有一次性确认**：单项与批量都要求显式确认，但没有「记住这次选择 / 从清单移除」的后续动作。
- **版本比较是启发式**：只比数字核心（去发行版前缀、预发布与构建后缀、裁尾零），`1.0.0-beta.2` 与 `1.0.0` 视为「另一个版本」而不是更低；无法解析时不排序也不宣称更高。
- **复用只看 `install_path`**：mise 的 `installed` 字段与路径理论上可能不同步，当前以路径为准（ADR-0017）；若将来出现「installed=true 且无路径」，会被判为新装而不是复用。
- 文档类改动仍会触发整轮 CI（含 Windows 105s）：因为这些作业是 `main` 的必需检查，用 `paths-ignore` 跳过会让 PR 卡在"等待检查"。这是刻意取舍。
- `pnpm/action-setup@v6` 在 Windows 上比 v4 慢约 10–17s，暂判为网络波动；若要优化需试验 corepack 方案（会与 `setup-node` 的 pnpm 缓存顺序冲突，收益不确定）。
- `list_remote_versions` 无缓存、无超时、无取消：每次展开都重新请求远端（java 实测 4142 条、约 2–5 秒），不阻塞界面但无法中途取消；超时/取消属 M2-05。
- 发行版解析是启发式的：多段发行版按「遇到版本段才停」累积，若某个工具出现「全字母版本号」（如 `nightly`）会被判为无发行版；新增契约时需补测试而非改规则。
- 抽屉的全局范围说明展示 `doctor.dirs.config` 目录，未展示具体配置文件名；安装前的目标文件与当前值展示属于 M2-04。
- 清单没有「清空全部」与撤销；损坏态只能手工修复文件后「重新读取」。
- 草稿只在应用加载时读取，不监听外部修改。
- 抽屉已有焦点陷阱（`focus.ts` 的 `useDialogFocus`：打开移入面板、Tab/Shift+Tab 在面板内循环、Escape 统一分发、关闭还原到触发按钮），背景用 `inert` 且只作用于面板祖先链之外的兄弟节点；但没有屏幕阅读器实测。
- 未激活版本没有 `source`，界面显示 `—`；这是 mise 的真实输出，不要补零值。
- doctor 告警可能包含数十行 PATH 列表：概览只显示标题行，诊断页折叠全文。
- 只读更新检查会访问 registry 网络端点，耗时取决于网络；无超时与取消（M2-05 统一处理）。
- 本机调试注意：仅用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port` 启动会出现 WebView2 创建失败（0x80004005）或渲染进程不启动；改用 `--config` 传 `additionalBrowserArgs`，必要时临时加 `--no-sandbox --disable-gpu`。这些参数不得提交。
- 无屏幕阅读器实测；窄窗口已适配到 900×640（原 `body` 最小 960px 已移除，`.app` 行高改为 `minmax(0,1fr)` 让 `.content` 自己滚动）。
- `tauri.conf.json` 已收紧 CSP：`connect-src` 只放行 `ipc: http://ipc.localhost`，`style-src-attr 'unsafe-inline'` 是唯一放宽项（批量进度条用内联宽度），放在 `attr` 而不是 `style-src`。但只在 Windows WebView2 打包产物上验证过——dev 模式不注入 CSP；macOS/Linux 未验。图标仍为占位资产。
- 设计系统的视觉核对用无头 Chromium 完成，未在 WebView2 真机复验；字号/字体的最终观感需要一次真机确认（`pnpm tauri dev`）。
- 原型（M0）视觉已过期：与新产品界面不再一致。刻意保留为流程证据；若要统一需重生成 16 张截图。
- 组件级前端测试仍缺失；设计校验只覆盖 CSS 层（令牌、字号、字面量），不覆盖渲染结果。
- `main` 已开启分支保护（2026-12-08）：必须 PR 且 4 项检查通过，禁止强推与删除；`enforce_admins` 已开启，维护者同样走 PR。
- 未确定 Windows 安装包格式与签名预算；自动更新只有文档。

## Open decisions

| 问题 | 推荐 | 需要谁决定 |
| --- | --- | --- |
| Windows 包格式 | 先 NSIS，企业需求出现再 MSI | 维护者 |
| 代码签名证书 | 公开 beta 前购买；先评估 Azure Trusted Signing 等按月方案 | 维护者/预算 |
| 图标资产来源 | 当前为 `>_` 占位；Beta 前替换品牌资产 | 产品/设计 |
| 组件级前端测试 | 需要 DOM 时再评估 Vitest + Testing Library | 架构 |
| 英文文档时机 | MVP 前补 README/CONTRIBUTING 摘要 | 维护者 |

已关闭：产品/仓库名（沿用 `mise-ui`）、仓库可见性（公开）、清单草稿持久化（本地 JSON，ADR-0012）、项目页复制命令（ADR-0013）、发行版如何确定（前缀解析 + 按数据决定下拉，ADR-0016）、预检如何分类（四态纯函数 + 快照由前端传入，ADR-0017）。

## Task snapshot

任务状态与验收标准以 [ROADMAP.md](ROADMAP.md) 为唯一来源，本文件不再复制一份——此前那张表已漂移到 19 行与代码不符（M2-06 至 M5-04 都还写着 Not started）。

当前汇总：M0 / M1 / M2 / M3 / M4 全部 Done；M5 3/5 Done（M5-03 In progress、M5-05 Not started）。

跨切面缺口：无托盘；图标为占位资产；无屏幕阅读器实测；CSP 只在 Windows 打包产物上验证。其余见上文 Known gaps。

## Session log

- **2026-12-09（M6-04 文案瘦身）** — 概览页删掉整张「升级策略」卡片（4 行路径 + 一段说明），升级策略收进「安装方式」的 `?` 提示；工具页把「加入清单只记录不执行」收进标题提示、删掉页尾免责段；安装清单把「预检依据快照」与「草稿仅本机不上传」收进提示，底部只留路径。**诊断页刻意不动**：它是解释页，细节留在那里才是对的（ADR-0035 第 1 条针对的是入口页与操作流程）。M6 四项全部 Done。
- **2026-12-09（M6-01 / M6-02 + M6-03 收尾）** — 新增 `Hint` 组件与 `.hint` 样式（悬停/聚焦出气泡、`aria-describedby` 关联、零依赖）；首启「未装 mise」重构为三个选择（一键安装 / 复制命令自己装 / 稍后再说），删掉关系说明、原始报错与整块生命周期面板；「已装」收敛为一行状态 + 主按钮，检测细节进提示。命令层新增 `plan_mise_download` / `install_mise_from_github`（进度事件 `mise-install://progress`），一键安装真正可用。写 ADR-0035；同步 PRODUCT、CHANGELOG、DESIGN-SYSTEM 与 ROADMAP。**未做**：全站文案瘦身（M6-04）；真机 CDP 断言未跑（本轮只到构建与纯逻辑测试）。
- **2026-12-09（M6-03 一键安装引擎）** — 新增 `crates/mise-core/src/mise_install.rs`：查 GitHub 最新 release → 选 `windows-{arch}.zip` → 边下边算 SHA-256 并与 `digest` 比对 → 只解压 `mise/bin/mise.exe` 与 `mise-shim.exe` 到 `%LOCALAPPDATA%` → 追加**用户级** PATH；目标已存在 `mise.exe` 时拒绝执行，不覆盖。传输优先 reqwest，失败回退系统 `curl.exe`（实测经代理时 reqwest 会在拿到响应头前被断连）。新增 10 项单测 + 1 项 `#[ignore]` 真实链路测试（下载 → 校验 → 解压到临时目录）。写 ADR-0034，把 WinGet 移出推荐位；ROADMAP 新增 M6 里程碑。**未做**：命令层与界面接入（下一步）。
- **2026-12-09（签名路线定案）** — 产品负责人确认：**自签名发布，不申请 SignPath，也不购买证书**（新增 ADR-0033，取代 ADR-0026 第 2 条的 SignPath 部分）。SmartScreen 拦截作为已接受的代价保留，信任依据改为「SHA256 + 证书指纹 + 可复现构建」。发布说明据此补齐可校验信息：安装包 SHA256 `43d1d36b…bfcca`、证书指纹 `C8377B34…8E13D`、`Get-FileHash` 校验命令，并把已知问题 1 写清「签名保证的是更新可验签，不是用户不被警告」。顺带修正安装包体积：原文写 2.89 MiB，草稿产物实际为 4,148,296 字节（约 3.96 MiB）。
- **2026-12-09（修复 DECISIONS 冲突残留）** — `docs/DECISIONS.md` 从 #16 起就带着两处未解决的冲突标记：ADR-0028 的 Evidence 段被吞掉，ADR-0029 整段被挪到文件末尾、且与 ADR-0028 共用一个 `**Date:**` 头。按归档分支 `archive/shell-hardening` 与 `archive/m4-lifecycle2` 的原文重建，ADR 顺序恢复为 0027 → 0028 → 0029 → 0030 → 0031 → 0032 → 0033，六段齐全。`check-docs` 不检查冲突标记，这是它漏掉此类问题的原因，已记入 Known gaps。
- **2026-12-09（工作区收尾 + 状态刷新）** — 并行开发留下的工作树与分支已清理：8 个工作树、11 个本地分支、10 个远程分支全部删除，`mise-ui` 从 38 GB 降到 4.1 GB（回收 33.9 GB，几乎全是各自的 `target/`）。**删除前先证明不丢代码**：`integration/m3-m4-m5` 的树与 `main @ a43d7b0` 逐字节一致（`git diff` 为空），各特性分支的产物（`presets.rs` / `lifecycle.rs` / `project.rs` / `history.rs` / `shell_integration.rs` / `pages/` / `focus.ts` / `ErrorBoundary.tsx`）在 main 中逐项核到；并为 11 个分支头打了本地 `archive/*` 标签，squash 前的原始提交仍可追溯。清理时 1344 个 pnpm junction 已核验目标全在各自工作树内部（无共享存储），按「只删链接、不穿透目标」处理，未使用递归删除。顺带修掉草稿发布 `v0.1.0` 指向已删除的 `integration/m3-m4-m5`（改指 `main`，标签名被 GitHub 重置后已改回，产物 `setup.exe` + `.sig` 完好）。文档同步：Next actions 从已完成的 M3/M4 条目换成发布线 4 项；修正 6 处与代码不符的陈述（`bundle.active=false`、项目页「仍为原型」、CSP 为 null、抽屉无焦点陷阱、窄窗口未适配、发行版 UI「仍待接入」）；`## Task snapshot` 那张已漂移到 19 行不符的重复表改为指向 ROADMAP（AGENTS.md 明确禁止把计划抄进 STATUS）。`node tools/check-docs.mjs` ok。
- **2026-12-08（与 main 对账）** — `main` 上的 #10（M2-06 首启）与 #11（文档）与本分支是**同一功能的另一份实现**：本分支已包含 `mark_onboarding_done` / `load_ui_state` / `OnboardingOverlay` / `onboardingDone` 全部要点，且在其上加了 LifecycleGuide、组合带入与焦点陷阱。合并 `origin/main` 时 11 处冲突按「本分支是超集」处理：代码文件取本分支；文档取本分支后补本条记录。合并后 tsc / 158 单测 / 106 前端用例全绿。
- **2026-12-08（第二波收口）** — 六条分支合并完成：M3-03/04/05、M4-02/03/04/05、M5-02（双平台 CI）、M5-03（自签名链路）、M5-04（NSIS 安装包 + 英文文档）。最终集成态 158 单测 + 105 前端用例 + 真机 11 图全绿。**仍未做**：M5-04 的已知问题与发布说明、M5-03 的时间戳与更新验签/回滚（需先有一次真实发布）、M5-05 发布本身；M4-02/03 的执行路径只验证了拒绝与降级分支，没有真跑安装或更新（按约束）。
- **2026-12-08（并行第二波）** — 交付 M3-03/04、M4-04、M4-05、壳硬化与打包配置：组合详情支持逐项取消、批量加入只写一次草稿、来源转人话；shell 诊断给出四态与证据且不碰 profile；操作历史落 SQLite（`rusqlite bundled`，新增 C 编译前置，见 CONTRIBUTING）；CSP 收紧并在 `tauri build --no-bundle` 产物上做过正控探针（内联 script/style 被拦、`style` 属性仍可用、IPC custom protocol 未回退）；顺带修掉 `.app` grid 行高导致「滚的是窗口而非内容区」的真实缺陷；`bundle.active=true` + NSIS 按用户安装 + 英文文档。合并态新增：core 145 单测、UI 88 用例（含并行流各自新增）。
- **2026-12-08** — 并行开发落地并集成收口：三条工作树同时推进（`feat/m3-presets` 做 M3-01/M3-02、`feat/m4-lifecycle` 做 M4-01、`feat/m5-project-scan` 做 M5-01），每棵树独立端口与 identifier（1431/9325、1432/9326、1433/9327），只读验证并行、写入验证未触发。集成在本地 `integration/m3-m4-m5` 上按 m3 → m4 → m5 顺序合并，9 处冲突全是注册点与末尾追加块，无逻辑冲突。合并态：110 单测 + 10 夹具、75 前端用例、真机 10 图全绿。顺手修掉两处结构性成本：`preview/mock.ts` 的命令分发由 `switch` 改为按名注册的映射（三次合并都撞同一处），顶栏与侧栏的阶段文案收敛为 `APP_PHASE` 常量（M2 完成后两处都还写着 M2）。文档补齐 ADR-0022 / 0023 / 0024 / 0025 与 PRODUCT、ROADMAP、CHANGELOG。
- **2026-12-08** — 前端结构重构（ADR-0021）：`App.tsx` 2094 → 519 行，页面拆到 `pages/`、功能组件拆到 `features/`、通用卡片拆到 `components/`、跨页类型集中到 `appTypes.ts`；新增 `ErrorBoundary`（渲染异常降级为可重载、可复制诊断的卡片，不再白屏）与通用 `.actions` 组件类；写 ADR-0021 与 `docs/notes/PARALLEL-WORK.md`（工作树/端口/identifier/文档单写者），同步 ARCHITECTURE 目录与 AGENTS 目录约定；`tsc + vite build` 通过、`pnpm test:ui` 52 项全绿、`check-design` ok、`docs/design/build.mjs` 重建样式指南；`check-desktop` 真机两轮均 ok（默认 identifier 与隔离 identifier 各一次）。
- **2026-12-08** — M2-06 完成（首启真实流程）：新增 `crates/mise-core/src/ui_state.rs`（`UiState` / `onboardingDone`、原子写入、损坏按首次启动处理且不改原文件）与命令 `load_ui_state` / `mark_onboarding_done`；把已有的 `list_registry` 暴露成命令（实测 `mise registry --json` 1084 条）；界面加一次性浮层「检测 → 挑选 → 完成」，按平台分派安装命令并支持复制与「重新检测」，挑选步骤按名称/别名/bins 过滤 registry 并把「最新版本」加入清单；侧栏加「重新查看引导」；写 ADR-0020，更新 PRODUCT / ROADMAP / CHANGELOG / design README 与 DESIGN-SYSTEM 组件配方；顺带修正界面里「批量与日志尚未接入」「统一安装保持禁用」等已过期文案；`cargo test` 61 单测 + 10 夹具、`pnpm test:ui` 52 项全绿；深色冷启动真机断言首启落盘、浅色 WebView2 核对浮层与列表。
- **2026-12-08** — M2-05 完成：新增 `crates/mise-core/src/stream.rs`（spawn + 逐行回调 + 尾部缓冲 + `taskkill /T /F` 进程树取消 + 带超时的收集执行）与 `batch.rs`（`BatchPlan` / `BatchSink` / 串行 `run` / `StreamSink`；取消项不计失败、剩余项 skipped）；新增 `plan_batch` / `start_batch` / `cancel_batch` 命令与 `install://batch` 事件；`ls-remote` 改为 30s 超时；界面加批量计划、进度条、滚动日志、取消与失败重试；预览页补最小事件桥，可演示整条批量流程；写 ADR-0019，更新 PRODUCT / ARCHITECTURE / ROADMAP / CHANGELOG / README / design README / CONTRIBUTING；`cargo test` 56 单测 + 10 夹具、`pnpm test:ui` 44 项全绿；真机：两项复用批量成功、含下载批次取消后「取消 1 · 未执行 1」且环境未被改动。

- **2026-12-08** — 界面文案与能力对齐：概览 lead、侧栏状态、顶栏阶段标记、清单说明不再写「安装能力在 M2-04 接入」，改为「单项安装先看计划再执行，批量与日志属 M2-05」——避免界面声称「不安装」而实际已能安装。
- **2026-12-08** — M2-04 阶段 A 完成：新增 `crates/mise-core/src/install.rs`（`plan` / `execute`、`InstallPlan` / `InstallOutcome`、输出截断）与命令 `plan_install` / `install_item`；清单项「安装这一项」→ 计划面板（命令、是否写配置、目标配置文件、执行前预检）→ 确认 → 结果（退出码 / 用时 / 输出尾部）→ 自动重读快照；「需确认」项在核心层拦截未确认调用；新增开发预览 `pnpm preview:ui`（端口 1421，示例数据 + HMR，不调用 mise）；写 ADR-0018，更新 PRODUCT / ARCHITECTURE / ROADMAP / CHANGELOG / README / design README / CONTRIBUTING；`cargo test` 47 单测 + 10 夹具、`pnpm test:ui` 37 项全绿；真机 maven 全局写入成功、bun 版本回退走「需确认 + 失败回传」路径，环境已复原。
- **2026-12-08** — PR #5（M2-03 预检）合并：`gh pr merge 5 --squash --delete-branch` → `main` 于 `44b6ad4`；PR 上四作业全绿（docs 5s / rust core 21s / web 17s / desktop 1m26s），远端分支已删并 `git remote prune`；合并后 main 的首次运行仍需重建 rust 缓存（见「缓存按 ref 隔离」）。
- **2026-12-08** — M2-03 完成：新增 `crates/mise-core/src/preflight.rs`（`classify` 纯函数、`PreflightKind` 四态、八种原因码、命令预览；版本比较只比数字核心并复用 `edition::version_part`）与命令 `preflight_basket(basket, tools)`（快照由前端传入，不调用任何 mise 子命令）；清单抽屉逐项显示徽标 / 原因 / 命令与顶部汇总；写 ADR-0017，更新 PRODUCT 术语（Verify）、ARCHITECTURE 预检契约、README 与 CHANGELOG；`cargo test` 41 单测 + 10 夹具、`pnpm test:ui` 32 项全绿，深浅两主题真机 `check-desktop` 均通过（远端 `java@corretto-27.0.1.1.4` → upgrade，已装 `bun@1.4.5` → reuse）。
- **2026-12-08** — 设计系统落地（D-01~D-03）：新增 `apps/desktop/src/ui/`（tokens/base/components）替换原 280 行单文件样式；正文 9–11px 提升到 13/14px、12px 为下限；颜色改为 OKLCH 语义令牌并支持明暗双主题（跟随系统）；新增 `docs/design/DESIGN-SYSTEM.md`、`styleguide.html`（由产品 CSS 构建）与 `tools/check-design.mjs`（进 CI 与 `pnpm check`）；写 ADR-0015；原型视觉冻结、不回写。
- **2026-12-08** — CI 提速（PR #3，仅工作流与 CONTRIBUTING）：给两个 Rust 作业加 `Swatinem/rust-cache`、PR 连续推送取消旧运行、各作业加 `timeout-minutes`、action 升到 Node 24 版本（checkout/setup-node v7、pnpm/action-setup v6）、Rust 命令加 `--locked`。实测 `cargo check` 95s→25s、`cargo test` 13s→2s，墙钟 130s→105s；首次运行因建缓存为 167s。顺带发现 `pnpm/action-setup@v6` 在 Windows 上比 v4 慢 10–17s（判为网络波动，记录为已知缺口）。公开仓库的 Actions 免费，Windows 2× 只影响私有仓库额度。
- **2026-12-08** — PR #2 合并：`gh pr merge 2 --squash --delete-branch` → `main` 于 `bb9d7d1`，PR 状态 MERGED，远端分支已删除（`git remote prune` 清掉 2 个失效引用），`main` 上的 CI（run `47982007730`）四作业全绿。
- **2026-12-08** — PR #2 建立：`gh` 已装但不在 PATH（`E:\workspace\Program Files\GitHub CLI\gh.exe`）；首建后 GitHub 报 `CONFLICTING` 且 `pull_request` 工作流不触发，根因是 `origin/main` 与本分支基底 `7d13e78` 同内容不同 SHA（PR #1 rebase 痕迹），merge base 落在两者之前导致同一段文档被两边"各自新增"。以 `git merge origin/main` + 保留超集侧的 `STATUS.md` 解决（未强推），`mergeStateStatus` 转 `CLEAN`，四项检查随后全绿。
- **2026-12-08** — M2-02 完成：工具详情抽屉（点击工具名打开）显示已安装版本并带发行版标签；「加载可安装版本」按需调用 `list_remote_versions`，加载前不访问远端；多发行版时出下拉并说明「该工具有 N 个发行版」（只列前 6 + 总数），选定后才列出该发行版版本（限 40 条 + 总数），失败给原因与重试；`ToolVersion` 同样补派生 `edition`，加入清单的判重与展示都带发行版。实测 java 53 发行版 / 4142 版本；`check-desktop.mjs` 扩展详情流程、单元格横向溢出与失败回传断言（6 张截图，控制台 0 错误）。
- **2026-12-08** — M2-02 命令层：暴露 `list_remote_versions`（按需、只读、失败原样回传）；实测 `ls-remote --json` 只有 `version`/`created_at`，发行版编码在前缀且 `jdk` 不在 registry，故界面开工前需先定前缀解析规则与判重键（已入 Open decisions）；`cargo fmt --check` 与 `cargo check` 通过。
- **2026-12-08** — 修正分支布局：阶段 B 的 4 个提交此前落在本地 `main` 上（`main` 已开分支保护，无法直接推送）；已 cherry-pick 至 `feat/m2-basket-ui`（基底 `7d13e78`，与 `origin/main` 同树），内容与旧 `main` HEAD 零差异，分支相对远端为 4 ahead / 0 behind（推送为 fast-forward、无需强推）；本地 `main` 已 `reset --hard origin/main`，恢复干净同步。此前 Handoff 的“已在本地提交，尚未推送”与实情不符，本次一并纠正。
- **2026-12-08** — 阶段 B（M2-01 完成）：新增 `load_basket` / `save_basket` 命令（应用数据目录 + 结构化错误）、工具页「加入清单」（第 7 列）、全局清单抽屉（逐项范围 / 移除 / 草稿路径 / 损坏阻塞）；前端清单逻辑新增 8 项测试（`pnpm test:ui` 15 项全绿）；CDP 实测加入、切范围、刷新与重启恢复、损坏不覆盖；`check-desktop.mjs` 扩展清单断言与 `--keep-basket` / `--expect-item`；写入 ADR-0014。
- **2026-12-08** — 启用 `main` 分支保护（4 项必需检查 + PR + 禁强推，管理员同样受限），并用一次文档 PR 验证规则生效。
- **2026-12-08** — 仓库上线：创建 `emoyoung/mise-ui`（公开），经本地 7897 代理推送；CI 首跑暴露 Linux 下路径测试的平台假设，修复后四作业全绿，M1 关闭；README 增加 CI 徽章与 M1 状态说明。
- **2026-12-08** — 创建公开仓库 `emoyoung/mise-ui` 并配置 remote；沙箱仅放行 `api.github.com`，`git push` 需在本地终端执行。公开前完成脱敏扫描（用户名路径、工作区路径、令牌前缀 0 命中）。
- **2026-12-08** — 公开前脱敏：原型数据中的本机路径改为通用占位并重建，16 张截图重新生成；真实应用截图含本机安装路径与用户名相关 PATH，改为本地生成并加入 `.gitignore`，不入库。
- **2026-12-08** — M0 签收：产品负责人确认六条产品方向与页面结构冻结；同时决定仓库公开、产品名沿用 `mise-ui`、项目页只读并可复制命令（ADR-0013）；写入签收记录与下一阶段计划（阶段 A–G）。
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

### 新窗口接手清单（按顺序做，10 分钟能进入状态）

1. 读 [AGENTS.md](../AGENTS.md) → 本文件 → [ROADMAP.md](ROADMAP.md) → [DECISIONS.md](DECISIONS.md)（重点 ADR-0012/0014/0015/0016/0020）。
2. 确认环境可跑：`pnpm install` → `pnpm test:core`（158 项）→ `pnpm test:ui`（105 项）→ `pnpm build`。
3. 想动 UI 前先读 [design/README.md](design/README.md) 与 `DESIGN-SYSTEM.md`：**新增视觉必须走「先令牌、再组件、再页面」**，否则 `check-design.mjs` 会拦颜色字面量与 <12px 字号。
4. 直接在 `main` 上开发会被拒绝（分支保护 + `enforce_admins`）：**先建分支 → 提交 → 开 PR → 四作业绿 → squash 合并**。

### 本机特殊事项（踩过的坑，别重踩）

- **`gh` 已装但不在 PATH**：`E:\workspace\Program Files\GitHub CLI\gh.exe`，用绝对路径调用；已登录 `emoyoung`（`repo`/`workflow`）。
- **`git push` 需要代理**：`git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push`；不加会超时。
- **真机验证必须用 `--config` 传调试参数**：`pnpm tauri dev --config "E:/workspace/Code/github/mise-ui/.mise-ui/tauri.cdp.conf.json"`（含 `--remote-debugging-port=9223 --no-sandbox --disable-gpu`），然后 `node tools/check-desktop.mjs`。直接用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 会导致 WebView2 创建失败（0x80004005）。这些参数**不得提交**。
- **不要两个会话同时改同一工作区**：本次并发导致 `docs/PRODUCT.md` 的两处改动漏在对方提交之外，靠 `git status` 事后才发现。开工前先 `git status` 确认工作区干净、无人并行。
- **表格/长文本**：`table-layout: fixed` 下长 mono 文本会压列，已用 `td { overflow-wrap: anywhere }` + 按钮 `white-space: normal` 修掉，并由 `check-desktop` 的"单元格横向溢出 0"断言守住。
- **改依赖要带 `Cargo.lock`**：CI 用 `--locked`，lock 与 `Cargo.toml` 不一致会直接失败。

### 下一步的起点（发布线）

- **CSP 已完成，不要再改**：`tauri.conf.json` 的 `security.csp` 已是最小可用策略，`connect-src` 只放行 `ipc: http://ipc.localhost`（依据是 Tauri v2 源码里 `convertFileSrc(cmd,'ipc')` 在 Windows 返回该地址），`style-src-attr 'unsafe-inline'` 是唯一放宽项。改动这条要先读 ADR-0028：写错不会报错，只会静默回退 postMessage 并打一条 warn。
- **发布阻塞按 Next actions 走**：SignPath 决策 → 干净 Windows smoke test → draft 转 prerelease 验真实端点 → 更新 README 后正式发布。
- **裸机复测**：本机已装 7 个工具，代表不了全新环境。找一台只装 mise 的 Windows：首启 → 挑 node → 加入清单 → 统一安装 → `node -v`；重点看 `version: null`（最新版）在预检里被判为 `new` 而不是 `verify`，以及下载是否需要代理。
- **远端查询取消**：`ls-remote` 已有 30s 超时，但界面没有「停止」；接 `Runner` 后要复用 `taskkill /T /F`，并区分「用户取消」与「超时」两种结果文案。
- 验收写进本文件 Verification，并扩展 `tools/check-desktop.mjs`（当前已覆盖首启、清单、预检、计划、批量）。

```text
Last verified: 2026-12-08 — 集成态（main @ a43d7b0）cargo test 158 单测 + 10 夹具；pnpm test:ui 105 pass；build、check-design、check-docs ok；check-desktop --port 9337 ok（11 图）
Next: 决定是否等 SignPath → 干净 Windows smoke test → draft 转 prerelease 验真实端点 → 更新 README 后正式发布（M5-05）
Blocked by: 一台只装 mise 的 Windows（smoke test）；无其它外部审批依赖（签名已定：自签名发布，见 ADR-0033）
Read first: docs/STATUS.md（本节 + Verification + Known gaps）, docs/RELEASE-NOTES-0.1.0.md（发布清单）, docs/DECISIONS.md（ADR-0026 签名 / ADR-0028 CSP / ADR-0029 生命周期）, docs/RELEASING.md
```

### 结构与边界速查

- `crates/mise-core/` — 契约层：`raw`（mise 原样字段）→ `model`（camelCase 只读模型，含派生 `edition`）→ `parse`；`basket.rs` 清单草稿；`preflight.rs` 预检分类（纯函数）；`install.rs` 单项计划与执行；`stream.rs` 流式执行/取消/超时；`batch.rs` 串行队列与事件；`ui_state.rs` 首启标记；`presets.rs` + `presets.json` 推荐组合（数据内嵌）；`project.rs` 项目配置解析与四态；`install_method.rs` 安装方式证据链；`shell_integration.rs` shell 四态；`lifecycle.rs` mise 自身安装/更新计划与执行；`history.rs` 操作历史（SQLite）。
- `apps/desktop/src-tauri/src/lib.rs` — 命令层（26 条）：`detect_mise` / `list_tools` / `list_remote_versions` / `check_outdated` / `list_registry` / `list_presets` / `load_basket` / `save_basket` / `load_ui_state` / `mark_onboarding_done` / `preflight_basket` / `plan_install` / `install_item` / `plan_batch` / `start_batch` / `cancel_batch` / `detect_install_method` / `detect_shell_integration` / `scan_project` / `list_history` / `clear_history` / `export_history` / `plan_mise_install` / `plan_mise_update` / `execute_lifecycle` / `cancel_lifecycle`。
- `apps/desktop/preview.html` + `apps/desktop/src/preview/` — 仅开发用的 UI 预览（`pnpm preview:ui`，端口 1421）：mock `invoke` 提供示例数据（命令桩按名注册在 `handlers` 映射里，新增命令只加一行），页面固定标注「示例数据」；不进生产构建，不调用 mise、不写草稿。
- `apps/desktop/src/` — `App.tsx`（外壳：取数、跨页状态、导航）、`appTypes.ts`（跨页类型与阶段文案）、`pages/`（概览/工具/推荐组合/诊断/项目）、`features/`（onboarding / tools / basket / install / presets / lifecycle / updater）、`components/`（通用状态卡片）、`viewModel.ts`（纯逻辑，可被 node:test 直接跑）、`api.ts`（命令类型与调用）、`ErrorBoundary.tsx`。
- `apps/desktop/src/ui/` — 令牌与组件层，唯一样式来源；`styles.css` 只留页面级编排。
- `tools/` — `check-docs` / `check-design` / `check-prototype` / `check-desktop`（CDP 真机验收）。
- `docs/` — STATUS 放当前事实、ROADMAP 放计划、DECISIONS 放理由、CHANGELOG 放用户可见变化。**不要把同一句话抄三份。**
