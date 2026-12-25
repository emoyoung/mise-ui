# 设计系统

Last updated: 2026-12-10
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
| `--sidebar-accent` | 侧栏行的悬停 / 选中表面 | `.nav-item:hover`、`.nav-item.active` |
| `--muted` | 次级表面 | `.seg` 轨道、行内 `code` |
| `--accent` | 悬停 / 选中表面 | 导航悬停、表格行悬停 |
| `--raised` | 从 `--muted` 轨道上抬起的面 | `.seg` 选中项；深色下 `--card` 比轨道暗，不能拿来做选中态 |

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

### 侧栏导航（应用外壳）

结构固定为四段：**品牌 → 无标签首页 → 分组 → 页脚**。分组与顺序由 `appTypes.ts` 的 `NAV_GROUPS` 决定，标记与面包屑都从这一处取值，不手写第二份。

| 元素 | 类名 | 规则 |
| --- | --- | --- |
| 品牌 | `.brand` + `.brand-mark` + `.brand-name` + `.brand-meta` | 名称 15px semibold，版本单独一行 12px muted；**不在品牌行放英文徽章** |
| 分组标签 | `.nav-label` | 12px `--faint` + `--tracking-wide`；只做分区，不加粗、不加大写转换 |
| 导航行 | `.nav-item` + `.nav-icon` + `.nav-text` | 行高 32px，图标 16px，图标左轴统一 16px；文字 13px，过长省略 |
| 计数 | `.nav-count` | 右侧对齐、18px 圆角底、`tabular-nums`；数量为 0 或未加载完**不显示**，不写「0」 |
| 页脚 | `.sidebar-foot` + `.sidebar-note` | 上边框分隔；放「重新查看引导」与免责说明 |

- 图标：`components/NavIcon.tsx`，24 网格、`stroke-width: 1.8`、`currentColor`、`aria-hidden`。与工具品牌图标（simple-icons 实心路径）是两套东西，不要混用。
- 选中态 = `--sidebar-accent` 表面 + 1px `--sidebar-border` 内描边 + `--primary` 图标 + medium 字重；**不用**彩色整行底、左侧色条或第二个强调色。悬停只加表面、不改字重，保证悬停与选中可区分。
- 分组按用户任务划分：首项「概览」不挂标签（避免「工作台」组里只有一个「概览」的同义反复），其余分「工具」「环境」。**不为单项新开一组**；新增页面先挂到现有组。
- 面包屑与分组同源：`工具 / 安装`；首项只显示页面名。
- 免责说明（非官方、与 mise 无关）只放页脚 `.sidebar-note`，用中文陈述句；不做成品牌旁的 `UNOFFICIAL` 徽章——读不懂也不解释。
- 侧栏不承载操作按钮组、不放入口卡片；页脚最多一行动作 + 一句说明。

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

路径字段用 `.input-row`：输入框 + `.btn.sm.ghost`「浏览…」。手输保留（路径常来自文档、聊天记录或另一台机器），按钮只调用系统目录选择，不替代输入。设置页的两行路径字段用 `.settings-fields.paths` 单列——两列会把输入框压到约 260px，长路径不可读。预览（非 Tauri）里按钮禁用并说明原因。

### 开关

`.switch-field > .switch-label + .switch`（`role="switch"` + `aria-checked`，34×20，圆钮 14）。

- 只用于**单一布尔决策**（装完要不要设为默认）；两个以上互斥选项用 `.seg`，不要用开关。
- 打开：`--primary` 填充 + `--primary-foreground` 圆钮；关闭：`--muted` 轨道 + `--border-strong` 描边 + `--muted-foreground` 圆钮。不用红色表示关闭——关闭不是错误。
- 标签写在开关左侧、可点击（用 `<label>` 包住）；标签说明「打开后发生什么」，不写「是否…」问句。

### 安装清单

`.basket-drawer`（460px）+ `.basket-item`：**一项三行**，配置影响只在标题旁的 `?` 里讲一次。

