# M4-04 shell 集成诊断（工作笔记）

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

Last updated: 2026-12-08
Branch: `feat/m4-shell`（工作树 `../mise-ui-m4`，基线 `integration/m3-m4-m5`）
状态: Done（验证见下）

## 范围

`ROADMAP.md` 的 M4-04 验收：`activate` / `shims` / 未激活可解释；**不静默改 profile**。

本任务只**解释**，不调用 `mise activate`、不写 `.bashrc` / `.zshrc` / `config.fish` /
`Microsoft.PowerShell_profile.ps1`，界面也没有「帮我改」按钮。修复命令只以文本出现。

## 改动文件

| 层 | 文件 | 内容 |
| --- | --- | --- |
| core | `crates/mise-core/src/shell_integration.rs`（新增） | `ShellMode` 四态、`ShellEvidenceKind` 四类、`detect` / `detect_from_doctor` / `detect_current`，15 项单测 |
| core | `crates/mise-core/src/lib.rs` | 只追加 `pub mod shell_integration;`、`pub use`、`detect_shell_integration()` |
| 命令层 | `apps/desktop/src-tauri/src/lib.rs` | 新增 `detect_shell_integration`，追加进 `generate_handler!` |
| 界面 | `apps/desktop/src/pages/DiagnosticsPage.tsx` | shell 卡片改为「状态 + 一句结论 + 折叠证据 + 折叠修复说明 + 重新读取」 |
| 界面 | `apps/desktop/src/api.ts` / `preview/mock.ts` | 类型与调用、示例数据（map 里加一行） |
| 文案 | `apps/desktop/src/viewModel.ts` / `viewModel.test.ts` | 四态标签/语气/结论、证据标签与摘要、修复步骤；新增 7 项测试 |
| 文档 | `docs/DECISIONS.md` 末尾 | ADR-0027 |
| 文档 | 本文件 | 交接 |

未改：`ui/components.css`、`styleguide.html`（未新增 CSS）、`STATUS.md`、`CHANGELOG.md`、
`ROADMAP.md`、`PRODUCT.md`、`tools/check-desktop.mjs`。

## ShellMode 判定规则（只依据观察到的字段）

输入只有 `mise doctor --json`：`/activated`、`/shims_on_path`、`/dirs/shims`、`/paths`、`/shell/name`。
`activated` / `shims_on_path` 是 `Option<bool>`：**字段缺失是 `None`，不用 `false` 冒充**。

| 观察 | Mode |
| --- | --- |
| `activated = true` | `Activated` |
| `activated = false` 且 shims 目录在 PATH | `ShimsOnly` |
| `activated = false` 且 shims 不在 PATH | `Neither` |
| `activated` 缺失 / shims 状态无法确定 / `shims_on_path` 与 `paths` 矛盾 | `Unknown` |

- `shims` 状态：优先 `shims_on_path` 字段；字段缺失但 `paths` 命中 `dirs.shims` 时按「在 PATH」处理。
- 路径对照做小写 + 正斜杠 + 去尾斜杠归一，Windows 形态不影响命中；`paths` 为空列表时视为「无法对照」而不是「不在 PATH」。
- 冲突（字段说 true 但 paths 没有，或反过来）只在结论依赖 shims 时降级 `Unknown`；`Activated` 由 `activated` 独立支撑。
- `shell` 字段为 `(unknown)` / 空 / 缺失时统一为 `null`，不影响模式判定。

## 证据链（`ShellEvidenceKind`）

`activated`（doctor 的 activate 状态）→ `shimsOnPath`（字段原始值）→ `shimsPath`（paths 第 N 项就是 shims 目录 / 不在列表里 / 无法对照）→ `shellName`（含 `(unknown)` 的原始值）。
顺序固定，每条只陈述观察事实，不写命令。未复用 `install_method::Evidence`（kind 语义是安装方式），理由见 ADR-0027。

## 验证（真实执行）

```text
cargo fmt --all -- --check                         → 通过
cargo test -p mise-core                            → 125 单测（110 + 新增 15）+ 10 夹具；0 failed（live 4 ignored）
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml → 通过
pnpm --filter @mise-ui/desktop build               → tsc + vite 通过（48 modules，JS 303.13 kB / gzip 91.45 kB）
pnpm test:ui                                       → 82 passed / 0 failed（基线 75 + 7）
node tools/check-design.mjs                        → ok（未新增 CSS，36 对令牌）
node tools/check-docs.mjs                          → ok（19 markdown）
```

