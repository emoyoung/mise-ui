# 设计系统

Last updated: 2026-12-08
Status: v1 生效。所有新界面、改版与修样式都必须遵守本文件；不符合的实现会被 `node tools/check-design.mjs` 拦截。

## 0. 一句话

**骨架用 Magpie，视觉用 shadcn/ui。** 结构像桌面应用（固定侧栏、卡片分组、独立滚动区），观感像一套有纪律的组件库（语义令牌、单一半径阶梯、克制的边框、清晰字阶）。

## 1. 为什么要重做

上一版把「紧凑」理解成了「小」：正文 9–11px、标签 8–9px、颜色写死在各处，结果是没有字阶、没有层级，界面对比度低、行距挤，看起来像十年前的开发者面板——这一点在产品负责人看过真实截图后被明确否掉。

新方案保留 Magpie 的桌面骨架，但把视觉规则换成 shadcn/ui 的一套：

| 来源 | 贡献 | 不采用的部分 |
| --- | --- | --- |
| Magpie | 固定侧栏 + 顶栏 + 独立滚动内容区；卡片分组；紧凑但有呼吸的密度；单一强调色；可取消的操作面板 | WinUI 专属材质、系统强调色跟随、Mica 特效 |
| shadcn/ui | OKLCH 语义令牌成对使用；由 `--radius` 派生的圆角阶梯；1px 边框 + 低幅度阴影；12/13/14/15/22 字阶；可见焦点环；组件变体划分 | Tailwind 工具类、Radix 依赖、动画库 |

我们额外补的一层：**状态语义**（成功 / 警告 / 错误 / 信息底板）与**桌面密度**（控件 28–36px、表格行 38–44px）。这两项 shadcn 默认不覆盖，属于本产品自有。

## 2. 权威顺序

当文档、原型与代码不一致时，按以下顺序判定：

1. `apps/desktop/src/ui/tokens.css` —— 令牌唯一事实源（颜色、字阶、间距、圆角、阴影）。
2. `apps/desktop/src/ui/components.css`、`apps/desktop/src/styles.css` —— 真实实现。
3. `docs/design/styleguide.html` —— 上述 CSS 的可视渲染，用于对照与复制标记。
4. 本文件 —— 规则、取舍与流程。
5. `docs/design/prototype.html` —— **仅** M0 流程证据，页面结构已冻结；视觉不再回写，不要照抄它的配色与字号。

`styleguide.html` 由 `node docs/design/build.mjs` 把产品 CSS 内联生成，因此它与实现结构性同步，不存在第三份样式。

## 3. 颜色

### 3.1 规则

- 颜色只能在 `tokens.css` 中定义。其他样式文件一律 `var(--token)`，**不得**出现 `#hex`、`rgb()`、`hsl()`、`oklch()` 字面量。
- 每个语义令牌成对使用：`--x` 是表面，`--x-foreground` 是它上面的文字与图标色。
- 明暗两套必须定义同一批令牌；新增令牌必须同时写两个主题块，否则另一种主题会露底。
- 强调色全局只有一处（`--primary`），不叠加第二个品牌色。

### 3.2 表面层级

| 令牌 | 用途 | 典型位置 |
| --- | --- | --- |
| `--background` | 应用底色、输入框内部、代码块 | 内容区、`.command`、`.search` |
| `--card` | 卡片表面，比底色亮一档 | `.card`、`.stat` |
| `--popover` | 浮层表面，比卡片再亮一档 | `.drawer`、弹层 |
| `--sidebar` | 侧栏，比底色暗一档 | `.sidebar` |
| `--muted` | 次级表面 | `.seg` 轨道、行内 `code` |
| `--accent` | 悬停 / 选中表面 | 导航悬停、表格行悬停 |

### 3.3 文字

| 令牌 | 用途 |
| --- | --- |
| `--foreground` | 主要文字、数值、可交互标签 |
| `--muted-foreground` | 说明、表头、标签、辅助信息（仍满足 4.5:1） |
| `--faint` | 占位符、分隔符、禁用导航 |