- 第一行 `.basket-item-head`：`.basket-item-name`（等宽、省略号）+ 预检徽标 + `.basket-item-remove`（`×`，hover 才转红）。
- 第二行 `.basket-item-note`：一句后果（「本机未安装，将下载」「已安装，不会重新下载」），超过一行就说明该进计划弹层。
- 第三行 `.basket-item-controls`：`安装后设为默认` 开关 + `更改版本`（`.btn.sm.ghost`）。
- **不要**在列表里放命令预览、配置目录、来源、逐项长说明，也不要放「安装此项」——安装只有底部一个入口（统一安装）。
- 同一工具多个版本都设为默认时，顶部 `.risk-group` 只提示「有 N 个版本都设为默认；安装后只有最后一项生效」，**不做自动去重**：取舍是用户的决定。
- 汇总用事实短句（`升级 3 · 下载 3 项`），不写完整句子。

### 抽屉与浮层

`.overlay.side` + `.drawer`（460px、`--popover`、`--shadow-lg`、遮罩 `--scrim`）。Escape 关闭，点击遮罩关闭；危险或耗时操作进入可取消的操作面板。

计划确认用 `.overlay.center` + `.card.plan-dialog`（520px、内容区可滚）：标题写动作（「安装最新版」「切换全局默认」），正文先摆命令与写入目标，确认后才执行（ADR-0018）。

### 概览页（面板与统计条）

概览按「我有什么 → 要处理什么 → 环境是什么」排序，三段各用一个 `.panel`（`--card` + 1px 边框 + `--radius-lg` + 20px 内边距，纵向 flex）。

- **已安装工具**是这一屏的主视觉，占满整行：`.panel-head`（标题 + 「管理全部」）+ `.stat-strip` + `.tool-tiles`。
  - `.stat-strip`：四格 `repeat(4, minmax(0, 132px))`，`dt` 12px muted 在上、`dd` 22px 等宽 semibold 在下，底部一条发丝线。**不做成四张独立卡片**——等宽方块互相抢注意力，读者只会得到四个数字；数字用等宽体，和版本号同一套语言。
  - 四格固定为 `工具 / 版本 / 未生效 / 配置声明`：前两个是体量，`未生效` 是唯一会变化的异常项，`配置声明` 回答「这些工具是配置文件声明的还是手动装的」。mise 版本、安装方式这类环境事实不放这里——它们在右下角的运行时面板。
  - `.tool-tiles`：`repeat(auto-fill, minmax(196px, 1fr))`（900px 内容区四列、860px 窗口两列），`.tool-tile` 是**按钮**，点进已安装页。格内 = `.tool-icon`(30px) + 名称（13px medium，单行省略）+ 生效版本（12px 等宽 muted）+ 6px 状态点（生效 `--success`，未生效 `--muted-foreground`）。
    - 名称与版本**分两行**：`java` 的 `temurin-25.0.4+101.0.LTS` 放同一行会把名称挤成「j…」。
    - 描述不进格子（196px 装不下），放 `title`；已安装页才是读描述的地方。
    - 末格固定为动作：还有更多时是「还有 N 个 ›」，否则是虚线边框的「＋ 安装工具」。网格永远填满，不留空格。
- **需要处理**：`.todo-action`（`--primary-surface` 底 + 主按钮，只给安装清单）+ `.todo-list`（整行可点的 `.todo-item.is-link`，右侧 `›`，悬停 `--accent`）。告警由 `warningSummary()` 翻成「结论 + 后果」，**不摆 doctor 英文原文**；未知告警只截首行并指向诊断页。
- **mise 运行时**：`.env-ident`（26px 等宽版本号 + 12px 平台）+ `.env-chips`（安装方式带 `?` 提示、自更新）+ `.env-checks`（三行状态点）+ `.env-facts`（配置文件名、数据目录，只显示最后一段，整条路径在 `title`）。
- 双栏 `.overview-body` 用 `align-items: stretch`，两栏底边对齐；页脚 `.panel-foot` 用 `margin-top: auto` 贴底，不画分隔线。

### 诊断页（事实行与证据折叠）

诊断页按「有没有事 → 环境是什么 → 更新谁 → 检查与记录」排序，整页是 `.panel-stack` 里的若干 `.panel`。**不再一卡一数据源，也不逐卡写能力说明**（ADR-0044）。

