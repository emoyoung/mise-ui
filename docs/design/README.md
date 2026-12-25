# mise-ui · 设计与原型

本目录有三个不同的东西，别混用：

| 产物 | 作用 | 是否可照抄 |
| --- | --- | --- |
| [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) | **设计规则**：令牌、字阶、间距、组件配方、新功能流程 | 强制遵守 |
| [styleguide.html](./styleguide.html) | **可视参考**：由产品真实 CSS 生成，展示令牌与全部组件 | 复制这里的标记 |
| [prototype.html](./prototype.html) | **流程原型**：M0 交付物，页面结构已冻结；数据为示例，不调用真实 mise | 只看流程，不抄视觉 |

视觉事实源是 `apps/desktop/src/ui/*.css`，`styleguide.html` 由 `node docs/design/build.mjs` 把同一批 CSS 内联生成，不存在第三份样式。
原型的配色与字号停留在 M0 版本，**不随新设计系统回写**；新界面一律以样式指南为准。

状态：原型为 M0 交付物，**2026-12-08 已签收，页面结构冻结**（新增大块页面需先写 ADR）。正式实现已覆盖 M1–M4、M5-01 与 M6（见下文「正式实现」）。路线见 [路线图](../ROADMAP.md)。

原型里的「推荐组合」在正式实现中已改名「组合模板」（ADR-0040）：原型保留 M0 命名不回写，看原型时按这个映射理解。

## 查看

直接打开 [prototype.html](./prototype.html)。单文件、无开发服务器、无外部依赖。

### 关键状态链接

| 状态 | 链接 |
| --- | --- |
| 概览 | `prototype.html#overview` |
| 推荐组合列表 | `prototype.html#environments` |
| 工具列表 | `prototype.html#tools` |
| 安装清单 | `prototype.html#basket` |
| 只读项目页 | `prototype.html#projects` |
| 设置 | `prototype.html#settings` |
| 首次启动 · 检测 | `prototype.html#onboarding` |
| 首次启动 · 未检测到 mise | `prototype.html#onboarding-missing` |
| 托盘面板 | `prototype.html#tray` |
| 工具详情（Node） | `prototype.html#tool-node` |
| 推荐组合详情（Java） | `prototype.html#preset-java` |

首启的第 2/3 步没有独立 hash，按页面内“继续”进入。浅色主题：链接后加 `?theme=light`，例如 `prototype.html?theme=light#tools`。

## 核心流程（原型）

```text
首次启动
  → 检测 mise（示例：已安装 / 未安装）
  → 跳过或挑单个工具（可切分类、加版本）
  → 可选：从推荐组合快速带入（可改可删）
  → 安装清单：改版本/发行版/范围
  → 预检 + 模拟统一安装（日志、取消、完成清空）
```

推荐组合是**模板**，不是套餐：打开详情后默认全选只是方便，取消任意项或只选一项都能加入清单；加入后不会自动安装。

## 截图

| 图 | 内容 |
| --- | --- |
| [preview-overview.png](./preview-overview.png) | 深色概览 |
| [preview-overview-light.png](./preview-overview-light.png) | 浅色概览 |
| [preview-onboarding.png](./preview-onboarding.png) | 首启检测 mise |
| [preview-onboarding-missing.png](./preview-onboarding-missing.png) | 未检测到 mise / WinGet 安装 |
| [preview-onboarding-tools.png](./preview-onboarding-tools.png) | 首启挑工具 |
| [preview-onboarding-plan.png](./preview-onboarding-plan.png) | 安装清单/预检 |
| [preview-onboarding-done.png](./preview-onboarding-done.png) | 安装完成 |
| [preview-environments.png](./preview-environments.png) | 推荐组合列表 |
| [preview-preset.png](./preview-preset.png) | 组合详情（可编辑） |
| [preview-tools.png](./preview-tools.png) | 工具列表 |
| [preview-basket.png](./preview-basket.png) | 安装清单抽屉 |
| [preview-operation.png](./preview-operation.png) | 统一安装日志 |
| [preview-tray.png](./preview-tray.png) | 托盘面板 |
| [preview-settings.png](./preview-settings.png) | 设置 |
| [preview-project.png](./preview-project.png) | 只读项目页 |
| [preview-tool-node.png](./preview-tool-node.png) | 工具详情（Node） |
| [preview-installed.png](./preview-installed.png) | 已安装工具（M11 主升级块、次要版本线提示与忽略入口） |
| [preview-upgrade.png](./preview-upgrade.png) | 升级弹层（M11 当前范围主列表与折叠的新版本线分组） |

