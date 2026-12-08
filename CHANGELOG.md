# Changelog

All notable user-visible changes are documented here. Format based on [Keep a Changelog](https://keepachangelog.com/); versioning will follow [Semantic Versioning](https://semver.org/) after the first release.

## [Unreleased]

### Added

- 预检分类（M2-03）：安装清单逐项显示「复用 / 新装 / 升级 / 需确认」徽标、判定原因与将执行的命令（`mise use --global …` / `mise install …`），抽屉顶部给出汇总：各项数量、需要下载几项、会写全局配置几项。预检只读、离线，不执行任何 mise 命令，依据是启动或上次「重新检测」时的 `mise ls` 快照；范围从「安装并设为全局默认」切到「仅安装」时命令与汇总立即更新。
- 预检第四态「需确认」：发行版对不上、清单项缺发行版信息、目标版本低于已装版本、未指定版本时给出原因并要求确认，不会被说成复用或升级（ADR-0017）。
- 预检核心 `crates/mise-core/src/preflight.rs` 与新命令 `preflight_basket(basket, tools)`：纯函数分类，`cargo test` 41 单测 + 10 夹具全绿（新增 13 项预检用例，含真实 `ls` 快照）。
- 工具详情（M2-02）：点击工具名打开详情，可查看已安装版本，并按需加载该工具的可安装版本；加载前不会自动访问远端。
- 发行版可见：同一工具有多个实现时（如 java 的 temurin / zulu / corretto，python 的 cpython / pypy），详情里出现发行版下拉框并说明「该工具有 N 个发行版」；只有一个发行版时不出现下拉框、不打扰。发行版由版本字符串前缀解析，清单按「工具 + 版本 + 发行版」判重，不同实现不会被静默覆盖（ADR-0016）。
- 工具表长文本修复：长版本号、长路径与 `github:` 前缀的长工具名不再压到相邻列。
- 设计系统：`Magpie 骨架 + shadcn/ui 视觉`，规则见 `docs/design/DESIGN-SYSTEM.md`（ADR-0015）。
- 样式指南 `docs/design/styleguide.html`：展示全部令牌与组件，标记与应用同源（构建时内联产品 CSS）。
- 浅色主题：界面跟随系统深浅色，启动时按系统设置选择，不再固定深色。
- `tools/check-design.mjs` 与 CI 检查：拦截颜色字面量、小于 12px 的字号、`!important`、明暗令牌不配对与样式指南不同步。
- 安装清单草稿（M2-01）：工具页每行可「加入清单」，顶栏「安装清单」抽屉可逐项查看、切换范围（安装并设为全局默认 / 仅安装）与移除；草稿跨重启保留，并在抽屉内显示保存路径。
- 清单草稿读写命令 `load_basket` / `save_basket`：原子写入，读取时归一；草稿损坏时明确报错、保留原文件并停用写入入口，不会静默重置。
- `tools/check-desktop.mjs` 覆盖清单流程（加入、切范围、刷新后仍在、移除），并支持 `--keep-basket` / `--expect-item` 验证重启恢复。
- `tools/check-desktop.mjs` 新增预检断言：工具页加入已装版本必须判为「复用」、远端未安装版本不得判为「复用」、范围切换后命令由 `mise use --global` 变为 `mise install`、重启恢复的草稿按「仅安装」重新预检。
- 桌面壳（Tauri 2）只读三页：概览、工具、诊断；数据全部来自本机真实 `mise`，不使用示例数据。
- 工具页展示版本、配置请求、安装路径、来源与激活状态，支持按工具/版本/路径过滤。
- 诊断页展示安装方式、可执行文件、数据/配置/缓存/shims 目录、shell 集成状态与 doctor 告警（默认折叠，可展开全文）。
- 诊断页提供只读「检查更新」：仅在点击时调用 `mise outdated --json`，访问 registry 网络端点，不执行升级。
- 应用图标：`>_` 标记的占位图标，已生成 Windows `.ico` 与常用尺寸 PNG。
- `tools/check-desktop.mjs`：通过 CDP 校验桌面壳三页文案、工具表列与安装路径、更新检查，并输出截图。
- 契约夹具（`crates/mise-core/tests/fixtures/`）与真实环境测试（`tests/live.rs`，默认忽略）。
- 可交互设计原型：Magpie 风格、工具清单优先、安装清单、推荐组合、托盘面板。
- 首次启动改为“检测 mise → 挑选工具（可跳过/可单装）→ 统一安装清单”，不强制预设。
- 未检测到 mise 时提供 WinGet 安装引导，先展示命令与影响范围。
- 推荐组合支持逐项勾选、改版本/发行版，并加入统一清单；不要求全部安装。
- 清单支持版本/发行版调整、复用/新装/升级预检、全局/仅安装范围、统一安装日志与完成清空。
- 开源流程文档：README、AGENTS、STATUS、ROADMAP、PRODUCT、ARCHITECTURE、DECISIONS、CONTRIBUTING、SECURITY、RELEASING、OPEN_SOURCE。
- GitHub issue/PR 模板、CI 文档与原型校验。

### Fixed

- 修复 `mise ls --json` 的 snake_case 字段被按 camelCase 解析导致「配置请求 / 安装路径 / 来源」始终为空的问题；解析层与输出模型已分离。

### Changed

- 界面整体重做：正文字号从 9–11px 提升到 13/14px，建立 12/13/14/15/22 字阶与表面层级，统一 10px 圆角、1px 边框与低幅度阴影；卡片、表格、按钮、徽章、输入框、分段控件、抽屉全部换为一套组件。
- 表格行高与列宽重新分配：路径按分隔符换行而不是省略，长路径可完整判断；行内「已在清单」改为状态型轻量入口。
- 卡片内的说明列表改为分隔行，去掉「输入框式」方框，降低方框噪音。
- 跟随系统浅色时，错误/警告/成功状态使用浅色底板，不再出现深色块。
- 工具页新增「清单」列（7 列）；清单抽屉与草稿是当前唯一会写入本机的内容，只写应用数据目录下的 `basket.json`，不执行任何 mise 命令、不写 mise 配置。
- 安装清单从原型中的独立页签改为全局抽屉，任何页面都能查看与安装。
- 首启不再默认全选任何预设；预设只在用户主动查看时作为快速带入。
- mise 自更新按安装方式分派；WinGet 安装不展示无效的 `mise self-update`。

### Security

- 明确不静默写配置、不默认提权、不使用 shell 拼接、无遥测。

## [0.0.0] - 2026-12-07

- 仓库初始化，仅设计原型与文档，无可安装版本。