- **需要处理**：`.todo-list.is-static` + `.todo-item`。只放确定的问题（doctor 告警、shell 完全未生效）；`.todo-title` 写结论、`.todo-note` 写后果，右侧一个 `.btn.sm.ghost`。没有问题时用 `.todo-empty` + 绿点 + 「环境正常」。
- **环境**：`.fact-list > .fact`。一行一个问题：`.fact-label`（12px 辅助色，80px 列）、`.fact-value`（13px medium，可含 6px 状态点）、`.fact-note`（12px 辅助色，一句后果）、`.fact-action`（至多一个动作）。
  - 证据放 `.fact-detail`（`<details>` + `.warning-details`，缩进对齐值列），默认收起；首屏只留结论。
  - 计划、下载说明、错误这类交互展开用 `.fact-expand`（整宽内嵌面板）；不要把长文本塞回事实行。
  - 行内动作要给结果，不是解释：如「打开目录」调 `reveal_path`。
- **更新**：两行——`mise 本体` 与 `本应用`；先把「更新谁」分开，再给各自的动作。不要用两张标题近似的卡片。
- **工具版本 / 操作历史**：检查结果必须给出口（去安装页升级）；历史默认 5 条，可展开到最近 20 条。
- 只读边界（不写 mise 配置、不改 shell profile）写在面板头的 `?` 里一次，不在每块重复。
- 事实行不做整行点击；要可点就用 `.todo-item.is-link`（概览）。

### 已安装工具卡片

`.tool-grid`（`repeat(auto-fill, minmax(340px, 1fr))`，900px 内容区正好两列）+ `.tool-card`（`--card`、1px 边框、`--radius-lg`、16px 内边距、纵向 flex）。

- **卡头** `.tool-card-head`：`.tool-icon`（28px 方底 + 16px 单色 SVG）+ `.tool-card-title`（`.tool-name` 15px semibold + `.tool-desc` 12px muted 单行省略）+ `.tool-card-meta`（12px muted，**只有多版本才出现**：`3 个版本`；未设默认时写 `3 个版本 · 未设默认`）。
  - 图标来自 `features/tools/toolIcons.ts`（simple-icons v15，CC0）：**一律单色**，品牌色会让整页变成调色盘，也破坏「强调色只有一处」；未收录的工具用 `.tool-icon-text` 首字母标记，两者共用同一个方底，左轴不会错位。
  - 描述来自 `mise registry --json`（`useToolDescriptions`，整个会话缓存一次）；没有描述就不占位、不写「暂无描述」。
  - 版本号保持等宽 13px——工具名与版本号都用等宽时，扫视分不出谁是主体。
- **卡身** `.card-versions`：内嵌 `--background` 面板 + 1px 边框 + `--radius-md`，**只放当前生效的那一个版本**：
  - 取哪一行：默认 → 已安装 → 配置声明的那个（`installedStatus`）。卡片回答的是「现在用的是哪个」，不是「一共有哪些」。
  - 默认行 `.is-default` 用 `--accent` 表面 + 加粗 + `.installed-default`（6px `--success` 点 + 「默认」）；没有默认时右侧写 muted「未设默认」，不在这里放「设为默认」按钮；未安装（配置请求但没装）才用 `.btn.sm`「安装」。
  - **不要**在卡片里铺开多行版本、每行带「设为默认 / 卸载」——一张卡会变成版本表格，扫一眼说不出结论，也把「管理版本」架空。多版本的全貌在工具详情（见「工具详情与版本筛选」）。
- **卡脚** `.tool-card-foot`：`margin-top: auto`；左侧「卸载 / 卸载全部」（`.btn.sm.ghost.card-uninstall`，`margin-right: auto`）是**工具级**动作，右侧「管理版本 ›」进详情。同一行卡片高度不一时按钮仍贴底。
- 文案只写例外：请求值与版本号相同就不显示「配置请求」；本页不逐行写「已安装」；已下载但没有配置引用才写「无配置引用」；未安装用 `--warning` 文字 + `.btn.sm`「安装」。
- 版本号本身已含发行版前缀，**不再单独显示发行版徽标**；安装路径不进卡片（`title` 给全文，完整路径在工具详情里）。
- 顶部工具栏 `.installed-toolbar`：`.seg` 分类筛选 + `?` 提示 + 右侧 `.search`。分类与安装页同一套（`语言 / 工具链 / 实用工具 / 数据 / 基础设施`），精选目录外的工具归「其他」；**0 项的分类不出现**（`全部 7 / 语言 4 / 工具链 2 / 其他 1`），不做「数据 0」这种按钮。筛选作用在**工具**上，命中后仍显示该工具的全部版本。
  - 不用 mise 的内部状态分档（多版本 / 无配置引用 / 未安装）：那是实现细节，本机 7 个工具里往往只有 1 个或 0 个，点进去不是空页就是单项。用户在这一页的分类诉求是「装了哪些语言、哪些工具链」。