截图由 Playwright/CDP 在 1440×1000 下生成（M11 的 `preview-installed.png` / `preview-upgrade.png` 含示例数据角标）；如果界面变化，必须重生成并更新本表。

## 正式实现（M1–M11）

`apps/desktop` 是真实 Tauri 应用，不复用原型代码，只继承布局与设计令牌。数据来自本机 `mise` CLI；网络访问默认由用户显式触发（一键安装 mise、可安装版本、手动检查更新、连通性探测），M11 起工具更新检查可在启动后就绪时后台发起一次（受设置页开关控制，默认开启，ADR-0052）。不使用示例数据：

| 页面 | 内容 | 真实数据来源 |
| --- | --- | --- |
| 概览 | 版本、安装方式、shell 集成、工具计数、doctor 告警摘要 | `mise --version`、`mise doctor --json`、`mise ls --json` |
| 工具 | 版本、配置请求、安装路径、来源、激活状态，可按关键字过滤；点击工具名打开详情，每行可「加入清单」 | `mise ls --json` |
| 工具详情抽屉 | 已安装版本（带发行版标签）；「加载可安装版本」按需请求；多发行版时出现发行版下拉并说明「该工具有 N 个发行版」，选定后才列出该发行版的版本（最多 40 条并标注总数）；失败给出原因与「重试」；M11 起具体版本行默认「锁定此版本」，有版本线规则时另给「跟随 X 线」（提示当前目标）；LTS 视图主操作「跟随 X 线」、次操作「锁定此版本」 | `mise ls-remote --json <tool>`（访问网络） |
| 诊断 | 五段：需要处理 / 环境（三行事实 + 折叠证据）/ 更新（mise 本体与本应用两行）/ 工具版本 / 操作历史；问题行直接打开证据；PATH 顺序只作提示 | `mise doctor --json`、安装方式与 shell 探测（只读）、本机 SQLite |
| 工具更新（M11） | 启动后台检查一次；已安装页工具栏与诊断页「工具版本」可手动检查；主提醒只列当前范围升级项，跨版本线折叠为次要分组；单工具入口只显示该工具指引；可忽略当前目标并在目标更新时再提醒；展示当前 / 目标版本 / 配置请求；升级弹层列出目标版本、精确 pin 策略，生成计划后确认执行 | `mise ls --global --json`、`mise outdated --global [--bump] --json`、`mise latest <tool>@<line>`（访问网络）；`mise upgrade --global` / `mise use --global --pin`（确认后执行） |
| 已安装（M11） | 卡片主块显示「可升级到 <目标版本>」与「升级 / 忽略」；新版本线用无底色次级行显示「有新版本线 <线>（<目标版本>）」与「查看 / 忽略」；工具栏「检查更新」 | `updateReport` 共享状态 + `mise ls --json` |
| 安装清单抽屉 | 顶栏打开；逐项规格、来源、范围切换与移除；每项带预检徽标（复用 / 新装 / 升级 / 需确认）、原因与命令预览，顶部有汇总条；每项可「安装这一项」，先出计划再确认执行；底部「统一安装」进入批量：计划 → 串行执行（进度条 + 滚动日志 + 取消）→ 汇总；显示草稿路径；损坏时报错并停用写入 | 本机草稿 `config/basket.json` + `mise ls --json` 快照（预检，离线）+ `mise install` / `mise use --global`（确认后执行，事件推送进度） |
| 推荐组合 | 按 全部/Web/Java/Python/Rust 过滤；详情默认全选可逐项取消，全取消时按钮禁用并说明；已在清单的项默认不选 | 内置 `crates/mise-core/src/presets.json`（不联网） |
| 项目（只读） | 输入或选择目录向上找项目根，显示请求/激活四态差异与来源文件，可复制 `mise use …` | `mise.toml` / `.tool-versions` + `mise ls --json` 快照 |
| 诊断（扩展） | 安装方式证据链、shell 四态与依据、修复命令文本、操作历史（默认 5 条 / 展开到最近 20 条 / 清空 / 导出 Markdown） | `mise doctor --json` + 本机 SQLite |
| 首启浮层 | 已装：一行状态 + 「挑选工具」；未装：三选一（一键安装 / 复制命令 / 稍后）；挑工具来自 registry，列出前 24 条与总数 | `mise registry --json`、`mise-install://progress` 事件 |
| 设置（位置 / 网络 / 更新） | 位置（应用数据目录；mise 本体与工具安装位置，可「浏览…」选目录）、工具更新（启动检查开关，默认开启；已忽略的升级提示与「恢复提醒」，保存在 `config/updates.json`）、代理（跟随环境 / 不使用 / 自定义）、下载源（直连 / 国内镜像）、按工具覆盖（node / go / python / rust / github；java 仅代理）、连通性探测（当前配置 + 国内镜像两段） | 本机 `config/mise.json`、`config/updates.json`、`config/network.json`、`state/` 下的历史 + 探测请求（用户点击后） |

