# m4-lifecycle 工作笔记（M4-01）

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

Last updated: 2026-12-08
Branch: `feat/m4-lifecycle`（基于 `7785f8c`）
Scope: M4-01 安装方式检测（含证据链）。**没有**改前端分层，**没有**改 STATUS / CHANGELOG / ROADMAP / PRODUCT / styleguide。

## 改了什么

### core（`crates/mise-core`）

| 文件 | 改动 |
| --- | --- |
| `src/install_method.rs` | 新增。`detect(binary_path, doctor_method, self_update_available)` → `InstallMethodReport { kind, evidence }`；`InstallMethodKind`（winget/scoop/homebrew/standalone/unknown）、`EvidenceKind`（path/doctor/selfUpdate）、`Evidence { kind, detail }`；`detect_current()` 读真实环境；16 项单测 |
| `src/lib.rs` | 追加 `pub mod install_method;`、`pub use install_method::{...}`、`pub fn detect_install_method()`。只加行，未动既有模块声明 |
| `src/parse.rs` | `install_method_from` 改为委托 `install_method::detect(...).kind`，保证 `MiseInfo.install_method` 与证据链结论不会分叉（函数签名未变，原有 5 项测试照旧通过） |
| `tests/live.rs` | 新增 `detects_real_install_method_with_evidence`（`#[ignore]`）：真实环境下 `kind` 必须与 `MiseInfo.install_method` 一致、证据非空 |

判定规则（保守优先）：

1. 路径命中 `WinGet`（`/winget/`）、`Scoop`（`/scoop/`）、`Homebrew`（`/homebrew/`、`/cellar/`、`/linuxbrew/`）→ 该包管理器；
2. doctor 的 `/install_method` 字段（mise 2026.12.4 **没有**该字段）→ 有则采用，无法识别则记为「无法识别」且不作依据；
3. 无包管理器证据 + `self_update_available = true` → `standalone`；
4. 其余 → `unknown`。三种冲突（两个包管理器目录、路径与 doctor 不一致、包管理器路径与自更新可用矛盾）一律 `unknown`，并写出冲突原因。

### 命令层（`apps/desktop/src-tauri`）

| 文件 | 改动 |
| --- | --- |
| `src/lib.rs` | 新增命令 `detect_install_method`，并追加进 `generate_handler!`（只追加一行） |

选「新增命令」而非「给 `detect_mise` 扩字段」的理由：`MiseInfo` 是每次启动都读的主模型，证据链只属于诊断页且会随重新检测变化；独立命令让界面能只刷证据，不必重读工具清单。代价是进诊断页多跑一次 `mise doctor --json`（本机 ~0.37s，只读、不联网）。

### 界面

| 文件 | 改动 |
| --- | --- |
| `src/pages/DiagnosticsPage.tsx` | 安装方式卡片内新增证据链：摘要一行（`evidenceSummary`）+ `details.warning-details` 默认折叠 + `ul.notes` 逐条列出（`mono` 标签 + 观察值）；读取失败显示 `error-text` 与「重试」。**未新增任何 CSS** |
| `src/viewModel.ts` | 新增 `EVIDENCE_KIND_LABEL`、`evidenceSummary(report)`（标签与说明文案在纯逻辑层） |
| `src/api.ts` | 新增 `EvidenceKind` / `InstallEvidence` / `InstallMethodReport` 类型与 `detectInstallMethod()` |
| `src/preview/mock.ts` | 预览示例数据补 `detect_install_method` 分支（固定「独立安装」+ 3 条证据），否则预览会抛「未实现的命令」 |
| `src/viewModel.test.ts` | 新增 4 项：证据标签齐全、摘要按来源计数、`unknown` 不猜命令、空证据不编理由 |

### 文档

- `docs/DECISIONS.md`：新增 ADR-0022（插在「待决」表之前，保持 ADR 连续）。
- 本文件：交接事实。

## 验证结果（真实执行）