- 这一页**不出现「加入清单」**——清单只承载安装，已安装版本进清单只会变成零收益的「复用」项（ADR-0039）。

### 卸载确认（已安装页）

- **入口分两层**：
  - **工具级**：卡片脚「卸载 / 卸载全部」——删的是整个工具（多版本时含全部版本），所以按钮在卡片上。
  - **版本级**：工具详情的「已安装版本」每行末尾 `.btn.sm.ghost.card-version-remove`「删除」——平时 muted，悬停才用 `--destructive` + `--destructive-surface`。它不该和「设为默认」抢注意力。
  - **当前生效的版本不提供删除**：按钮 `disabled` + `title`「当前生效的版本不能删除；先把其他版本设为默认」，并在列表下写一句同样的说明。删掉正在用的版本等于让工具立刻失效；要移除工具请用卡片脚的「卸载」。
  - 删除按钮的 `muted` 必须写成 `.btn.ghost.card-version-remove`：单类名的优先级低于 `.btn.ghost`，颜色会被覆盖回前景色，与「设为默认」看起来一模一样。禁用态同理要覆盖 `.btn:disabled` 的浅底，否则深色下是一块亮斑。
- **弹层**：复用 `.overlay.center` + `.card.plan-dialog`。标题写动作（`卸载 node@22.11.0` / `卸载 node 的全部版本`），正文依次是命令、将删除的安装目录、默认版本警告、配置选项、其他配置警告（项目 / `config.override.toml`）。
- **配置选项** `.check-row`：一行 checkbox + 「同时从全局配置移除（node@22）」；下面一句后果说明「不移除的话，会以未安装留在列表里，下次安装会重新下载」。版本级默认不勾，工具级（全部版本）默认勾选（ADR-0042）。
- **确认按钮**用 `.btn.danger`（`--destructive-surface` 底 + `--destructive` 文字 + 同色描边），整页只有这一处红色动作；取消仍是 `.btn`。
- **结果**：成功 `install-ok` +「已卸载 …，并从全局配置移除」；第二步失败时保留「已卸载」并在下面用 `.warning` 写配置失败原因；输出尾部进 `.install-output`。
- 卸载成功后**不要立刻刷新页面**：`state` 进入 loading 会让本页连同弹层卸载，用户看不到结果。关闭弹层时再刷新（`InstalledPage` 用 ref 记录是否有变更）。

### 工具详情与版本筛选

`.drawer` 内分两段：**已安装版本**（管理）与**可安装版本**（挑选）。

**已安装版本**（`data-installed-section`）

- 一行一个版本：版本号 + `使用中`（`.installed-default` 绿点）/ `未安装`（`.pill.amber`）；安装路径只放 `title`，不占一行——这一行要回答「切哪个、删哪个」，被省略号截断的路径不参与决定。
- 动作：未生效的写「设为默认」（`.btn.sm`，带边框）→ 走计划确认；生效的写不写按钮、只留禁用「删除」；未安装的给「安装」。
- 删除在抽屉内打开 `UninstallDialog`（叠在抽屉之上，位置仍是 `fixed`）；卸载成功后**只更新抽屉内的本地列表**，关闭抽屉时才让外壳重读快照——立刻重读会让整页 loading、抽屉与结果面板一起卸载。
- 关闭抽屉、遮罩、× 都走同一个 `close()`：有卸载改动才 `onChanged()`。两个 dialog 的 Escape 由 `focus.ts` 的面板栈裁决，只有最上层响应。

`.drawer` 内的「可安装版本」区块：发行版下拉 → `.version-filters`（`.seg` 通道 + `.search` 过滤）→ `.version-list`。

