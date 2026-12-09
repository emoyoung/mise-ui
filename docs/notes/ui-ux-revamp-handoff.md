# M7 交互改版 · 交接单

Last updated: 2026-12-09
For: 接手 M7 的下一个会话 / 另一个 agent
Status: **2026-12-09 已按本单落地 M7-01~M7-09（后续追加 M7-11~M7-20），已提交到 `feat/m7-revamp`；提交结构见 §3。**

## 1. 任务一句话

按 [ui-ux-revamp-plan.md](ui-ux-revamp-plan.md) 落地 M7 交互改版：修掉「首启关闭后没有安装新工具入口」「清单项版本/发行版改不了」「清单抽屉同屏 N+1 个主操作」三项 P0，以及八项 P1、六项 P2。**只改前端与文档，不新增 Tauri 命令，不改 `crates/mise-core`。**

## 2. 必读顺序（约 15 分钟进入状态）

| 顺序 | 文件 | 为什么读 |
| --- | --- | --- |
| 1 | `AGENTS.md` | 仓库协议：任务 ID、文档义务、硬约束 |
| 2 | `docs/notes/ui-ux-revamp-handoff.md` | **本文件**：现状、坑、验证、DoD |
| 3 | `docs/notes/ui-ux-revamp-plan.md` | **规格与任务拆解**：M7-01~M7-10 的文件/要点/验收/验证 |
| 4 | `docs/notes/ui-ux-review-2026-12-09.md` | 评审证据：每条问题的代码位置与违反的指南编号 |
| 5 | `docs/STATUS.md` | 当前事实、Known gaps、Handoff、本机踩坑清单 |
| 6 | `docs/design/DESIGN-SYSTEM.md` | **强制视觉规则**：先令牌 → 再组件 → 再页面 |
| 7 | `docs/notes/PARALLEL-WORK.md` | 若要与发布线并行：文件归属、端口、文档单写者 |
| 8 | `docs/ROADMAP.md` 的 M7 章节 | 任务 ID、验收、顺序约束（已登记） |

**不要**从 `docs/design/prototype.html` 学视觉——它只是 M0 流程证据，视觉已冻结不回写。

## 3. 仓库现状（精确到交接时刻）

```text
分支：main（受保护，enforce_admins，直接 push 会被拒）
HEAD：dc9321b  docs(status): record the PR #23 merge and the verified baseline (#24)
```

交接时只登记了文档改动，随后代码也一并落地。当前状态：**改动已全部提交到 `feat/m7-revamp`**，
按 Conventional Commits 分成「忽略会话产物 / 评审与计划笔记 / 工具图标模块 / M7 交互改版」四笔，
工作区干净；推远端后走 PR，不直接推 `main`。

```text
b733a7f chore(git): 忽略本地 AI 助手生成的 .genie 会话产物
        docs(notes): 记录 M7 交互评审、改版计划与交接
        feat(desktop): 工具图标与描述索引
        feat(desktop): M7 交互改版（拆页 / 计划弹层 / 分类 / 版本筛选 / 概览重做）
```

`.wbapp_*.genie` 已进 `.gitignore`；**不要**用 `git add .` 之外的粗暴清理命令
（`git stash` / `git clean` / `git reset --hard`）处理未提交改动。

## 4. 硬约束（违反即返工）

**范围边界（本轮不可越过）**

- 不新增 Tauri 命令：命令层保持 **28 条**不变。
- 不改 `crates/mise-core/`（预检、清单、解析逻辑全部不动）。
- 不新增页面、不改导航五项（概览 / 工具 / 推荐组合 / 项目 / 诊断）——M0 已冻结。
- 不引入新依赖（无 Radix / Floating UI / Vitest / 动画库）。
- 抽屉内**不做**版本/发行版编辑（PRODUCT 明确约束，版本选择只在工具详情里）。

**视觉（`check-design` 会拦）**

- 颜色只写在 `ui/tokens.css`；其他 CSS 一律 `var(--token)`，不得出现 `#hex` / `rgb()` / `hsl()` / `oklch()` / 具名色。
- 字号下限 **12px**，无例外。
- 不得使用 `!important`（仅 `prefers-reduced-motion` 降级块与 `[hidden]` 两处例外）。
- 新增组件类必须同步进 `docs/design/styleguide.html`：**改完 CSS 跑 `node docs/design/build.mjs`**，否则 `check-design` 判不同步。
- **每屏最多一个 `.btn.primary`**；本轮正是为了修掉违反这条的现状。
- 页面级 CSS 只允许在 `styles.css` 的骨架部分；组件样式进 `ui/components.css`。

