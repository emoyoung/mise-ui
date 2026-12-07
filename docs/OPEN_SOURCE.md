# 开源维护入门手册

Last updated: 2026-12-07

写给第一次把项目放到 GitHub 的维护者。目标不是“流程完美”，而是**每个决定有记录、每个 PR 有验证、每个新会话能接手**。

## 1. 建仓库当天

在 GitHub 创建 public 仓库后：

- [ ] 描述一句话：`Unofficial Windows-first GUI for mise — tool-first, presets optional.`
- [ ] Topics：`mise`、`developer-tools`、`windows`、`tauri`、`rust`、`react`
- [ ] 默认分支 `main`
- [ ] 确认 [LICENSE](../LICENSE) 被识别为 MIT
- [ ] README 首屏写明 **Unofficial / 非官方** 与当前状态
- [ ] 开启 Issues；是否开 Discussions 由你决定（建议开，承接问答）
- [ ] 关闭未使用的 Wiki/Projects，减少空壳
- [ ] 上传社交预览图（可用 `docs/design/preview-overview.png` 裁切）

不要一开始就加大量徽章、赞助、聊天群；先让“是什么、能不能用、怎么参与”清楚。

## 2. 分支保护

`Settings → Rules / Branches`（GitHub UI 名称可能变化）：

- 保护 `main`：
  - 禁止 force push、禁止删除；
  - 要求通过 PR 合并；
  - 要求 CI 状态检查通过；
  - 要求至少 1 个 approval（个人项目可允许管理员 bypass，但外部 PR 必须 review）。
- 要求 linear history / squash merge（按团队习惯二选一）。
- 开启 “Require conversation resolution”。

个人项目不能自己 approve 自己的 PR；可让 CI + 自查清单承担质量门槛，外部贡献仍应由你 review。

## 3. Actions 与安全设置

- `Settings → Actions → General`：
  - Fork PR 默认需要 approval；
  - Workflow 默认权限设为 **Read repository contents**；
  - 不允许 fork 自动读取 secrets。
- `Settings → Security`：
  - 开启 **Private vulnerability reporting**（SECURITY.md 依赖它）；
  - 开启 Dependabot alerts / security updates（有依赖后）；
  - 公开仓库开启 secret scanning 与 push protection（如可用）。
- 发布 secrets 放在 **Environment `release`**，加 required reviewers；不要放在普通 repo secrets。

## 4. 标签体系

先少后多，建议：

| 标签 | 用途 |
| --- | --- |
| `type:bug` | 可复现缺陷 |
| `type:feature` | 新能力 |
| `type:docs` | 文档 |
| `area:core` | Rust/契约/进程 |
| `area:ui` | 界面/交互 |
| `area:release` | 构建/签名/更新 |
| `good first issue` | 新人可做，范围明确 |
| `help wanted` | 欢迎外部认领 |
| `status:blocked` | 等决策/外部条件 |
| `needs:design` | 需要先定交互 |
| `needs:repro` | 缺复现信息 |

不要用 `wontfix` 关闭合理需求而不解释；记录到 PRODUCT/ROADMAP 的“不做”或后续版本。

## 5. Issue 流程

```text
新 issue
  → 48h 内初步分类（个人项目可放宽，但别无限期）
  → 能否复现？需要哪些信息？
  → 对照 PRODUCT/ROADMAP：接受 / 需要设计 / 暂不做
  → 打标签 + milestone（若近期做）
  → 实现 → PR → 验证 → 关闭并链接 PR
```

- Bug 模板要求：版本、OS、安装方式、复现步骤、期望/实际、日志。
- Feature 模板要求：用户问题、现有替代、是否愿意实现。
- 关闭 issue 时写原因；重复/超范围给链接，不冷处理。

## 6. PR 流程

```text
PR 模板
  → CI（文档/原型/应用测试）
  → 维护者 review（范围、正确性、安全、文档）
  → 修改
  → squash merge
  → 更新 STATUS/CHANGELOG（通常已在 PR 内）
  → 删除分支
```

- PR 必须关联 issue 或路线图 ID。
- 小步提交；不要一个 PR 同时做重构、功能和格式化。
- 外部 PR 至少一名维护者 review；维护者自己的 PR 也过 CI 与自查清单。
- 不合并“测试全红但只是小问题”的 PR；不绕过保护规则。
- 合并后确认文档状态已更新，而不是留到“以后”。

## 7. 里程碑与路线图

- GitHub Milestones 与 `docs/ROADMAP.md` 的 M0/M1… 对齐。
- 一个 milestone 只承诺一个可演示结果（例如“M1：只读工具列表”）。
- 不把日期写死在公开路线图，除非有把握；先写顺序和验收。
- 定期把已完成任务从 STATUS 清理，但 ROADMAP 保留历史状态。

## 8. 社区与边界

- 在 README/CONTRIBUTING 写清响应是 **best effort**，不承诺 24h。
- 使用 CODE_OF_CONDUCT；严重行为问题保留证据，必要时拉黑。
- 不接受“帮我装好我的环境”这类远程协助请求；给文档/issue 渠道。
- 不运行陌生人发来的二进制/配置；测试用隔离 VM。
- 对外部贡献保持礼貌但不牺牲范围：不符合产品原则的 PR 可以关闭并解释。

## 9. 维护者节奏

建议每周 20–30 分钟：

- [ ] 新 issue/PR 分类；
- [ ] CI 是否长期红；
- [ ] STATUS 是否过期；
- [ ] 依赖/安全告警；
- [ ] 下一个可演示切片是否有进展。

每月：

- [ ] 检查 README/截图/命令是否过期；
- [ ] 回顾未决 ADR；
- [ ] 清理无效分支/草稿 Release；
- [ ] 决定是否发版（不为了发版而发版）。

## 10. 文档维护机制

本仓库用四层防止“状态只存在聊天里”：

1. `AGENTS.md`：每个会话/PR 的文档义务；
2. `docs/STATUS.md`：当前事实与下一步；
3. `docs/DECISIONS.md`：为什么这样定；
4. PR 模板 + CI：提醒并检查文档结构。

CI 只能检查文件存在与格式，不能检查内容真实性；**维护者必须在合并前读一遍 STATUS**。

## 11. 发布

见 [RELEASING.md](RELEASING.md)。先做 Windows beta，不急于三端；签名与更新私钥在公开 beta 前准备好。

## 12. 名称与商标

- 产品名/仓库名先查 GitHub、域名、商标；不要蹭 mise 官方名义。
- 图标/名称避免让用户误以为是官方发行版。
- README、About、Release 都标注 Unofficial。
- 若 mise 官方提出命名要求，优先配合，保留改名成本。

## 13. 第一周清单

- [ ] 建仓库、README、LICENSE、Topics
- [ ] 开启 Issues/Discussions、私密漏洞报告
- [ ] 保护 main、要求 CI
- [ ] 建 M0/M1 milestone
- [ ] 建 3–5 个 `good first issue`（文档/原型/夹具）
- [ ] 发第一条 Discussions：项目方向与征集 Windows 样本
- [ ] 给自己定一个“每周三 20 分钟维护”提醒