### 3.4 状态

状态色只表达状态，不做装饰；同一行最多两个徽章。

| 语义 | 前景 | 底板 | 用于 |
| --- | --- | --- | --- |
| 成功 | `--success` | `--success-surface` | 已激活、已完成 |
| 警告 | `--warning` | `--warning-surface` | 需处理、缺少 PATH |
| 错误 | `--destructive` | `--destructive-surface` | 读取失败、草稿损坏 |
| 信息/品牌 | `--primary` | `--primary-surface` | 只读标记、阶段标记 |
| 中性 | `--muted-foreground` | `--muted` | 已安装、未激活、默认计数 |

### 3.5 边框与焦点

| 令牌 | 用途 |
| --- | --- |
| `--border` | 卡片、分隔线、抽屉 |
| `--border-strong` | 虚线空状态、需要强调的分界 |
| `--input` | 输入框与按钮描边 |
| `--ring` | 焦点环（已含透明度，直接用于 `outline` / `box-shadow`） |
| `--scrim` | 抽屉遮罩 |

## 4. 排版

| 令牌 | 尺寸 / 行高 | 字重 | 用途 |
| --- | --- | --- | --- |
| `--text-2xl` | 26 / 1.3 | 600 | 引导页大标题 |
| `--text-xl` | 22 / 1.3 | 600 | 页面 `h1`、统计数值 |
| `--text-lg` | 17 / 1.3 | 600 | 抽屉标题、分节标题 |
| `--text-md` | 15 / 1.3 | 600 | 卡片 `h2` |
| `--text-base` | 14 / 1.6 | 400 | 正文段落、引导文案 |
| `--text-sm` | 13 / 1.45 | 400–500 | 表格单元格、按钮、导航、键值对 |
| `--text-xs` | 12 / 1.45 | 400–500 | 表头、徽章、说明、元信息 |

规则：

- **12px 是下限。** 不再出现 9/10/11px 的正文或标签。这是上一版「显旧」的主因，也是被 `check-design` 拦截的项。
- 字重只用 400 / 500 / 600。标题加粗但不加粗到 700，避免中文发糊。
- 中文标题加 `--tracking-tight`（-0.015em），正文不缩字距。
- 界面默认启用 `tabular-nums`，版本号、计数、时间在表格中对齐。
- 长文本不写死宽度：正文段落 `max-width: 76ch`，空状态说明 `42ch` 并 `text-wrap: balance`。
- 路径、版本、命令用 `--font-mono`；中文说明不用等宽字体。

## 5. 间距、圆角与尺寸

- 间距：4px 网格，令牌 `--space-1 … --space-12`（4/8/12/16/20/24/32/40/48）。
- 页面内边距：`24px` 上下，左右 `clamp(16px, 3.5vw, 40px)`，随窗口收缩。
- 卡片内边距 `20px`，卡片间距 `16px`，卡片标题到内容 `16px`。
- 圆角：`--radius: 10px` 派生 `sm 6 / md 8 / lg 10 / full`。**改一个值整体缩放**，不要逐处写像素。
- 控件高度：`--control-sm 28`、`--control-md 32`、`--control-lg 36`。
- 骨架：侧栏 `232px`、顶栏 `56px`、抽屉 `460px`。
- 阴影只用 `--shadow-card / sm / md / lg`；深色下阴影极弱，层级靠表面与边框建立。

## 6. 组件配方

标记与类名以 `styleguide.html#components` 为准，此处只写选择依据。

### 按钮

| 变体 | 类名 | 何时用 |
| --- | --- | --- |
| 主操作 | `.btn.primary` | 会改变系统状态的动作。**每屏最多一个**（统一安装、确认写入） |
| 次操作 | `.btn` | 一般动作、打开面板（加入清单、查看详情） |
| 轻量 | `.btn.ghost` | 可重复的低权重动作、状态型入口（重新检测、已在清单） |
| 小尺寸 | `.btn.sm` | 表格行内、徽章旁 |