**产品语义（别顺手改掉）**

- 计划先行：任何写入前必须先出计划再确认（ADR-0018）。
- 预检四态与「需确认」不撒谎（ADR-0017）；「需确认」项不得被按钮藏住。
- 「加入清单 ≠ 安装」；组合不是套餐；项目页只读、诊断页只解释不写 profile。
- 页面正文只留「做什么」，解释进 `?` 提示（ADR-0035）；**被移出正文的信息必须能在某个提示里找到**。
- `Hint` 的 `<button>` **绝不能**嵌在另一个 `<button>` 里（当前 `OnboardingOverlay` 有一处待修）。

## 5. 环境与踩坑（都是实测过的，别重踩）

| 事项 | 正确做法 |
| --- | --- |
| `gh` 不在 PATH | 用绝对路径 `E:\workspace\Program Files\GitHub CLI\gh.exe`；已登录 `emoyoung` |
| `git push` 直连会超时 | `git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push` |
| 真机验证必须用 `--config` | `cd apps/desktop && pnpm exec tauri dev --config "E:/workspace/Code/github/mise-ui/.mise-ui/tauri.cdp.conf.json"`，再 `node tools/check-desktop.mjs` |
| WebView2 起不来 | 调试参数必须含 `--remote-debugging-port` **和** `--no-sandbox --disable-gpu`；只写前者会得到 `url: ""` 的空目标并 8 秒超时。用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 会导致创建失败（0x80004005） |
| 这些参数不许提交 | 不把 `additionalBrowserArgs` 写进 `tauri.conf.json`，不提交 `.mise-ui/` |
| 改依赖 | 必须带 `Cargo.lock`（CI 用 `--locked`）。本轮不应改依赖 |
| Rust 冷跑慢 | `rusqlite` 的 `bundled` 需要 MSVC，空 target 首次 `cargo check` 约 3 分钟 |
| 前端测试不是 Vitest | `pnpm test:ui` = `node --experimental-strip-types --test apps/desktop/src/viewModel.test.ts`，只跑纯逻辑；无组件级 DOM 测试 |
| 浏览器预览 | `pnpm preview:ui`（端口 1421）用 mock 数据跑同一套组件，不调用 mise、不写草稿 |

## 6. 任务范围与建议顺序

完整规格见计划文档 §3、§4。依赖：**M7-02 阻塞所有 UI 任务**；**M7-04 → M7-05 → M7-06 → M7-07 串行**；M7-01 / M7-03 / M7-08 / M7-09 可并行；M7-10 收口。

建议第一轮只做 **Phase 0**（零风险、可并行、互不依赖）：

1. **M7-01 术语与徽章收敛** — 删 `APP_PHASE` 与顶栏/侧栏两处渲染，侧栏改 `v0.1.0`；五个 `VIEW_META.lead` 压到 ≤20 字，被删解释搬进 `?`。
2. **M7-02 组件层补齐** — 加 `.section-title` / `.next-step` / `.risk-group` / `.undo-bar` / `.hint-pop.below` / `.match-note`，全部用现有令牌；跑 `build.mjs` 重建 styleguide。
3. **M7-03 无障碍一致性** — `PresetDetailDrawer` 接入 `useDialogFocus`（删自建 keydown、补 `aria-describedby`）；`OnboardingOverlay` 的 `Hint` 移出 `<button>`。

**开工前必须先写 ADR**（计划 §5 给了大纲）：M7-04 → ADR-0036；M7-05/M7-06 → ADR-0037、ADR-0038。
`docs/DECISIONS.md` 当前到 **ADR-0035**，0036–0038 空闲；按并行协议「开工时先占编号，追加到文件末尾」。

分支建议：`feat/m7-01-terms-badges`、`feat/m7-02-components`、`feat/m7-03-a11y`；串行链用 `feat/m7-registry-entry`（M7-04+05）与 `feat/m7-basket-hub`（M7-06+07）。

## 7. 验证命令

每个任务提交前自验：

```bash
pnpm test:ui                                   # 纯逻辑单测（当前 108 项）
pnpm --filter @mise-ui/desktop build           # tsc --noEmit + vite build
node tools/check-design.mjs                    # 令牌/字号/!important/styleguide 同步
node docs/design/build.mjs                     # 改了 components.css 后必须重建 styleguide
pnpm check                                     # docs + design + prototype + build 全量
```