```bash
cargo fmt --all -- --check          # ok
cargo test -p mise-core             # 77 单测 + 10 夹具；4 项 live 默认 ignored
cargo test -p mise-core --test live -- --ignored --nocapture   # 4 项全绿
pnpm --filter @mise-ui/desktop build # tsc + vite ok
pnpm test:ui                        # 56 项全绿（52 → 56）
node tools/check-design.mjs         # design check ok（令牌 36 对、颜色字面量 0、字号 ≥12px、!important 0）
```

真机（vite 1432 / CDP 9326 / identifier `dev.miseui.app.verify-m4`）：

- `node tools/check-desktop.mjs --port 9326 --out .mise-ui/shots` → `desktop check ok`，9 张截图，控制台 0 错误；
- 一次性脚本（`.mise-ui/check-m4-01.mjs`，不入库）→ `evidence check ok`：
  - 摘要：`共 3 条证据（路径 1 · doctor 字段 1 · 自更新 1），结论为独立安装。`
  - 证据块**默认折叠**（`details.open === false`，条目 `checkVisibility() === false`），展开后 3 条：
    - 路径：`可执行文件位于 mise 官方安装器的默认目录（不能单独证明是独立安装）：C:\Users\29404\AppData\Local\mise\bin\mise.EXE`
    - doctor 字段：`doctor 没有安装方式字段（mise 2026.12.4 的 doctor --json 不含该字段）`
    - 自更新：`self_update_available = true：mise 允许自更新`
- 收尾：已终止 m4 的 `tauri dev` / `cargo` / `mise-ui.exe`（m5 的进程未触碰），并删除 `%APPDATA%`、`%LOCALAPPDATA%` 下的 `dev.miseui.app.verify-m4`。

副作用核对：全程只读，未执行 `mise install/use/self-update`；`E:\workspace\Env\Mise\config\config.toml` sha256 = `dae38f139a834f4b68d860ef829458ce84e1a1838848688459badf5970a7dcce`（验证前后一致，无写入）。

## 未验证 / 已知缺口

1. **只在本机（Windows 11 + mise 2026.12.4 独立安装）验证过**。WinGet/Scoop/Homebrew 三种分支只有单测覆盖，没有在真实包管理器安装的 mise 上跑过；M4 退出条件里的「在 WinGet 安装的 mise 上不出现无效 `self-update`」仍需一台 WinGet 机器实测。
2. **没有查包管理器**（`winget list` / `scoop list` / `brew list`）：ARCHITECTURE 里的「优先级 3」本次刻意未做，证据只来自路径 + doctor。代价是「装在非常规目录的包管理器安装」会被判成 `unknown`。
3. `doctor_method` 入参当前恒为 `None`（mise 无该字段）。若 mise 以后把字段命名成别的键（不是 `/install_method`），需要同步改 `doctor_install_method`。
4. 「包管理器路径 + `self_update_available = true`」被判为冲突 → `unknown`。这是规则选择而非实测现象：真机没见过这种组合，若线上出现可能让用户少看到一条确定的更新路径。
5. 诊断页每次进入都会多跑一次 `mise doctor --json`（~0.37s），没有缓存也没有「只刷证据」的按钮（重试按钮只在失败时出现）。
6. 视觉只在 Dark 主题、1280×800 下看过；浅色主题未单独截图。

## 下一步（M4-03 前置是否具备）

已具备：

- `InstallMethodKind` + 证据链可以直接作为「按方式更新」的分派依据；`standalone` 且 `self_update_available = true` 是唯一允许 `mise self-update` 的组合（ADR-0006）；
- `detect_install_method` 可在更新后重跑，用于「更新后复检」；
- 更新命令的文案位置已定：纯逻辑放 `viewModel.ts`（`methodNote` 已按方式分派说明），执行入口仍是新增命令。

还缺：

- 包管理器更新命令的**可用性**判断（`winget`/`scoop`/`brew` 是否在 PATH）——M4-03 若要在界面显示「用 WinGet 更新」并执行，必须先探测命令是否存在，否则又是一条跑不通的命令；
- UAC / 权限提示文案与取消路径（ADR-0006 已指出更新可能触发 UAC）；
- 写入类验证必须排队（`docs/notes/PARALLEL-WORK.md`）：M4-03 的更新验证要和 m5 的写入验证互斥。