- 只读页不得出现 `.btn.primary` 之外的主色填充；「只读」状态下不要用主操作诱导用户以为能执行。
- 禁用态必须保留文案并保持可读（`opacity: .45`），不要变成空白按钮。
- 按钮文案说明结果（「加入清单」），不用「确定 / 取消」这种脱离上下文的词。

### 徽章

`.pill` + `accent / green / amber / red / out`；`.status-pill` 用于页面级只读标记。徽章表达状态，不承担点击。

### 卡片

`.card` + `.card-kicker`（等宽小标签，说明数据来源，如 `mise doctor`）+ `h2` + `.card-head`。

- 一张卡片只讲一件事；标题写结论（「诊断告警」「独立安装」），kicker 写来源。
- 卡片之间的层级差不超过一档表面色；不要在卡片里再套重边框卡片。

### 表格

`.table-wrap > table`，工具表用 `.tools-table` 固定列宽。

- 表头 12px `muted-foreground` + 下边框；单元格 13px；行内边距 12px。
- 路径列允许换行（`overflow-wrap: anywhere`），不省略号截断——用户需要判断真实路径。
- 行悬停用 `--accent`；状态用徽章；行内动作按钮用 `.btn.sm`。

### 输入与分段控件

`.search` / `.input`（高 32、`--input` 描边、聚焦 3px 焦点环）；`.seg`（轨道 `--muted`、选中项抬到 `--card` + `--shadow-sm`）。分段控件不用彩色填充表示选中。

### 抽屉与浮层

`.overlay.side` + `.drawer`（460px、`--popover`、`--shadow-lg`、遮罩 `--scrim`）。Escape 关闭，点击遮罩关闭；危险或耗时操作进入可取消的操作面板。

### 首次启动引导

`.overlay.onboarding` + `.onb-card`（640px、圆角 `--radius-xl`、`--popover`、`--shadow-lg`、`max-height: 88vh`，内容区独立滚动）。

- 头部：`>_` 标记 + 产品名 + `.pill`「首次启动」+ 三步指示 `.onb-steps > .onb-step`（当前步 `.on` 用 `--primary`，未到步用 `--faint`）+ 关闭按钮。
- 每屏只有一个 `.btn.primary`（「挑选工具」/「下一步」/「查看安装清单」）；跳过类动作一律 `.btn.ghost`。
- 列表行 `.onb-row`：名称与描述各占一行（长名字与长描述都省略号截断，`title` 给全文），右侧只放一个 `.btn.sm`。**不要把后端串、路径塞进行内**——会把名称挤断。
- 任何一步都能关闭；关闭即记录「看过引导」，所以文案必须说清这一步是可选的。

### 提示与空状态

- **「?」提示（M6-01 / ADR-0035）**：`.hint > .hint-btn + .hint-pop`。用于承载「原因、边界、免责、实现细节」这类**不是当前决策必需**的文字；正文只留状态、目标、体积与下一步。
  - 触发元素必须是 `<button>`（键盘可聚焦），可见性由 `.hint:hover` 与 `.hint:focus-within` 控制，不用 JS 开关、不引入浮层库。
  - 气泡 `max-width: 320px`，`--text-xs` + `--leading-relaxed`，`--popover` 底；绝对定位，不挤占布局，可放在标题、按钮或表格单元格里。
  - 组件：`apps/desktop/src/components/Hint.tsx`；`aria-describedby` 关联气泡，读屏在聚焦时读到同一段文字。
  - **判定标准**：如果一句话删掉后用户仍能完成当前操作，它就该进提示，而不是留在正文。
- 错误：`.error-text`（等宽、低饱和错误底板，可换行）。
- 警告：`.warning` 文本色，不加大色块。
- 说明：`.note-line`（12px muted），跟在操作后面解释后果。**只用于「这一步做完会发生什么」，不用于免责。**
- 列表：`.notes` 用分隔行，不再用「输入框式」盒子。
- 空状态：`.basket-empty`（虚线边框 + 一句原因 + 一个出口动作）。

