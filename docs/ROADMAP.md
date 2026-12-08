# 路线图

Last updated: 2026-12-08
Status: M0 收尾，M1 只读切片已跑通（待 CI 与前端测试）

## 原则

- 先垂直切片，再横向扩展：**检测 → 只读 → 单个工具写入 → 清单批量 → 预设 → 更新/跨平台**。
- 预设排在安装清单之后。先证明“一个工具能装、能看日志”，再做组合模板。
- 每个任务有稳定 ID；`docs/STATUS.md` 只引用 ID，不重复描述。
- 不写没有验收标准的任务；不把“UI 画出来”当成“功能完成”。

状态：`Not started` / `In progress` / `Done` / `Blocked`。

## M0 — 产品与交互基线

目标：确定产品行为、信息架构与可点击原型，避免在错误方向上写代码。

| ID | 任务 | 状态 | 验收 |
| --- | --- | --- | --- |
| M0-01 | 产品原则与术语 | Done | `PRODUCT.md` 明确工具优先、预设非套餐、统一清单 |
| M0-02 | 信息架构与流程 | Done | 首启/工具/推荐组合/清单/托盘流程可走通 |
| M0-03 | 可交互原型 | Done | 单文件 HTML，无外部依赖，核心流程可点击 |
| M0-04 | 开源流程文档 | Done | README、AGENTS、STATUS、ROADMAP、ARCHITECTURE、DECISIONS、CONTRIBUTING、SECURITY、RELEASING 存在且互相链接 |
| M0-05 | 截图与评审 | In progress | 关键页面截图更新；控制台无错误；用户确认流程 |
| M0-06 | M0 签收 | Not started | 用户确认；未决问题记录；M1 任务可开工 |

**M0 退出条件**：产品负责人确认“工具优先、预设可编辑、统一清单”的方向；不再大改页面结构。

## M1 — Windows 只读垂直切片

目标：真实 Tauri 应用能检测本机 mise、读取工具清单与诊断；**不做任何写入**。

| ID | 任务 | 状态 | 验收 |
| --- | --- | --- | --- |
| M1-01 | Tauri 2 + React/TS 脚手架 | In progress（本地已启动；CI 待实跑） | `pnpm tauri dev` 启动；CI 构建通过 |
| M1-02 | mise 定位与能力探测 | Done | 找到/找不到 mise 都有确定状态；`MISE_UI_MISE_BIN` 仅调试 |
| M1-03 | JSON 契约与夹具 | Done | `doctor/ls/ls-remote/registry` 类型与夹具；未知字段不崩溃 |
| M1-04 | 只读概览/工具页 | Done | 显示版本、安装路径、来源、激活状态；无写操作 |
| M1-05 | 诊断/更新检查 | Done | 安装方式、`self_update_available`、shell 状态可见；不执行更新 |
| M1-06 | 测试与 CI | In progress（Rust/前端逻辑测试已补；Windows 作业未实跑） | Rust 单测 + 前端测试 + Windows 构建；文档检查 |

**M1 退出条件**：在真实 Windows 机器上打开应用，能正确说清“mise 在哪、什么版本、怎么装的、装了哪些工具”。

## M2 — 安装清单与单工具安装

目标：一个工具可以不经过预设完成安装；清单统一预检/执行/取消。

| ID | 任务 | 状态 | 验收 |
| --- | --- | --- | --- |
| M2-01 | 清单数据模型与持久化 | In progress（模型与草稿文件完成；待命令层与 UI） | 工具+版本+发行版+范围；重启可恢复草稿 |
| M2-02 | 工具详情/版本/发行版 | Not started | `ls-remote` 加载；JDK/Python 发行版可选；失败有重试 |
| M2-03 | 预检分类 | Not started | reuse/new/upgrade 正确；发行版未知不误判 reuse |
| M2-04 | 安装与全局写入 | Not started | `mise install` / `mise use --global` 成功；写入前展示范围 |
| M2-05 | 流式日志与取消 | Not started | 日志可滚动；取消终止进程树；失败项可重试 |
| M2-06 | 首启接入真实流程 | Not started | 未装 mise → 引导；已装 → 挑工具；不强制预设 |