UI 改动必须真机打开验证（AGENTS 硬约束：不能只改 CSS 就宣称完成）：

```bash
# 终端 A
cd apps/desktop && pnpm exec tauri dev --config "E:/workspace/Code/github/mise-ui/.mise-ui/tauri.cdp.conf.json"
# 终端 B
node tools/check-desktop.mjs
```

**只读验证可并行；写入类验证（真实安装/更新）同一时间只允许一个会话**，且要在 `docs/notes/<branch>.md` 记录本机 `E:\workspace\Env\Mise\config\config.toml` 的 sha256 前后值。
**本轮原则上不需要写入类验证**——M7 全部是界面与文案。

## 8. 常见陷阱（计划里已标，这里再强调）

1. **`改版本` 不能用 `addItem`**。`basketKey` 含 version/edition（`viewModel.ts:299`），直接 `addItem` 会**叠加成两项**。必须新增纯函数 `replaceItem(basket, oldKey, next)`：先 `removeItem` 再 `addItem`，并保留原 `scope` 与 `sources`；配 `node:test`。
2. **`check-desktop.mjs` 会连带失败**。现有断言按旧选择器写（如 `data-basket-remove` 找 `×`、「安装这一项」文案）。M7-06 改按钮时**必须在同一次改动里更新脚本**，不能只改界面。
3. **`pnpm test:ui` 的 108 项文案断言**会被 M7-01 大面积命中。逐条同步更新，**不得**用跳过/注释测试过关；断言变更写进 PR 描述。
4. **registry 1084 条不能一次性渲染**。保留 `REGISTRY_LIMIT`（24）分页与「共 N 个」计数；本轮不做虚拟滚动（零新依赖）。
5. **撤销条不要另开写盘路径**。撤销走 `addItem` + `commitBasket`（已有 `saveChain` 串行化）。
6. **`Hint` 气泡向上展开**，放在 `overflow-y: auto` 的 `.drawer-body` / `.onb-body` 内靠近顶部时会被裁剪 → 用 M7-02 的 `.hint-pop.below` 修饰类，不引 JS 定位库。
7. **发行版下拉 53 项仍长**。本轮只做「按版本数降序」，可搜索 combobox 明确留待后续，不要顺手扩范围。
8. **浅色主题目前未逐页验证**（STATUS Known gaps）。M7-10 强制浅色逐页重跑 + axe 复核对比度；未跑不得标 Done。

## 9. 完成定义（DoD）

每个任务完成必须同时满足（ROADMAP 的 DoD + AGENTS 文档义务）：

- 验收标准逐条验证，结果写进 `docs/STATUS.md` 的 Verification（命令 + 输出）。
- `pnpm test:ui` / `pnpm build` / `check-design` / `check-docs` 全绿。
- UI 改动**实际打开界面验证**，明暗两套主题各看一次，键盘路径走一遍。
- 用户可见变化更新 `CHANGELOG.md`；语义变化更新 `docs/PRODUCT.md`。
- 架构/技术决策变化更新 `docs/ARCHITECTURE.md` 并新增 ADR。
- UI/流程变化更新 `docs/design/README.md`，必要时重生成截图。
- 提交信息遵循 Conventional Commits；PR 勾选文档清单。
- 无密钥、无真实用户路径、无静默写配置。

**并行时的文档单写者规则**：`STATUS.md` / `CHANGELOG.md` / `ROADMAP.md` / `styleguide.html` 由集成方统一改；特性分支把事实写进 `docs/notes/<branch>.md`（一分支一文件，永不冲突），例外是 ADR 由本分支自己追加到 `DECISIONS.md` 末尾。

## 10. 明确不做

远端查询取消、并行安装、清单清空/批量移除、托盘、发行版可搜索 combobox、项目写入、发布工作流、组件级前端测试框架。它们要么是独立里程碑，要么已在 STATUS 里另有安排——**看到这些诱惑时停下来，不要顺手做**。

## 11. 有疑问时的判断依据

- 文档与代码冲突 → **以代码和最新 ADR 为准，并在同一次改动里修正文档**。
- 视觉取舍 → `DESIGN-SYSTEM.md` 是强制规则；要推翻必须写 ADR。
- 产品语义 → `docs/PRODUCT.md` + ADR；评审报告只给证据，不给最终裁决。
- 不确定某改动是否越界 → 对照 §4 的范围边界与 §10 的不做清单。