真机（WebView2 + CDP，identifier `dev.miseui.app.verify-m4shell`，vite 1432 / CDP 9326，
`additionalBrowserArgs` 带 `--no-sandbox --disable-gpu`）：

```text
A. pnpm exec tauri dev（pnpm 是 mise shim，环境带 __MISE_DIFF）
   node tools/check-desktop.mjs --port 9326 --out .mise-ui/shots → desktop check ok，10 图
   node .mise-ui/check-m4-shell.mjs → shell check ok
   → doctor activated=true / shims_on_path=true / shell=(unknown) → mode=activated
   → 证据 4 条；修复段「activate 已生效，无需修改 shell profile」，0 条命令、0 个按钮

B. 直接运行 target\debug\mise-ui.exe（bash 环境无 __MISE_DIFF）
   node tools/check-desktop.mjs --port 9326 → desktop check ok，9 图
   node .mise-ui/check-m4-shell.mjs → shell check ok
   → doctor activated=false / shims_on_path=true / shell=(unknown) → mode=shimsOnly
   → 证据 4 条（paths 第 36 项是 shims 目录）；修复段给出
     $PROFILE（Microsoft.PowerShell_profile.ps1）追加 mise activate pwsh 的文本，0 个按钮
```

环境复原：`E:\workspace\Env\Mise\config\config.toml` sha256 前后一致（`dae38f13…7dcce`）；
应用与 vite 已杀；`%APPDATA%` / `%LOCALAPPDATA%` 下的 `dev.miseui.app.verify-m4shell` 已删除；
`.mise-ui/` 未入库。

## 本机 shell 是什么、哪种模式（重要）

本机没有 shell 钩子：`mise doctor --json` 在普通终端里报 `activated=false`、
`shims_on_path=true`、`shell.name=(unknown)`，即 **`ShimsOnly`**。这解释得通：mise 装在
`C:\Users\<user>\AppData\Local\mise\bin`，shims 目录 `E:\workspace\Env\Mise\data\shims`
在 PATH 上（`paths` 第 36 项），而 `(unknown)` 是未激活时的正常输出。

**`activated` 取决于「谁启动了 mise」**：经 pnpm 启动应用时，pnpm 走的是 mise 的 shim，
环境里有 `__MISE_DIFF` / `__MISE_SHIM_TARGET`，doctor 因此报 `activated=true`（实测
`pnpm exec mise doctor --json` → true，直接 `mise doctor --json` → false；手动设
`__MISE_DIFF` 也能复现 true，设 `MISE_SHELL` 只会改 shell 名）。两种观察都真实，
所以界面写明「结论来自 mise doctor 对本应用进程环境的观察，你自己的终端可能不同」。

## 未验证 / 存疑

- 只有 Windows / 独立安装一台机器：macOS、Linux、Homebrew 下的 `paths` 形态与
  `dirs.shims` 对照未真机验证（单测里用 POSIX 路径覆盖了归一与命中）。
- `Neither` 与 `Unknown` 只有单测与预览示例数据，没有真机环境（本机 shims 一直在 PATH）。
- 修复命令按 doctor 的 shell 名分派，缺失时退回平台默认（Windows→pwsh、macOS→zsh、
  Linux→bash；平台也没有则列四种）。「用户复制命令后自己改对了」无法验证，只能重新读取状态。
- 预览页（`pnpm preview:ui`）里的 shell 报告是示例数据（`shimsOnly` + 4 条证据），
  不代表真实环境；未在本次跑预览页截图。

## 对 M4-05（操作历史）的判断

**建议记录，但只作为「诊断快照」，不当作操作**：

- 值得记：每次点「重新检测 / 重新读取状态」后 `mode` 的变化（含时间、shell 名、4 条证据摘要）。
  shell 集成状态会在用户装/改 profile 后变化，操作历史里有一条「14:32 mode 从 shimsOnly 变为
  activated」比 `mise install` 记录更能解释「命令为什么突然能用/不能用了」。
- 不要记：把「手动修复说明」被展开当成操作，也不要声称应用改过 profile——它从未写过。
- 导出诊断时把 `ShellIntegrationReport` 原样带上（含证据文本），比只导出 `mode` 有用：
  M4-01 的安装方式证据与 M4-04 的 shell 证据是同一类「可复核观察」，应放在一起导出。
