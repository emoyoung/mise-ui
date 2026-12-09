# UI/UX 认知负荷评审

Last updated: 2026-12-09
Scope: `apps/desktop/src/**`（5 个页面 + 6 个浮层/抽屉）+ `docs/design/*.png` 真实渲染截图
Method: 代码通读 → 截图核对 → `ui-ux-pro-max` 指南库（85 条 P0/P1/P2）逐条比对
Status: **仅评审，未改任何代码**。落地需按文末「改动清单」排期，P0 项需先写 ADR。

## 结论

设计纪律本身是高于平均水平的：令牌唯一事实源、状态语义成对、计划先行、只读边界、
`check-design` 进 CI，这些都做对了。**问题不在视觉层，在信息架构与任务流。**

三条主线：

1. **核心任务断链**——「装一个本机没有的工具」这条路径在首启关闭后不存在；清单项的版本/发行版也改不了。
2. **枢纽过载**——安装清单抽屉同时承担「选择 + 预检 + 计划 + 执行入口」，同屏出现 N+1 个主色按钮。
3. **术语与内部信息泄漏**——里程碑编号「M3 · 推荐组合」渲染给用户，同一概念 2–4 套说法。

---

## P0 阻断级

### P0-1 首启之后没有「安装新工具」入口

- **证据**：`listRegistry` 全仓仅在 `OnboardingPick.tsx:69` 一处调用。`ToolsPage` 的数据源是
  `listTools()`（`mise ls --json`），只含**已安装**工具。侧栏「重新查看引导」只 `setOnboarding({ step: "detect" })`
  （`App.tsx:431`），回不到挑选步。
- **后果**：用户想装一个本机没有的工具，界面无路可走。产品原则 1「工具优先」与验收标准 3
  「可以只安装一个工具，不经过任何预设」在非首启路径上不成立。
- **违反**：UX-084（no dead-end）、UX-050（persistent discoverable nav）。

### P0-2 清单项的版本/发行版无法修改，未安装工具也进不了工具详情

- **证据**：`BasketDrawer` 内无任何版本/发行版编辑控件（PRODUCT §4 明确「抽屉内不改」）；
  `ToolDetailDrawer` 只能从 `ToolsPage` 行内打开，而该表只列 `mise ls` 结果；
  首启加入的项 `version: null`（`OnboardingPick.tsx:161`）。
- **后果**：首启加入的 `python@latest` 永远选不了发行版。`ToolDetailDrawer` 自己规定
  「多发行版必须让用户明确选择，不允许静默替他挑一个」，但这条规则对首启来源的项无法生效；
  该类项预检恒为「需确认」（`versionUnspecified`），用户只能盲确认。
- **违反**：UX-084、PRODUCT 原则 8、ADR-0016 的意图。

### P0-3 清单抽屉同屏 N+1 个主操作

- **证据**：每个清单项一个 `.btn.sm.primary`「安装这一项」（`BasketDrawer.tsx:263`，N 项 = N 个），
  抽屉底部再一个 `.btn.primary`「统一安装 · N 项」（`:308`）。N=4 时同屏 5 个主色按钮。
- **后果**：用户无法判断「该装一项还是该统一装」；两条路径的语义差异（单项计划 vs 批量计划）
  在视觉上没有分层。
- **违反**：DESIGN-SYSTEM §6「主操作每屏最多一个」、UX-028、UX-039（强调色应克制）。

---

## P1 重要

### P1-1 组合详情抽屉缺焦点陷阱，与另三个浮层不一致

`useDialogFocus` 仅被 `BasketDrawer` / `OnboardingOverlay` / `ToolDetailDrawer` 使用。
`PresetDetailDrawer` 自建 `window.addEventListener("keydown")` 处理 Escape（`:41-47`），
背景未置 `inert`，`role="dialog"` 缺 `aria-describedby`。违反 DESIGN-SYSTEM §7、ADR-0028、UX-004、UX-070。

### P1-2 内部里程碑泄漏到用户界面，且重复两处

`appTypes.ts:67` `APP_PHASE.badge = "M3 · 推荐组合"`，同时渲染在顶栏 `.phase`（`App.tsx:442`）
与侧栏 `.readonly-pill`（`App.tsx:426`）。项目实际已到 M6。用户不知道 M3 是什么；
它与页面右上 `status-pill`（「只读检测」等）构成两套互不相干的徽章体系。违反 UX-054、UX-070。

### P1-3 Hint 嵌在 button 内 → 嵌套交互元素

`OnboardingOverlay.tsx:188-195` 的 `<button className="btn" data-onb-manual>` 内含 `<Hint>`，
而 `Hint.tsx:16` 自身渲染 `<button className="hint-btn">`。非法 HTML（button 内嵌 button）；
读屏与键盘行为不可靠；点击 `?` 可能冒泡触发外层按钮（展开命令块）。违反 UX-001、UX-004。

### P1-4 已激活版本仍可「加入清单」，产生零收益项