- **发行版选择**：`.field` 内是 `.field-row`（`.field-label` 左 + `.field-hint` 右，右侧写 `53 个可选`）+ `SelectMenu`（`components/SelectMenu.tsx`）。
  - **不用原生 `select`**：它的展开列表由系统绘制，行高、灰底、滚动条都不受控，和整页不是一套。`SelectMenu` 是自绘 listbox：`.select-trigger`（32px、令牌底色、自绘 14px chevron、展开时显示焦点环）+ `.select-pop`（portal 到 `body`、`position: fixed`、`--popover`、`--shadow-md`、最高 280px）。
  - 交互：`↑↓` 移动、`Enter` 选中、`Esc` 只关列表（在 `window` 捕获阶段拦截，早于抽屉在 `document` 捕获的关闭）、点外部或滚动画布关闭；选项超过 8 个才出现 `.select-search`，输入即筛选。定位与 `Hint` 同一套：不能用 `absolute`，会被抽屉的 `overflow-y` 裁掉。
  - 选项行 `.select-option`：名称左、版本数右（`.select-option-hint`），选中项加勾并加粗；悬停与键盘移动共用 `.is-active`，不出现两套「当前项」。
  - **不要用一段话罗列发行版**（「该工具有 53 个发行版：corretto、corretto-jre、… 等」）：53 个名字铺成文字是一堵墙，读完也记不住。数量写在标签行，全部发行版在下拉里，每项带版本数（`temurin · 130 个版本`），选中后才列版本。
  - 未选择时用 `.version-empty`（虚线框 + 居中 12px muted）说明「选择发行版后列出可安装版本」，不用警告色——这是正常前置条件，不是错误。
- **通道**：`全部 / 稳定版 / LTS`。LTS 只对规则明确的工具出现（node / java / dotnet）；没有 LTS 约定的工具不硬造这一档，只留「稳定版」。
- **LTS 按主版本折叠**：每条 LTS 线只列最新补丁，按钮计数也是线数（不是版本数），否则会出现「按钮写 470、列表只有 12 条」。
- 行内标记：LTS 用默认 `.pill`，预发布用 `.pill.amber`「预发布」；**不要**给 LTS 用绿色——绿色在这个抽屉里已经表示「默认」。
- **判定依据必须写在界面上**（`data-lts-note`）：LTS 是按版本号推断的，不是 mise 返回的字段；不写清楚就是把推断当官方承诺。
- 筛选只作用于已加载的列表，不触发网络请求；切换发行版时重置为「全部」。

### 分类入口（安装页）

`.catalog-grid` + `.catalog-card`（`repeat(auto-fit, minmax(150px, 1fr))`，宽屏五张一排）。

- 一张卡一个分类：`.catalog-card-head`（`.catalog-card-name` 14px semibold + `.catalog-card-count` 12px muted）+ `.catalog-card-tools`（12px muted，列 3 个代表工具 + `…`）。
- 点击整卡进入该类清单：`.picker-subhead`（`← 全部分类` + 分类名 + 数量）+ `.picker-list`；列表行 `.picker-row` 与首启共用。
- **不做标签栏，也不做吸顶标题**：标签栏容易变成照搬别人的分类条；吸顶标题在滚动时会让人以为列表卡住。分类在这里是**入口**，不是筛选器——列表始终完整，搜索始终跨全量 registry。
- 分类名与顺序：语言 → 工具链 → 实用工具 → 数据 → 基础设施，按「装一个项目时的决策顺序」排，不按字母、不按软件品类平铺。
- 精选目录在 `viewModel.ts` 的 `TOOL_CATALOG`（80 个）；registry 有 1084 个，其余靠搜索与「浏览全部」到达。

### 设置页（位置与网络）

页面由若干 `.panel` 组成（位置 / 代理 / 下载源 / 连通性），外层 `.settings` 只管纵向间距；**不吸底**保存条——设置页不长，吸底会盖住最后一两行。

**位置面板**（`data-settings-location`，放在最前——它比网络更基础）：