清单相关约束：

- 「加入清单」只保存选择；单项安装走「计划 → 确认 → 执行」，「统一安装」同样先出计划再执行，取消计划不产生写入。
- 范围说明必须随切换立即更新：全局会写配置，仅安装不写配置。
- 草稿损坏时不得覆盖或重置；抽屉需给出文件位置与「重新读取」。

预检相关约束（ADR-0017）：

- 徽标只有四种：复用 / 新装 / 升级 / 需确认；「需确认」不得被压成其他三态之一。
- 结论必须带一句原因（例如「同版本已有其他发行版」），不能只给颜色。
- 命令预览用 mono 文本展示，不可点击、不执行；范围变了命令要跟着变。
- 安装必须「计划 → 确认 → 执行」三段：计划面板写清命令与目标配置文件，取消计划不得产生任何写入。
- 预检只吃已有 `mise ls` 快照，不调用 mise 命令；依据与「重新检测」的说明必须在抽屉里可见。

工具更新相关约束（ADR-0052~0056）：

- 启动检查只在 `updates.json` 的 `checkOnStartup` 为真时运行，失败静默降级（概览与已安装页不显示错误条，只保留「尚未检查/无结果」；手动失败才显示错误与重试，诊断页保留错误与上次结果）；只检查全局配置里的已安装工具，项目配置/环境变量/未安装项不参与。
- 主次层级与单工具作用域（ADR-0056）：概览「需要处理」只数当前范围的 `items`；`lineCandidates` 用次要提示行/折叠分组展示。单工具入口通过 `scopeUpdateReport` 只显示该工具对应目标，不混入其他工具或另一类候选。
- 忽略按目标生效：记录保存于 `config/updates.json` 的 `ignoredUpdates`；同一目标不再提示，目标版本变化后自动恢复；设置页可列出并「恢复提醒」；界面不得把「全部已忽略」写成「所有工具都是最新版本」。
- 所有升级写入只走「升级弹层 → 生成只读计划 → 确认 → 执行」；规划阶段可取消并给出明确的取消按钮；默认一键升级不跨版本线（Maven 3.9 → 3.10、Node 24 → 26 默认不选）。
- 目标版本必须可见：概览待办摘要、已安装卡片、诊断工具版本表、升级弹层确认计划都要写具体目标版本。
- 精确锁定项默认保持锁定（`mise use --global --pin`）；只有显式选择「升级后跟随 X 线」才改写配置请求、执行 `mise upgrade --global <tool>@<line>`；`mise upgrade --bump` 不用于执行升级。
- 写配置项执行前备份目标文件；失败/取消时恢复。升级结果面板必须逐项展示 `configReports`（已改写/已恢复/恢复失败/未备份），错误态写清「涉及配置的项可能已写入，请检查 <path>」，不得承诺原配置未改写。
- 启动检查与手动检查共享状态，同一时间只发起一次；界面要说明网络目标与关闭开关。

