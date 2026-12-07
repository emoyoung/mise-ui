# Changelog

All notable user-visible changes are documented here. Format based on [Keep a Changelog](https://keepachangelog.com/); versioning will follow [Semantic Versioning](https://semver.org/) after the first release.

## [Unreleased]

### Added

- 可交互设计原型：Magpie 风格、工具清单优先、安装清单、推荐组合、托盘面板。
- 首次启动改为“检测 mise → 挑选工具（可跳过/可单装）→ 统一安装清单”，不强制预设。
- 未检测到 mise 时提供 WinGet 安装引导，先展示命令与影响范围。
- 推荐组合支持逐项勾选、改版本/发行版，并加入统一清单；不要求全部安装。
- 清单支持版本/发行版调整、复用/新装/升级预检、全局/仅安装范围、统一安装日志与完成清空。
- 开源流程文档：README、AGENTS、STATUS、ROADMAP、PRODUCT、ARCHITECTURE、DECISIONS、CONTRIBUTING、SECURITY、RELEASING、OPEN_SOURCE。
- GitHub issue/PR 模板、CI 文档与原型校验。

### Changed

- 安装清单从原型中的独立页签改为全局抽屉，任何页面都能查看与安装。
- 首启不再默认全选任何预设；预设只在用户主动查看时作为快速带入。
- mise 自更新按安装方式分派；WinGet 安装不展示无效的 `mise self-update`。

### Security

- 明确不静默写配置、不默认提权、不使用 shell 拼接、无遥测。

## [0.0.0] - 2026-12-07

- 仓库初始化，仅设计原型与文档，无可安装版本。