- 四块：应用数据（只读）、mise 本体位置（输入）、工具安装位置（输入）、配置文件位置（输入）。
- 应用数据：`.settings-ident` 里三行——`.settings-label` 14 medium、路径 `.settings-note.mono`、一句「配置在 `config/`，历史在 `state/`」；右侧 `.btn.sm.ghost`「打开目录」。路径用 mono，方便与文件管理器对照；**不要**做成可编辑输入框，用户改不了（改 `identifier` 等于换目录）。
- 两个位置输入用 `.settings-fields.paths`（**单列**）里的 `.field` + `.input-row`（输入框 + `.btn.sm.ghost`「浏览…」），`placeholder` 写默认值：
  - 本体位置：`%LOCALAPPDATA%` 的真实值（后端给 `defaultInstallRoot`）；
  - 工具安装位置：`跟随 mise（<当前 data 目录>）`，没有 mise 时写「跟随 mise 自身」；
  - 配置文件位置：`跟随 mise（<默认 config 目录>）`，后端给 `defaultMiseConfigDir`。
  - 三项都留空 = 不接管；填了才写 `MISE_DATA_DIR` / `MISE_CONFIG_DIR`。单列的理由：两列时输入框只剩约 260px，长路径与按钮互相挤，用户看不到自己填的目录。
- hint 必须说清后果：「留空 = 用 PATH / 跟随 mise」「填写后只影响本应用」「不写 mise 配置」。
- 面板底部 `.settings-actions`：左「设置保存在 `<path>`」，右「保存位置」。**独立保存**，不与网络共用一个按钮——位置影响检测与安装，改动需要单独确认。
- 迁移提示用 `.note-line`（不是警告）：搬走旧文件不是错误；迁移失败才用 `.warning` 并列出文件。

- **一行一个设置**：`.settings-row`（左 `.settings-ident`：`.settings-label` 14 medium + `.settings-note` 12 muted；右 `.seg` 分段控件）。窄窗（≤900px）改上下两行，避免分段控件被挤扁。
- **下载源列表** `.source-list > .source-row`（`grid-template-columns: minmax(0, 1fr) 200px`）：
  - 左：`.source-name` 14 medium + `.source-mech` 12 mono muted（写清机制名，如 `MISE_NODE_MIRROR_URL`，便于核对）；
  - 右：`SelectMenu` + `.source-effective`（实际生效结果，右对齐 12 muted）；
  - 选「自定义地址」时在下一行展开 `.source-custom` 输入框（`grid-column: 1 / -1`）。
  - **只有 `supported` 的工具才给选择器**；Java 这类没有镜像机制的工具显示 `.pill.out`「仅代理」+ 一行 `.source-note` 说明原因。不要给不支持的项一个禁用的下拉——那会让人以为是没配置好。
- **连通性** `.probe-group` + `.probe-row`（`grid-template-columns: 8px 96px minmax(0, 1fr) auto`）：状态点 + 名称 + mono URL + 状态码与耗时；分「当前配置」「国内镜像」两段，前者回答能不能用，后者回答要不要切。
- 页脚 `.settings-actions`：左 `.settings-path`（12 muted，写配置文件完整路径），右 `.btn.primary`「保存」；未改动时禁用。
- 侧栏「设置」放在最后并靠底（`.nav-group.is-tail { margin-top: auto }`）：它是全局配置，不属于任何一条任务流。

### 工具更新与一键升级（M11 / ADR-0052~0056）

