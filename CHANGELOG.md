# Changelog

All notable user-visible changes are documented here. Format based on [Keep a Changelog](https://keepachangelog.com/); versioning will follow [Semantic Versioning](https://semver.org/) after the first release.

## [Unreleased]

### Added

- 安装清单草稿（M2-01）：工具页每行可「加入清单」，顶栏「安装清单」抽屉可逐项查看、切换范围（安装并设为全局默认 / 仅安装）与移除；草稿跨重启保留，并在抽屉内显示保存路径。
- 清单草稿读写命令 `load_basket` / `save_basket`：原子写入，读取时归一；草稿损坏时明确报错、保留原文件并停用写入入口，不会静默重置。
- `tools/check-desktop.mjs` 覆盖清单流程（加入、切范围、刷新后仍在、移除），并支持 `--keep-basket` / `--expect-item` 验证重启恢复。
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

- 工具页新增「清单」列（7 列）；清单抽屉与草稿是当前唯一会写入本机的内容，只写应用数据目录下的 `basket.json`，不执行任何 mise 命令、不写 mise 配置。
- 安装清单从原型中的独立页签改为全局抽屉，任何页面都能查看与安装。
- 首启不再默认全选任何预设；预设只在用户主动查看时作为快速带入。
- mise 自更新按安装方式分派；WinGet 安装不展示无效的 `mise self-update`。

### Security

- 明确不静默写配置、不默认提权、不使用 shell 拼接、无遥测。

## [0.0.0] - 2026-12-07

- 仓库初始化，仅设计原型与文档，无可安装版本。
