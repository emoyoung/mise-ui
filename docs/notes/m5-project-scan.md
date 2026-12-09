# M5-01 — 项目扫描（只读）

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

Last updated: 2026-12-08
Branch: `feat/m5-project-scan`（基于 `7785f8c`，工作树 `../mise-ui-m5`）
Rule: 本树只改独占文件 + 4 处共享注册点；STATUS / CHANGELOG / ROADMAP / PRODUCT 由集成树统一改写（见 [PARALLEL-WORK.md](PARALLEL-WORK.md)）。

## 改了什么

核心（`crates/mise-core`）

- 新增 `src/project.rs`：
  - `find_project_root(start) -> Option<PathBuf>`：向上查找第一个含 `mise.toml` 或 `.tool-versions` 的目录，深度上限 16；传入文件时从父目录开始。
  - `read_project_config(root) -> Result<ProjectConfig, Error>`：解析 `[tools]` 段与 `.tool-versions`；`unknown` 项保留原值 + 原因，不丢弃。
  - `diff_project(project, installed) -> Vec<ProjectDiff>`：纯函数，四态 + 8 个原因码 + 建议命令。
  - `scan(start, installed) -> Result<Option<ProjectScan>, Error>`：找不到配置返回 `None`（不猜根）。
  - `summarize(diffs) -> ProjectSummary`。
- `src/lib.rs`：只追加 `pub mod project;` 与对应的 `pub use`（19 项类型）。

命令层

- `apps/desktop/src-tauri/src/lib.rs`：新增 `scan_project(path, tools)`（**只追加**到 `generate_handler!` 末尾）；路径来自界面，快照由前端传入；不调 mise、不写文件、不联网。

界面

- 新增 `apps/desktop/src/pages/ProjectPage.tsx`：路径输入 → 扫描 → 项目根 / 来源文件 / 汇总 / 逐项差异 / 建议命令（复制，不执行）/ 未解析项列表 / 「没找到配置」空状态。
- `api.ts`：`ProjectScan` 等 DTO + `scanProject(path, tools)`。
- `appTypes.ts`：`View` 增加 `"project"`，`VIEW_META.project` 注册。
- `App.tsx`：侧栏「项目 · M5」占位按钮改为可点；新增 `scanProjectPath` 回调（取数仍在外壳）；页面分支一行。
- `viewModel.ts`：`PROJECT_STATE_LABEL` / `PROJECT_STATE_TONE` / `PROJECT_SOURCE_LABEL` / `PROJECT_COPY_NOTE` / `projectDiffNote` / `projectActionable` / `projectSummaryText` / `projectRequestLabel` / `projectRootHint`。
- `preview/mock.ts`：补 `scan_project` 示例数据（四态各一例），预览页可核对文案。

测试与文档

- `crates/mise-core/src/project.rs` 内 21 项单测；`apps/desktop/src/viewModel.test.ts` 新增 12 项项目文案用例。
- `docs/DECISIONS.md` 末尾追加 **ADR-0023**（只追加）。
- 本文件。

**没有改 CSS**：只复用 `ui/components.css` 现有类（`.card` / `.kv` / `.table-wrap` / `.pill` / `.command` / `.actions` / `.notes` / `.basket-empty` / `.error-text` / `.note-line`），因此 `docs/design/styleguide.html` 未重建，`check-design` 仍为 ok。

## 规则与假设（都已写进 ADR-0023）

- 同目录两个文件共存时 **`mise.toml` 优先**，`.tool-versions` 只补充未出现的工具；界面同时列出两个来源文件与这条优先级。
- 版本满足判定：**数字段前缀 + 发行版相等**（`24` 满足 `24.21.0`，`2` 不满足；同版本不同发行版判 `unknown`）。
- 无法确定一律 `unknown`：别名（`latest`/`lts`）、无发行版请求撞上有发行版的已装版本、数组/整数/无 `version` 的内联表、`.tool-versions` 一行多版本。
- 命令文本 `mise use <tool>@<version>` 只复制、不执行；已满足与不可解析项不出现命令。

## 验证（真实执行）