## 7. 交互与可访问性

- 焦点：全局 `:focus-visible` 为 2px `--ring` 环 + 2px 偏移；不要 `outline: none` 后不补环。
- `[hidden]` 已在 `base.css` 固定为 `display: none !important`，避免被 `.app` / `.card` 的 `display` 覆盖；不要用 `style="display:none"` 代替。
- 键盘：抽屉与浮层支持 Escape；顺序动作可用 Tab 走完，且 **Tab 不会跑到背景**——三个浮层用 `apps/desktop/src/focus.ts` 的 `useDialogFocus` 做焦点陷阱（打开移入面板、Tab/Shift+Tab 在面板内循环、关闭还原到触发按钮），背景同时置 `inert`。`role="dialog"` 必须有 `aria-labelledby`（指向面板标题）与 `aria-describedby`（指引导语），关闭按钮必须有 `aria-label`（见 ADR-0028）。
- 动效：120–160ms，`--ease-out`；尊重 `prefers-reduced-motion`（已在 `base.css` 全局处理）。
- 对比度：正文与元信息均按 4.5:1 取色；状态色只在底板/前景成对出现时使用。
- 文案：只读能力不写成可执行；有副作用的动作必须写明范围（写哪个文件、影响哪些项目）。

## 8. 主题

- 默认跟随系统，`index.html` 在首帧前写入 `data-theme="dark|light"`，避免闪色。
- 明暗两套令牌必须同时可用；新增组件必须在两种主题下各看一次。
- 深浅切换不改布局、不改字重、不改间距，只换令牌值。

## 9. 新功能怎么落地（必须照做）

1. **先找现成组件**：在 `styleguide.html` 找到对应模式，复制其标记与类名。
2. **缺语义才加令牌**：先在 `tokens.css` 的明暗两个块里加 `--x` / `--x-foreground`，再在 `components.css` 用它们写组件；同时在 `styleguide.html` 补展示。
3. **不新增单页样式**：页面级 CSS 只允许出现在 `styles.css` 的骨架部分（侧栏、顶栏、内容区、页面标题）。
4. **双主题 + 键盘各验一次**：截图或实际打开原型，不能只改 CSS 就宣称完成。
5. **跑校验**：`node tools/check-design.mjs`（已加入 `pnpm check` 与 CI）。
6. **PR 勾选**：使用 PR 模板中的设计清单。

## 10. 自动校验范围

`tools/check-design.mjs` 会拦截：

| 检查 | 说明 |
| --- | --- |
| 令牌源唯一 | `styles.css` 必须按序导入 `ui/tokens.css`、`ui/base.css`、`ui/components.css` |
| 无颜色字面量 | 除 `tokens.css` 外，CSS 中不得出现 `#hex` / `rgb()` / `hsl()` / `oklch()` / 具名色 |
| 字号下限 | 所有 CSS 的 `font-size` 不得小于 12px，无例外 |
| 禁用手段 | 不得使用 `!important`；仅两处例外：`prefers-reduced-motion` 降级块与 `[hidden]` 规则 |
| 核心令牌可查 | 22 个核心令牌（颜色 / 字阶 / 圆角 / 间距起点）必须在 `tokens.css` 中存在，并在本文件中被说明 |
| 样式指南同步 | `styleguide.html` 必须内联当前三个 CSS 文件的完整内容，并含全部锚点；改了 CSS 不重建即失败 |

人工判断项（不自动校验）：层级是否只靠表面与字重建立、文案是否误导、状态色是否被当装饰用。

## 11. 变更流程

- **改令牌值**（同语义）：直接改，重跑校验，更新截图；不需要 ADR。
- **新增/删除令牌**：更新本文件第 3–5 节与 `styleguide.html`，`CHANGELOG.md` 记一条。
- **改结构**（骨架、导航、抽屉形态）：先写 ADR，再改代码，再更新 `docs/design/README.md`。
- **推翻本文件的规则**：必须写 ADR 说明理由与迁移范围；不允许在实现里悄悄绕过。