- **目标版本是主角，主次分明**：已安装卡片用 `.tool-card-update`（`--primary-surface` 底 + 1px 边框）显示当前范围的「可升级到 <目标版本>」；跨版本线改用无底色 `.tool-card-line-hint` 文字行（「有新版本线 <线>（<目标版本>）」），不再和主升级块用同样权重。不要把更新只藏在二级页面或只写「有更新」不写目标。
- **主次入口**：概览「需要处理」只统计当前范围的 `items`；跨版本线用无底色 `.update-line-hint` 次要行呈现，不进入项数。升级弹层与诊断页的跨版本线候选收在 `<details class="upgrade-secondary">` 里（`.upgrade-group-title` 作 summary），默认折叠；概览次要提示进入时自动展开。单工具入口只显示该工具对应指引（不显示复选框与其他工具）。
- **忽略操作**：概览 `.todo-actions` 与卡片 `.tool-card-update-actions` 里的「忽略」统一用 `.btn.sm.ghost`；忽略后提示消失，设置页列出已忽略条目（`data-ignored-updates`）并提供「恢复提醒」。不要给忽略加主色或警告色。
- **升级弹层**：`.plan-dialog.upgrade-dialog`（620px）沿用计划弹层的遮罩、标题与焦点规则；每个升级项是 `.upgrade-row`（复选框 + 工具名 + `.upgrade-target` 当前 → 目标 + 策略说明；单工具模式无复选框），精确锁定项的「跟随版本线 / 保持锁定」用 `.seg`，跨版本线候选单独成组并带 `.pill.amber`「新版本线 <线>」。
- **计划确认态**：`.upgrade-plan-item` 列出工具、当前 → 目标、`.pill.amber`「会写配置」、配置请求变化、`.upgrade-command` 命令与下载源；主按钮写明「确认升级 N 项」；运行态复用 `.batch-progress` / `.batch-bar` / `.batch-log`，取消按钮沿用批量语义。
- **页面入口**：概览「需要处理」的 `.todo-action` 用次按钮「查看升级」（不抢安装清单主操作）；已安装工具栏加「检查更新」；诊断页「工具版本」保留手动检查，表格新增「目标版本」列，跨线候选用 `.diagnostics-lines` 单独分组并折叠。所有入口只打开弹层，不在行内直接写配置。
- **工具详情策略**：不用全局模式开关，动作直接放在版本行上——「全部 / 稳定版」的具体版本行默认「锁定此版本」（精确版本），有规则时另给 ghost「跟随 X 线」（提示里写当前目标）；「LTS」视图每行本来就是版本线，主操作为「跟随 X 线」，次操作为「锁定此版本」。版本行允许换行，避免两个动作挤压版本号与日期。

### 下载源标注（计划与批量）

- 单次计划：`.install-source`（12 muted）放在命令说明下方，文案「下载源：国内镜像 · npmmirror」。**必须能在确认前看到**，不能只在设置页里存在。
- 批量计划行：`.batch-plan-row` 内用 `.batch-plan-body` 纵向排「命令 + 下载源」，不要把源塞进同一行——长命令会被挤成两行，源也被推到边上。
- 「复用」项不显示下载源：它不会下载，写了只会让人以为还要再下一遍。
- 运行态同样显示（批量进度条上方、mise 一键安装的下载进度下方），因为「慢」发生在运行时，不是计划时。

### 批量安装的运行态（进度与日志）

- **两条进度条分工**：`.batch-bar`（6px，`--primary`）表示「项」的进度；`.batch-bar.is-download`（3px，`--accent`）表示当前项的字节进度，放在总条下方，配一行 `.batch-download-note`（`当前下载 68% · 96 MB / 141 MB · 88 kB/s`）。不要合成一条——「第几项」与「这一项下了多少」是两件事。
- **日志按任务替换**：后端把 mise 的 `\r` 进度帧标为 `transient`；前端按任务 key 替换同一条，不追加。任务结束时移除该项的进度行，只留「✓ / ✗」结论。
- **日志行分两档**：`.batch-log-line` 用 `--foreground`（历史事件），`.batch-log-progress` 用 `--faint`（会被下一次刷新替换的状态）。进度行不是历史，不该和完成/报错同样亮。
- 日志容器固定高度、自动滚到底部；不要让用户以为日志到底了还在等。
- 进度解析失败时只隐藏下载条，日志照常显示原文；不要因为格式变化让安装失败。

### 一键安装的位置选择（M10-02 / M7-31）

计划态先显示三行默认位置（`.kv`）：mise 本体（`binDir`）、工具目录、配置目录；默认跟随 mise，不写 `MISE_DATA_DIR` / `MISE_CONFIG_DIR`。位置是高级项，折叠在 `.text-link`「自定义安装位置」后面：

- 展开后 `.install-path`：根目录 + `DirectoryButton`（`placeholder` 用 `plan.installRoot`）；下方「mise 本体（随根目录）」只读展示 `<根>\mise\bin`。
- 工具目录与配置目录各一个 `.field` + `.input-row`，初始值由根目录派生（`mise-data` / `mise-config`）；可单独改，改过的项不随根目录重算。
- 改根目录必须重新出计划：`binDir`、`alreadyInstalled` 都会变。重新计算前按钮 `disabled`（值没变时）。
- 只有用户显式填过才在安装成功后写入 `config/mise.json` 并同步用户环境变量；用默认路径装不落盘，未来平台默认变化才能跟随。
- 目标目录由后端校验：等于或位于 mise-ui 自身安装目录时拒绝（升级/卸载会删除），错误在计划阶段显示，不静默接受。
- 自定义配置目录时，新目录没有 `config.toml` 就从旧全局配置复制一份（不移动原文件）；完成页要说明来源。