**M2 退出条件**：全新 Windows 环境（已装 mise）能只装 Node 并验证 `node -v`；不经过推荐组合。

## M3 — 推荐组合（可编辑模板）

目标：按分类浏览推荐组合，逐项挑选、改版本/发行版，加入统一清单；**不直接安装**。

| ID | 任务 | 状态 | 验收 |
| --- | --- | --- | --- |
| M3-01 | 组合数据模型与校验 | Not started | 组合是数据，不是硬编码页面；工具/版本存在性校验 |
| M3-02 | 分类与组合列表 | Not started | 全部/Web/Java/Python/Rust 过滤；空态正确 |
| M3-03 | 组合详情选择 | Not started | 默认全选但可取消任意项；只选一项可加入 |
| M3-04 | 合并到统一清单 | Not started | 去重、版本/发行版更新、来源可追溯 |
| M3-05 | 首启快速带入（可选） | Not started | 从组合带入清单；仍可跳过/改项；不自动安装 |

**M3 退出条件**：从 Java 组合只选 Maven + Gradle、改版本，加入清单并安装成功；不要求安装 JDK。

## M4 — mise 生命周期与诊断

目标：安装/更新 mise 的方式与实际安装方式一致；shell 集成可解释。

| ID | 任务 | 状态 | 验收 |
| --- | --- | --- | --- |
| M4-01 | 安装方式检测 | Not started | WinGet/Scoop/Homebrew/独立安装/未知；有证据链 |
| M4-02 | mise 安装引导 | Not started | Windows WinGet 一键安装；命令/权限/UAC 说明；可取消 |
| M4-03 | 按方式更新 | Not started | 自更新可用才显示；否则包管理器命令；更新后复检 |
| M4-04 | shell 集成诊断 | Not started | activate/shims/未激活可解释；不静默改 profile |
| M4-05 | 操作历史与诊断导出 | Not started | 本机记录；导出前提示；可清理 |

**M4 退出条件**：在 WinGet 安装的 mise 上不出现无效 `self-update`；能通过 WinGet 完成一次更新并复检。

## M5 — 项目只读、跨平台与发布

| ID | 任务 | 状态 | 验收 |
| --- | --- | --- | --- |
| M5-01 | 项目扫描（只读） | Not started | 识别 `mise.toml`/`.tool-versions`；显示差异；不写 |
| M5-02 | macOS/Linux 构建 | Not started | CI 构建；基础检测/工具清单可用 |
| M5-03 | 签名与自动更新 | Not started | Windows 签名、Tauri 更新验签、回滚流程 |
| M5-04 | Beta 包与文档 | Not started | 安装包、已知问题、贡献指南、发布说明 |
| M5-05 | v0.1.0 发布 | Not started | 发布清单全绿；真机 smoke test |

## 当前顺序

1. M1-06 CI 实跑 + 前端测试
2. M0-06 签收（可与 M1 并行）
3. M2-01 清单数据模型
4. M2-02 版本/发行版选择
5. M2-03/M2-04 预检与单个工具安装

**不要提前做**：预设详情动效、跨平台打包、自动更新、项目写入。它们依赖 M1/M2 的契约。

## 完成定义（DoD）

每个任务完成必须同时满足：

- 代码/原型可运行，验收标准逐条验证；
- 有测试或可重复的手工验证记录；结果写入 `STATUS.md`；
- 用户可见变化更新 `CHANGELOG.md`；
- 语义/架构变化更新 `PRODUCT.md`/`ARCHITECTURE.md`/`DECISIONS.md`；
- UI 变化更新 `docs/design/README.md` 与截图（如适用）；
- 无密钥、无真实用户路径、无静默写配置；
- PR 模板清单勾选完成。

## 估算与节奏

不在 M1 完成前承诺日期。用“每个垂直切片一个可演示结果”的节奏推进：

- 切片 1：检测 + 只读工具列表；
- 切片 2：单个工具安装 + 日志；
- 切片 3：清单批量 + 取消；
- 切片 4：预设带入清单；
- 切片 5：mise 安装/更新；
- 切片 6：项目只读；
- 切片 7：跨平台与发布。