网络相关约束（ADR-0041）：

- 代理与镜像只通过**子进程环境变量**注入，不写 `~/.config/mise/config.toml`；界面必须写明「只影响本应用的安装，终端里的 mise 不受影响」。
- 镜像只改下载地址，不关闭校验；mise 本体仍校验 SHA-256。
- 不同工具的能力不同：node / go / rust 有原生镜像变量，python 只能改写 GitHub 前缀，java 没有镜像变量。**不得**给 java 显示「国内镜像」选项，也不得用一个总开关暗示它被覆盖。
- 计划、批量计划与运行进度都必须显示本次下载源；「复用」项不显示（不会下载）。
- 第三方 GitHub 加速默认关闭，由用户显式填写，并标注「内容不经验证」。

发行版相关约束（ADR-0016）：

- 发行版不出现在 mise 的 JSON 里，由版本前缀解析；界面一律显示解析结果，不让用户看到「python 3.12.0」却不知道装的是哪个实现。
- 只有一个发行版时**不得**出现下拉框；多于一个时**必须**要求用户显式选择，不允许默认替他挑一个实现。
- 发行版摘要只列前 6 个并给出总数（java 实测有 53 个），避免变成一堵墙。

**截图不随仓库分发**：真实数据会带出本机安装路径与用户名，属于公开仓库的硬约束。本地验证时由脚本写入 `docs/design/app-*.png`（已加入 `.gitignore`），只在个人环境查看；M5-04 用干净环境重生成后再考虑公开。

约束：

- 概览与工具页只展示状态：安装入口只在清单里（先计划后执行），页面本身不放「升级这一行」的按钮。
- 解释性文字走 `.hint`（`Hint.tsx`）：悬停与键盘聚焦都出气泡，`aria-describedby` 关联；页面正文只留「做什么」（ADR-0035）。诊断页同样只把结论与后果放正文，证据、路径与免责进折叠区（M7-22）。
- 长告警折叠，概览只显示标题行，避免 PATH 列表淹没信息。
- 来源列显示配置来源类型（如 `mise.toml`），完整路径在悬停提示中，避免重复长路径。
- 未激活的版本可能没有来源，这是 mise 的真实状态，不补零值。

重生成截图（需要先启动带调试端口的桌面壳）：

```bash
node tools/check-desktop.mjs                     # 完整流程，结束时清空草稿
node tools/check-desktop.mjs --keep-basket       # 保留一项草稿，用于重启验证
node tools/check-desktop.mjs --expect-item bun@1.4.5   # 重启后断言草稿已恢复
```

脚本会断言：首启引导（停在「检测」步骤、关闭后 `onboardingDone = true`、侧栏「重新查看引导」存在）、概览/工具/诊断三页的真实文案、工具表 7 列、安装路径与来源非空、单元格无横向溢出、工具详情（按需加载、发行版下拉与摘要、选定后才出列表、加入后计数变化、失败回传原因）、更新检查可完成、清单流程（加入 / 切范围 / 刷新后仍在 / 移除）、预检分类（已装版本=复用、远端未装版本≠复用、命令随范围变化）、安装计划面板（只生成计划、取消不写入）、批量计划面板（项数 / 命令 / 取消后清单不变）、控制台 0 错误。

