# 项目状态

Last updated: 2026-12-07
Current milestone: M0 — 产品与交互基线（In progress）
Overall: M0 约 85%（截图、链接、核心流程已验证；等待产品评审）；正式应用 0%（未开始）

## Current state

**能做什么**

- 打开 `docs/design/prototype.html`，走通：检测 mise → 跳过/挑选工具 → 安装清单 → 预检 → 模拟统一安装 → 完成。
- 从推荐组合逐项勾选、改版本/发行版、加入统一清单；不要求全部安装。
- 查看工具页、环境页、托盘面板、设置、只读项目页、操作面板、亮/暗主题。
- 阅读完整的产品/架构/开源流程文档。

**不能做什么**

- 不能调用真实 mise，不能安装/升级任何工具。
- 没有 Tauri 应用、没有安装包、没有自动更新。
- 原型里的路径、版本、日志、检测结果均为示例数据。
- 项目页只读且为原型，不解析真实项目。

## Next actions

1. **M0-05** 产品负责人评审最终截图与原型；只改流程/文案，不再扩展页面。
2. **M0-06** 签收 M0，确认名称、安装包格式、签名预算等未决问题。
3. **M1-01** 初始化 Tauri 2 + React/TS + Rust workspace；CI 构建通过。
4. **M1-02** 实现 mise 定位与能力探测（找不到/找到两种状态）。
5. **M1-03** 捕获 `doctor/ls/ls-remote/registry/outdated` 夹具，建立类型与容错解析。

## Verification

最后一次验证（2026-12-07，原型）：

```text
node docs/design/build.mjs
→ prototype.html: 137.7 KB（单文件，无外部依赖）

node tools/check-prototype.mjs
→ prototype check ok (137.7 KB, 1 inline script block)

node tools/check-docs.mjs
→ docs check ok (14 markdown files, links verified)

CDP 浏览器流程（file:// 原型，1440×1000 + 1280×800）
→ 首启步骤 1/2/3 前进/后退正常
→ 未检测到 mise：WinGet 命令与安装按钮可见
→ 单工具 + 仅安装：1 项 → 清单 → 完成；范围显示“仅安装”
→ 预设只选 Gradle：1/4 → 加入清单；没有“必须全部安装”门槛
→ 步骤 2 点“暂时跳过”：回到概览，清单为空
→ 快速带入 Web 组合：4 项；分类过滤 JVM：1 项
→ 加入工具抽屉 → 清单计数 1 → 安装 → 完成后计数 0、清单清空
→ 环境页 Java 过滤：1 张卡
→ 控制台错误：0
→ 1280×800：内容区可滚动，首启卡片完整；截图在 1440×1000 生成
```

最终截图（15 张，含未检测到 mise）已生成并在 [docs/design/README.md](design/README.md) 列出。M0-05 仍标记 In progress，因为产品负责人尚未确认流程。

## Known gaps

- 原型使用示例数据，尚未验证真实 mise 的 `outdated --json` 字段与 `use/upgrade` 标志。
- 原型未实现键盘焦点陷阱、完整 aria、屏幕阅读器验证。
- 未做移动/窄窗口适配；1280×800 靠内容区滚动，未验证更小窗口。
- 托盘图标为示意，未设计正式品牌资产。
- 未确定 Windows 安装包格式与代码签名预算。
- Rust/Tauri 工具链与 CI 尚未建立。
- 自动更新、签名、回滚流程只有文档，没有实现。

## Open decisions

| 问题 | 推荐 | 需要谁决定 |
| --- | --- | --- |
| 产品/仓库名是否用 `mise-ui` | 先查重/商标；内部暂用 | 产品负责人 |
| Windows 包格式 | 先 NSIS，企业需求出现再 MSI | 维护者 |
| 代码签名证书 | 公开 beta 前购买 | 维护者/预算 |
| 清单草稿持久化 | 先本地 JSON | 架构 |
| 项目页 v0.1 是否支持复制命令 | 只读 + 复制命令，不写入 | 产品 |
| 英文文档时机 | MVP 前补 README/CONTRIBUTING 摘要 | 维护者 |

## Task snapshot

| ID | 状态 |
| --- | --- |
| M0-01 产品原则与术语 | Done |
| M0-02 信息架构与流程 | Done |
| M0-03 可交互原型 | Done |
| M0-04 开源流程文档 | Done |
| M0-05 截图与评审 | In progress |
| M0-06 M0 签收 | Not started |
| M1-01…M1-06 | Not started |
| M2-01…M2-06 | Not started |
| M3-01…M3-05 | Not started |
| M4-01…M4-05 | Not started |
| M5-01…M5-05 | Not started |

完整验收标准见 [ROADMAP.md](ROADMAP.md)。

## Session log

- **2026-12-07** — 生成最终截图（15 张，含未检测到 mise），验证单工具/仅安装、组合单项、跳过首启、统一清单；控制台 0 错误，文档/链接检查通过；待产品评审。
- **2026-12-07** — 确定工具优先/预设非套餐/统一清单；完成 Magpie 风格原型改造、开源流程文档基线。
- **2026-12-07** — 基于本机 `mise 2026.12.4` 验证 JSON 契约；发现 WinGet 安装的 `self_update_available=false`，据此确定按安装方式更新。

## Handoff

```text
Last verified: build 137.7 KB; check-docs/check-prototype ok; CDP flows 0 errors (2026-12-07)
Next: M0-05 owner review; M0-06 sign-off; then M1-01 Tauri scaffold
Blocked by: owner review / naming + installer/signing decisions
Read first: docs/STATUS.md, docs/ROADMAP.md, docs/DECISIONS.md, AGENTS.md
```
