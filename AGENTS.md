# AGENTS.md

本文件是后续会话、代理和贡献者的交接协议。**先读状态，再动手；改完代码，必须更新状态。**

## 开始任何任务前

按顺序阅读：

1. [docs/STATUS.md](docs/STATUS.md) — 当前里程碑、最后验证、下一步
2. [docs/ROADMAP.md](docs/ROADMAP.md) — 任务编号与验收标准
3. [docs/DECISIONS.md](docs/DECISIONS.md) — 已接受的决策，不要静默推翻
4. [docs/PRODUCT.md](docs/PRODUCT.md) — 产品行为与术语
5. 涉及技术边界时读 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
6. 涉及 UI 时读 [docs/design/README.md](docs/design/README.md)，再读 [docs/design/DESIGN-SYSTEM.md](docs/design/DESIGN-SYSTEM.md)（设计规则，强制）

如果文档与代码冲突：**以代码和最新决策为准，但要在同一次改动中修正文档**，不要留下两套事实。

## 任务与状态

- 只做 `STATUS.md` 的 “Next actions” 或用户明确要求的任务。
- 使用 `ROADMAP.md` 中的任务 ID（如 `M1-03`）。新任务先加进路线图，再开工。
- 开始任务时将状态改为 `In progress`，完成后改为 `Done`，并附验证命令。
- 没有验证证据不得写 `Done`。验证结果写入 `STATUS.md` 的 “Verification” 区域。

## 每次改动后的文档义务

| 改动类型 | 必须更新 |
| --- | --- |
| 任何代码/交互改动 | `docs/STATUS.md`（状态、验证、下一步） |
| 用户可见行为或文案 | `CHANGELOG.md`、`docs/PRODUCT.md`（若语义变化） |
| 架构、技术栈、数据流 | `docs/ARCHITECTURE.md`，新增 `docs/DECISIONS.md` 条目 |
| UI/流程/页面 | `docs/design/README.md`；必要时重生成截图 |
| 视觉样式（颜色/字号/间距/组件） | `docs/design/DESIGN-SYSTEM.md`、`docs/design/styleguide.html`、`CHANGELOG.md` |
| 发布、签名、更新渠道 | `docs/RELEASING.md` |
| 新增依赖、构建命令、开发环境 | `CONTRIBUTING.md`、`README.md` |
| 路线/优先级变化 | `docs/ROADMAP.md`、`docs/STATUS.md` |

更新原则：**STATUS 放当前事实，ROADMAP 放计划，DECISIONS 放理由，CHANGELOG 放用户可见变化。** 不要把这些内容互相复制成三份。

## 状态文档格式

`docs/STATUS.md` 顶部必须包含：

```text
Last updated: YYYY-MM-DD
Current milestone: M0 — ...
Overall: ...
```

并至少包含以下小节：

- `## Current state` — 现在能做什么，不能做什么
- `## Next actions` — 按顺序，最多 5 条，每条对应路线图 ID
- `## Verification` — 最后运行的命令与结果
- `## Known gaps` — 已知缺口/风险
- `## Open decisions` — 需要人决定的问题，带推荐选项
- `## Session log` — 最新在前，一条日期 + 一句事实

## 交接格式

结束一次工作前，在 `STATUS.md` 留下可复制的最小交接：

```text
Handoff:
- Last verified: <command + result>
- Next: <ID + one-line action>
- Blocked by: <none / decision / external access>
- Files to read: <paths>
```

## 硬约束

- 不把未实现的能力写成已完成；原型必须标注“示例数据/不调用真实 mise”。
- 不静默修改用户配置、不默认提权、不执行远程脚本。
- 不使用字符串拼接 shell 命令；Rust 侧使用参数数组。
- 不在仓库提交 token、证书、签名私钥、真实用户路径。
- 不引入遥测；如需网络请求，必须在文档中说明目标与开关。
- UI 改动必须实际打开界面验证；不能只改 CSS 就宣称完成。
- 视觉一律遵守 [docs/design/DESIGN-SYSTEM.md](docs/design/DESIGN-SYSTEM.md)：颜色只在 `apps/desktop/src/ui/tokens.css` 定义，其他样式只用 `var(--token)`；字号不得小于 12px；不得新增单页样式绕过组件层。
- 新界面先复用 `ui/components.css` 的组件类与 `docs/design/styleguide.html` 的标记；缺语义时先补令牌与组件，再写页面。
- `node tools/check-design.mjs` 必须通过（已进入 CI 与 `pnpm check`）；它拦截颜色字面量、小于 12px 的字号、`!important` 与样式指南不同步。
- 提交信息遵循 Conventional Commits；PR 必须勾选文档清单。
- 外部贡献至少一名维护者 review；维护者自己的改动也必须过 CI。

## 文档维护节奏

- **每个 PR**：更新 STATUS；用户可见则更新 CHANGELOG。
- **每个里程碑**：更新 ROADMAP 状态与验收结果；补 ADR。
- **每次发布**：更新 STATUS、CHANGELOG、RELEASING 记录与版本号。
- **每月**：检查过时截图、失效链接、未决问题；清理已完成任务，不删历史 ADR。

## 目录约定

```text
docs/                  产品、架构、状态、流程
docs/design/           设计系统与原型
  DESIGN-SYSTEM.md     设计规则（强制）
  styleguide.html      组件与令牌的可视参考（由产品 CSS 生成）
  src/                 原型源码（HTML/CSS/JS）
  build.mjs            原型与样式指南构建脚本
apps/desktop/src/App.tsx  应用外壳：取数、跨页状态、页面切换
apps/desktop/src/pages/   页面（只接 props，不取数）
apps/desktop/src/features/ 业务功能组件（onboarding / tools / basket / install）
apps/desktop/src/components/ 通用展示组件
apps/desktop/src/ui/   设计令牌与组件层（视觉唯一事实源）
docs/notes/            工作笔记与并行协议（PARALLEL-WORK.md）
tools/                 仓库级校验脚本
.github/               Issue/PR 模板与 CI
```

## 多会话并行

需要同时开多个会话/工作树时，先读 [docs/notes/PARALLEL-WORK.md](docs/notes/PARALLEL-WORK.md)：文件归属、共享注册点、端口与 identifier 隔离、写入类验证排队、文档单写者。不要在没有分工的情况下让两个会话改同一工作区（已发生过文档改动丢失）。