```text
cargo fmt --all -- --check                     → 通过
cargo test -p mise-core                        → 82 单测 + 10 夹具全绿（0 failed，live 3 ignored）
pnpm --filter @mise-ui/desktop build           → tsc + vite 通过（47 modules，JS 291.51 kB / gzip 88.53 kB）
pnpm test:ui                                   → 64 passed / 0 failed
node tools/check-design.mjs                    → design check ok（36 对令牌、颜色字面量 0、字号下限 12px）
node tools/check-docs.mjs                      → docs check ok

真机（WebView2 + CDP）：
pnpm exec tauri dev --config .mise-ui/tauri.cdp.conf.json
  identifier=dev.miseui.app.verify-m5，vite 1433，CDP 9327，theme=Dark，
  additionalBrowserArgs 含 --remote-debugging-port=9327 --no-sandbox --disable-gpu
node tools/check-desktop.mjs --port 9327 --out .mise-ui/shots
→ desktop check ok（既有三页未受影响：工具表 8 行 / 7 列，预检 reuse 与 upgrade，截图 8 张，控制台 0 错误）
node .mise-ui/check-project.mjs（一次性脚本，不入库）
→ 项目导航可点（原为 disabled 占位）、页面无 .btn.primary、初始 idle
→ 夹具项目（子目录 src 进入）→ 根 = .mise-ui/fixture-project，来源 mise.toml + .tool-versions
→ 共 5 项 · 已满足 2 · 未安装 1 · 不确定 2；需要处理 1 项
→ node：请求 24 / 激活 24.21.0 / satisfied；node 只出现一行（.tool-versions 的 22.5.0 被覆盖）
→ maven：来自 .tool-versions，satisfied
→ java：请求 17 / 激活 temurin-25.0.4+101.0.LTS / unknown（同版本有 temurin-17.0.20+101，发行版对不上）
→ gradle：missing
→ python：数组值 → unknown，保留原值 `python = ["3.12", "3.13"]`
→ 建议命令只有 java / gradle 两条；可信点击（CDP Input 事件）后按钮变「已复制」，
   PowerShell Get-Clipboard = `mise use gradle@8.10.2`
→ 没有配置的目录 → 「没有找到项目配置」，不显示项目根
→ 空输入 → error 态；控制台 0 错误、未捕获异常 0
→ 截图：app-project-idle.png / app-project-scan.png / app-project-commands.png / app-project-notfound.png

只读核对：扫描前后 E:\workspace\Env\Mise\config\config.toml 的 sha256 未变；
夹具项目两个文件内容未被修改。

收尾：杀掉 dev 与 mise-ui.exe（端口 1433 已释放），删除
%LOCALAPPDATA%\dev.miseui.app.verify-m5（%APPDATA% 下同名目录本就不存在）。
```

## 未验证 / 存疑

- **浅色主题未逐屏核对**：只在深色 WebView2 下截图与断言（设计规则要求双主题各看一次，本次未做）。
- **BOM / 非 UTF-8 配置**：`read_to_string` 遇非 UTF-8 会报 `Io` 并以错误卡片展示；带 BOM 的首行 `[tools]` 可能识别失败。未写测试、未真机验证，属已知风险。
- **`.tool-versions` 一行多版本** 被标 `unknown`（mise 支持 fallback 列表）。是否需要取第一个/全部展示，属产品判断，未擅自决定。
- **深度上限 16** 与「盘根没有任何配置文件」路径未专门测；测试只断言「不把没有配置的目录当根」。
- **合成 `click()` 写剪贴板会被 WebView2 拒绝**（无用户激活）：界面如实显示「剪贴板不可用，请手动选择命令」。真机可信点击已验证成功，但「真人手点」未由我方执行。
- 无组件级 DOM 测试；本页回归靠一次性 CDP 脚本。
- 页面外壳文案仍是 `M2 安装清单`（顶栏）与侧栏脚注 `M2 · 清单与批量安装`；属集成树统一的阶段标记，本树未改。

## 给集成树的建议（本树不改这些文件）

- `docs/STATUS.md`：Current state 的「项目页仍为原型，不解析真实项目」应改写为「项目页 M5-01 只读扫描已完成：识别 `mise.toml`/`.tool-versions`、四态差异、命令只可复制」；`Task snapshot` 里 M5-01 → Done；Verification 增补上面这段。
- `CHANGELOG.md`：新增一条用户可见变化「项目页（只读）：识别项目配置、展示请求与实际激活的差异、可复制项目级命令」。
- `docs/PRODUCT.md`：建议明确两件事（见下方回报第 5 点）。
- `docs/design/README.md`：页面清单补「项目」一页（只读）。
- `docs/ARCHITECTURE.md`：模块边界表可加一行「项目扫描（纯函数 + 只读文件）」与 `project.rs` 在目录规划里的位置。

## 下一步

1. 集成树合并后补浅色主题核对（同一套 CDP 断言换 `theme=Light`）。
2. 决定 `.tool-versions` 一行多版本的展示语义（建议：保留全部版本 + 标 `unknown`，与当前实现一致）。
3. 若要系统目录选择器，再评估 `@tauri-apps/plugin-dialog`（本树刻意零新依赖）。
4. 抽屉/页面级 `unknown` 若继续增多，考虑把 `unknown` 的统一定义抽到 PRODUCT 术语表。