### 首次启动引导

`.overlay.onboarding` + `.onb-card`（640px、圆角 `--radius-xl`、`--popover`、`--shadow-lg`、`max-height: 88vh`，内容区独立滚动）。

- 头部：`>_` 标记 + 产品名 + `.pill`「首次启动」+ 三步指示 `.onb-steps > .onb-step`（当前步 `.on` 用 `--primary`，未到步用 `--faint`）+ 关闭按钮。
- 每屏只有一个 `.btn.primary`（「挑选工具」/「下一步」/「查看安装清单」）；跳过类动作一律 `.btn.ghost`。
- 列表行 `.picker-row`：名称与描述各占一行（长名字与长描述都省略号截断，`title` 给全文），右侧只放 `.btn.sm` 动作。**不要把后端串、路径塞进行内**——会把名称挤断。首启与安装页共用同一套类，不要各写一份。
- 任何一步都能关闭；关闭即记录「看过引导」，所以文案必须说清这一步是可选的。

### 提示与空状态

- **网络帮助（M8-02）**：`.network-help`（`--warning-surface` 底 + `--border` 描边 + `.dot.amber`）只出现在下载失败的错误旁边，标题「下载被网络中断」+ 原始错误 + 两个动作：`.btn.sm.primary`「启用国内镜像并重试」、`.btn.sm.ghost`「网络设置」。不要把它做成全局 toast——失败发生在具体位置，修复入口也应在那。
- **「?」提示（M6-01 / ADR-0035）**：`.hint > .hint-btn + .hint-pop`。用于承载「原因、边界、免责、实现细节」这类**不是当前决策必需**的文字；正文只留状态、目标、体积与下一步。
  - 触发元素必须是 `<button>`（键盘可聚焦）；悬停、键盘聚焦、点击后保持聚焦都会显示，`Escape`、移出、失焦收起。
  - 气泡通过 portal 挂到 `body`、`position: fixed` 定位：**不能**用 `position: absolute` —— 祖先的 `overflow`（`.content`、`.stat small`、`.table-wrap`）会把它裁掉，`left: 50%` 在靠边时还会越出视口。
  - 坐标按锚点计算后夹进视口（左右各留 8px）；上方放不下自动翻到下方，`placement` 只是首选方向。滚动或改变窗口尺寸时收起，下次悬停重新计算。
  - 气泡 `max-width: min(320px, 100vw - 16px)`，`--text-xs` + `--leading-relaxed`，`--popover` 底 + `--shadow-md`，`pointer-events: none`（避免抢鼠标事件造成闪烁）。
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

### 文案规范（界面文字一律照此写）

- **动作按钮用动宾结构，2–4 字**：安装、加入清单、统一安装、选择版本、设为默认、更改版本、移除、撤销、重试。不写「装这一个」「挑一个」「点一下」这类口语。
- **一个动作只有一个说法**：同一件事全站用同一个词（见 `viewModel.ts` 的 `TERMS`），不因页面不同换同义词。
- **状态用名词短语**：最新版 / 已安装 / 激活 / 未安装 / 需确认。不写「已经装好了」这类描述句。
- **说明句是陈述句**：一句话只讲一件事，句末用句号；不用感叹号，不用「吧 / 呢 / 啦」，不写「想再装一个？」这类反问。
- **不暴露内部信息**：里程碑编号、ADR 编号、`doctor --json` 这类命令名、JSON 字段名、进程树、预检内部码都不进正文；需要时放进 `?` 提示或诊断页。
- **标题不重复正文**：卡片标题写结论（「安装新工具」「更多版本」），副标题不再复述同一句话。
- **空状态必须给出口**：一句原因 + 一个动作（前往安装 / 清空搜索 / 重试），不留死路。
- **数字要带单位与口径**：「92 MB」「3 个版本，1 个激活」，不写裸数字。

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