`ToolsPage.tsx:107-127` 对所有行都渲染「加入清单」。已装版本的预检恒为 `reuse`
（`preflightNote.alreadyInstalled`：「不会重新下载」）。用户做无用功，清单堆满「复用」项，
稀释预检汇总的信息量——截图 `app-basket.png` 正是 `bun@1.4.5` 一个复用项占满一屏。违反 UX-055、UX-074。

### P1-5 概览页没有指向核心任务的出口

`OverviewPage` 只有「查看完整诊断」「查看全部」两个按钮，都指向只读页；顶栏「安装清单」
是唯一清单入口且无「待处理」提示。概览回答了「状态如何」，没回答「下一步做什么」。
违反 UX-075。

### P1-6 诊断页 7 张卡片平铺，两处「更新」首尾相隔

顺序为：安装方式 → 应用自身更新 → 更新 mise 本身 → shell 集成 → 配置文件与告警 →
更新检查（`mise outdated`，针对**工具**）→ 操作历史。「更新 mise 本身」与「更新检查」
名称相近、对象不同、中间隔 3 张卡片，极易混淆。shell 集成单卡内又混了 5 项 kv + 2 个 details +
修复说明 + 按钮。违反 UX-029、UX-074。

### P1-7 页面 lead 仍在承担解释，与 ADR-0035 自相矛盾

`appTypes.ts` 的 lead：概览 46 字、工具 40 字、诊断 44 字；`ToolsPage` 页尾另有 `missingPath` 说明；
`ProjectPage` 正文两段说明。ADR-0035 的判定标准是「删掉后用户仍能完成当前操作，就该进提示」——
按此标准这些都该进 `?`。

### P1-8 工具详情版本列表无搜索/分页，53 个发行版用原生 select

`REMOTE_ROW_LIMIT = 40`（`ToolDetailDrawer.tsx:19`），`editionSummary` 只列前 6 个发行版名。
java 实测 53 发行版 / 4146 版本。找特定版本只能滚动；发行版选择依赖原生下拉，无分组无搜索。
STATUS Known gaps 已记，但未进入 Next actions。违反 UX-081、UX-082。

---

## P2 增强

| 编号 | 问题 | 证据 | 违反 |
| --- | --- | --- | --- |
| P2-1 | 移除清单项无撤销，清单无「清空全部」 | `BasketDrawer.tsx:274` 的 `×` 立即删除 | UX-044 |
| P2-2 | 批量路径未隔离「需确认」项 | `BatchPanelView.tsx:37` 只有一句 `batchConfirmNote`，需确认项混在普通项列表里 | UX-041 |
| P2-3 | 术语多套并存 | 清单/安装清单/统一安装/安装这一项；发行版/实现/默认发行版；`配置请求` 列名未解释 | UX-054、UX-070 |
| P2-4 | Hint 气泡可能被滚动容器裁剪 | `.hint-pop` 绝对定位向上展开（`components.css:1247`），但 Hint 被放在 `overflow-y:auto` 的 `.drawer-body` / `.onb-body` 内，靠近边缘时裁剪 | UX-042 |
| P2-5 | 浅色主题未逐页验证、对比度未实测 | 全部截图均为深色；STATUS Known gaps 已记 | UX-002（需 axe 实测） |
| P2-6 | registry 搜索命中别名/bins 无解释 | `registryMatches` rank=2 命中 aliases/bins，搜 `python` 出 `pulumi`（截图 `app-onboarding-pick.png`） | UX-082 |

---

## 解决方案

### 方案 A：把「挑选工具」从一次性浮层提升为常驻入口（解 P0-1 + P0-2）

这是收益最大的一处改动，同时修掉两个死路。

1. `OnboardingPick` 的 registry 列表逻辑抽成 `features/tools/RegistryPicker.tsx`（纯搬移，不改行为）。
2. 工具页顶部新增「安装新工具」区块：搜索框 + 结果列表 + 「加入清单」。工具页导航名改为
   **「工具」**（去掉「已安装」误导），页内用两个区块区分「已安装」与「安装新的」。
3. 工具详情抽屉支持**未安装工具**：从 registry 行直接打开，`tool.versions` 为空时只渲染
   「可安装版本」区块。清单项的「改版本」入口由此打通——清单项加一个 ghost 按钮
   「改版本」→ 打开该工具详情（**不改抽屉内编辑逻辑**，守住 PRODUCT「不出现两套版本选择」的约束）。
4. 需写 ADR：工具页新增区块属于页面结构变化（STATUS 冻结项）。

### 方案 B：清单抽屉的主操作收敛为一个（解 P0-3）

- 项内「安装这一项」降级为 `.btn.sm`（次操作），文案改「只装这一项」。
- 唯一 `.btn.primary` 留给底部「统一安装 · N 项」。
- 顶部预检汇总条把「需确认 N」前置并加 amber 底板，让用户在点主操作前先看到风险项数量。
- 不改任何执行逻辑，只改按钮变体与文案；`check-design` 不受影响（无颜色字面量、无字号变更）。

### 方案 C：低成本的文案与一致性修复（解 P1-2 / P1-3 / P1-7 / P2-3）

- 删除 `APP_PHASE` 的两处渲染；侧栏底部改为单一版本徽标 `v0.1.0`；顶栏 `.phase` 移除。
  页面级状态只保留 `status-pill` 一套。
