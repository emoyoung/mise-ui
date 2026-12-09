# m4-lifecycle2 — M4-02 安装引导 / M4-03 按方式更新

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。首启的一键安装实现于 M6（ADR-0034），当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

分支 `feat/m4-lifecycle2`，基线 `integration/m3-m4-m5`。工作树 `../mise-ui-lifecycle`。
本文件是特性树的交接事实；**STATUS / CHANGELOG / ROADMAP / PRODUCT 由集成树统一改写**，
本树不改（ADR-0029 已追加到 `docs/DECISIONS.md` 末尾）。

## 做了什么

| 层 | 文件 | 内容 |
| --- | --- | --- |
| core | `crates/mise-core/src/lifecycle.rs`（新） | `Platform` / `Probe` / `LifecyclePlan` / `LifecycleOutcome` / `plan_install` / `plan_update` / `execute` |
| core | `crates/mise-core/src/binary.rs` | 新增 `find_program` / `find_program_in` / `override_active`（只探测，不执行） |
| core | `crates/mise-core/src/lib.rs` | `plan_mise_install` / `plan_mise_update` / `run_lifecycle` |
| 命令层 | `apps/desktop/src-tauri/src/lib.rs` | `plan_mise_install` / `plan_mise_update` / `execute_lifecycle`（`command(async)`）/ `cancel_lifecycle` + `LifecycleRunner` 互斥 |
| 界面 | `apps/desktop/src/features/lifecycle/LifecycleGuide.tsx`（新） | 安装与更新共用：计划 → 确认 → 执行（可取消）→ 复检 |
| 界面 | `apps/desktop/src/pages/DiagnosticsPage.tsx` | 安装方式证据卡之后加「更新 mise 本身」 |
| 界面 | `apps/desktop/src/App.tsx` | 缺失态（`state.status === "missing"`）渲染安装引导 |
| 界面 | `apps/desktop/src/features/onboarding/OnboardingOverlay.tsx` | 首启「检测」步骤未装 mise 时用同一张安装引导（去掉旧的「复制命令」块） |
| 逻辑 | `apps/desktop/src/viewModel.ts` | 策略/权限/状态标签、`lifecycleHeadline`、`lifecycleAvailabilityNote`、`lifecycleScopeNote`、`lifecycleOutcomeNote`、`lifecycleDebugNote` |
| 预览 | `apps/desktop/src/preview/mock.ts` | 四个新命令的桩（示例数据，不执行任何命令） |
| 验收 | `tools/check-desktop.mjs` | 已装 mise 时不得出现安装入口；更新计划四要素、分派白名单、计划阶段零执行与版本不变 |
| 文档 | `docs/DECISIONS.md` | ADR-0029 |

## 分派表与探测

| 输入 | 探测 | 结果 |
| --- | --- | --- |
| `standalone` + `self_update_available = true` | `mise` 在 PATH | `mise self-update`（提权：否） |
| `standalone` + `self_update_available = false` | — | **手动**，无命令 |
| `winget` | `winget` 在 PATH | `winget upgrade --id jdx.mise -e`（可能 UAC） |
| `scoop` | `scoop` 在 PATH | `scoop update mise` |
| `homebrew` | `brew` 在 PATH | `brew upgrade mise`（可能 UAC） |
| `unknown` | 不看探测 | **手动**，无命令（ADR-0006） |
| 包管理器不在 PATH | 探测落空 | **手动** + `blocked_reason` + 文档链接，`display = ""` |

安装引导：`windows` + `winget` 在 PATH → `winget install --id jdx.mise -e`；Windows 无 `winget`、
macOS / Linux / 未知平台 → 手动说明（`display` 只作可复制文本，Linux 的远程脚本**不执行**）。

「不给跑不通的命令」的证明方式：`display` 为空 + `available = false` + `blocked_reason` 非空，
界面不渲染执行按钮（`check-desktop` 断言 `[data-lifecycle-command]` 含「不提供命令」且
`[data-lifecycle-confirm]` 不存在）。

## 哪些执行路径没有真跑

**本机没有执行任何安装/更新**：未运行 `mise self-update`、未运行 `winget/scoop/brew upgrade`、
未运行 `winget install`。`E:\workspace\Env\Mise\config\config.toml` 未被触碰。

已覆盖的验证：

- 单测：分派矩阵、探测命中/落空（临时目录里的 `winget.cmd` 桩 + 空目录）、
  「计划可用但程序消失 → 拒绝且没有执行任何命令」、「程序路径不可执行 → Io 错误」、
  未确认被拒、手动计划被拒。
- 真机（CDP）：更新计划面板可见（命令、影响、回滚、失败原因），命令命中分派白名单，
  计划阶段零执行（无 `done` 面板、`detect_mise` 版本前后一致）。
- 安装引导：已装 mise 时**没有**安装卡片与安装命令（ADR-0020）。
- 安装引导的「已装/未装」另一侧（未装 mise 时的计划与手动分支）只用单测与预览覆盖，
  因为本机已装 mise；真机强制构造 `MiseNotFound` 需要重建 PATH 启动应用，未做。

## 结果与复检语义

- 执行后重跑 `detect_mise()`：`version_before` / `version_after` / `detected` 三个字段交给界面。
- 安装后 `detected = false` 是**预期**（WinGet 写的是用户 PATH 注册表，当前进程环境不刷新），
  文案写「仍检测不到 mise，PATH 变更要重启应用或新开终端」，不写「安装成功」。
- 更新后版本未变 → 「可能已是最新版本或更新被跳过」；取消 → 「已取消」，不计失败。
- 失败原样回传退出码与 stderr 尾部（`details` 折叠）。

## M4-05（操作历史）预留的写入点

`apps/desktop/src-tauri/src/lib.rs` 的 `execute_lifecycle`，`run_lifecycle` 返回之后、
`Ok(result)` 之前有一段带注释的写入点。那时已具备一条完整记录的字段：
`plan.action` / `plan.strategy` / `plan.display` / `plan.args` /
`outcome.status` / `outcome.exit_code` / `outcome.duration_ms` /
`outcome.version_before` / `outcome.version_after` / `outcome.detected`。

约束（已写进注释）：写历史失败只记日志、不改本次结果；取消也要落库；计划阶段不写历史。

## 集成时需要注意

- `App.tsx` 的缺失态从单卡片变成「卡片 + 安装引导」；`DiagnosticsPage` 多了两个 props
  （`platform` / `onRedetect`），集成时若他人也改了这两处，保留双方新增即可。
- `viewModel.ts` 的 import 列表新增 5 个类型；`viewModel.test.ts` 末尾追加了 8 个用例。
- `preview/mock.ts` 的 `handlers` 映射新增 4 行（按名注册，不冲突）。
- 未新增 CSS：只复用 `.card` / `.kv` / `.notes` / `.command` / `.actions` / `.warning-details`，
  `check-design` 不受影响；`styleguide.html` 无需重建。
- 集成树需要补的文档事实：STATUS「能做什么」加安装引导与按方式更新；CHANGELOG 加用户可见变化；
  ROADMAP 的 M4-02 / M4-03 改 Done；PRODUCT 的更新语义（`unknown` 不给命令、安装后 PATH 语义）。