首启只会出现一次：要重新验证首次运行，先删除应用数据目录下的 `state/ui-state.json` 再启动；不删也能用侧栏「重新查看引导」核对浮层本身。

## 设计系统（正式实现的视觉基线）

```bash
node tools/check-design.mjs   # 校验令牌、字号下限、颜色字面量、样式指南同步
node docs/design/build.mjs    # 重建 prototype.html 与 styleguide.html
```

| 文件 | 职责 |
| --- | --- |
| `apps/desktop/src/ui/tokens.css` | 颜色 / 字阶 / 间距 / 圆角 / 阴影，明暗两套；**唯一事实源** |
| `apps/desktop/src/ui/base.css` | 重置、排版基线、焦点环、滚动条 |
| `apps/desktop/src/ui/components.css` | 按钮、徽章、卡片、表格、输入、分段控件、抽屉、提示 |
| `apps/desktop/src/styles.css` | 应用外壳（侧栏 / 顶栏 / 内容区 / 页面标题），仅导入上述三层 |
| `docs/design/src/styleguide.html` | 样式指南模板；构建时内联上面的 CSS |
| `docs/design/DESIGN-SYSTEM.md` | 规则与取舍，新增界面先读它 |

改样式时按此顺序：组件已存在 → 复用；语义缺失 → 先加令牌（明暗同时）→ 再加组件类 → 在样式指南补展示 → 跑校验。

## 修改原型

原型源码在 `src/`，`build.mjs` 内联 CSS/JS/overlay：

文件职责：

```text
src/index.html          主界面骨架
src/overlays.html       首启、清单、预设、工具、操作面板
src/css/tokens.css      原型专用配色（M0 冻结，不跟随设计系统）
src/css/layout.css      主布局、表格、卡片、抽屉
src/css/overlays.css    覆盖层/首启/操作面板
src/js/data.js          示例工具、版本、推荐组合、项目
src/js/basket.js        清单模型、预检状态、范围、安装模拟
src/js/app.js           页面渲染、路由、主题、操作面板
src/js/overlays.js      首启步骤、预设详情、工具抽屉
src/styleguide.html     样式指南模板（内联产品 CSS）
build.mjs               构建 prototype.html 与 styleguide.html
```

修改后：

1. `node docs/design/build.mjs`
2. 打开原型走通受影响流程
3. 检查控制台错误
4. 更新本 README/截图
5. 提交 `prototype.html` 与源码

## 设计约束

完整规则见 [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)；以下是产品层面不变的部分：

- 窗口按 1280×800 设计；内容区独立滚动，侧栏/顶栏固定。
- 深色为默认（跟随系统可切浅色）+ 单一淡紫强调；状态色只用于状态，不装饰。
- 工具图标用低饱和字母块，不引入第三方品牌资源。
- 危险/耗时操作进入可取消操作面板，显示计划与日志。
- 首启先检测 mise；不强制预设；不要求装完整组。
- 清单是唯一安装入口；预设只加入清单。
- 项目页 v0.1 只读。
- 设置区分 mise 自更新与包管理器托管（本机 WinGet：自更新不可用）。
- 文案避免“套餐/完成度/必须安装”，改用“推荐/可选/已装”。

## 已知限制（原型）

只适用于上面那个单文件原型，不是正式应用的限制；正式应用的边界见 [STATUS](../STATUS.md) 的「不能做什么」。

- 数据为示例；版本、路径、检测结果非真实。
- 安装/取消/复制为 UI 模拟，不执行命令。
- 未完成键盘焦点陷阱、完整 aria、屏幕阅读器验证。
- 未做窄窗口/移动布局；目标是桌面 1280+。
- 托盘图标与品牌资产为示意。
- 原型里安装完成会清空清单；正式实现保留清单并把徽标改为「复用」。