- `OnboardingOverlay` 的 Hint 移出 button：外层用 `<div className="actions">` 包住「按钮 + Hint」两个兄弟节点。
- 五个 `VIEW_META.lead` 收敛为一句「做什么」（≤ 20 字），把「先出计划、可取消、取消不算失败」
  搬进页面级 `?`；`ToolsPage` 页尾 `missingPath`、`ProjectPage` 正文说明同处理。
- 术语表收敛：`安装清单`（抽屉标题/顶栏按钮）统一为「安装清单」；`统一安装` / `安装这一项`
  保留（动作不同）；`发行版` 统一，废弃「实现」；工具表 `配置请求` 列表头加 `?` 解释
  「配置里请求的版本范围，与实际解析出的版本可能不同」。

### 方案 D：无障碍与一致性补齐（解 P1-1 / P2-4 / P2-5）

- `PresetDetailDrawer` 接入 `useDialogFocus`，删掉自建 keydown，补 `aria-describedby`。
- `.hint-pop` 增加贴边翻转：容器顶部空间不足时改为向下展开（CSS `:has()` 或按容器加修饰类）。
- 浅色主题逐页重跑 `tools/check-desktop.mjs`，并用 axe 复核正文/元信息 4.5:1。
  引擎给出的对比度只是「文字 vs 背景」单一关系，小字/禁用态/叠加层必须实测。

### 方案 E：信息架构分组（解 P1-6）

诊断页按对象分三组，组标题用新增的 `.section-title` 组件类（先补组件再写页面）：
- **mise 自身**：安装方式 / 应用更新 / 更新 mise
- **环境与配置**：shell 集成 / 配置文件与告警
- **工具与记录**：工具版本更新检查（标题加「工具」二字消歧）/ 操作历史

### 方案 F：降低无效操作与补齐出口（解 P1-4 / P1-5 / P1-8 / P2-1 / P2-2 / P2-6）

- 工具页：`installed && active` 的行不渲染「加入清单」，改为静态说明「已激活，无需加入」。
- 概览页加「下一步」区块：清单非空 → 「安装清单有 N 项待处理 · 打开清单」；
  清单为空 → 「安装新工具 · 去工具页」。空态即教学。
- 工具详情：版本列表加本地过滤框 + 「加载更多」（`REMOTE_ROW_LIMIT` 分页）；
  发行版 select 按版本数量排序并保留总数提示。
- 清单移除改为「删除 + 撤销」（5 秒内可撤销），不引入模态确认。
- 批量确认态把「需确认」项单独分组置顶，并要求一次显式勾选「我已确认这 N 项」。
- registry 搜索命中别名/bins 时，在行内标注「匹配：别名 xxx / 可执行文件 yyy」。

---

## 改动清单（建议排期）

| 优先级 | 改动 | 涉及文件 | 需要 ADR | 验证 |
| --- | --- | --- | --- | --- |
| P0 | 方案 A：registry 常驻入口 + 未安装工具详情 | `OnboardingPick.tsx`、`ToolsPage.tsx`、`ToolDetailDrawer.tsx`、`BasketDrawer.tsx`、新增 `RegistryPicker.tsx` | 是（页面结构） | `pnpm test:ui` + `check-desktop` 新断言 |
| P0 | 方案 B：清单主操作收敛 | `BasketDrawer.tsx`、`components.css`（若需汇总条底板） | 否 | `check-design` + 真机截图 |
| P1 | 方案 C：文案与术语 | `appTypes.ts`、`App.tsx`、`OnboardingOverlay.tsx`、`viewModel.ts`、五个页面 | 否 | `check-design` + `pnpm test:ui`（文案断言会变） |
| P1 | 方案 D：焦点陷阱 + Hint 翻转 + 浅色验证 | `PresetDetailDrawer.tsx`、`components.css`、`tools/check-desktop.mjs` | 否 | CDP 键盘断言 + axe |
| P1 | 方案 E：诊断页分组 | `DiagnosticsPage.tsx`、`components.css` | 否 | 真机截图 |
| P2 | 方案 F：无效操作、出口、撤销、批量隔离 | `ToolsPage.tsx`、`OverviewPage.tsx`、`ToolDetailDrawer.tsx`、`BasketDrawer.tsx`、`BatchPanelView.tsx` | 否 | `pnpm test:ui` + 真机 |

**共同约束**：任何落地都遵守 DESIGN-SYSTEM §9——先令牌、再组件、再页面；不新增单页样式；
双主题 + 键盘各验一次；`node tools/check-design.mjs` 必须通过。

## 未验证 / 局限

- 本次评审基于代码与既有截图，**未启动应用实测**；浅色主题下的实际对比度、Hint 气泡是否真被裁剪、
  嵌套 button 的读屏行为，都需要在真机上复核。
- `ui-ux-pro-max` 的 `audit` 对本仓库基本只报 UX-004（按钮是原生 `<button>`，属误报），
  其价值在于指南库比对，不在代码扫描。
- 未评估 macOS / Linux 下的渲染差异（STATUS 已记为未验证）。
