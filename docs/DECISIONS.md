# 决策记录（ADR）

Last updated: 2026-12-25

本文件记录**已接受**的产品与架构决策。新决策在 [decisions/](decisions/) 按主题独立建档，保留历史编号；被取代时标注 `Superseded by ADR-XXXX`。

独立决策：
- [ADR-0055 — 升级写配置先备份可恢复，更新检查可靠且可取消](decisions/updates-reliability.md)
- [ADR-0056 — 升级提示分主次、单工具只看对应指引，并允许忽略当前目标](decisions/updates-hierarchy.md)

格式：Context / Decision / Consequences / Alternatives。

---

## ADR-0001 — 把 mise CLI 当作稳定契约，不接内部库

**Date:** 2026-12-07
**Status:** Accepted

**Context**
mise 是 Rust 项目，内部 API 不适合外部 GUI 直接依赖；版本升级可能改变内部结构。mise CLI 已经提供 `doctor --json`、`ls --json`、`ls-remote --json`、`registry --json` 等机器可读输出，且在 Windows 原生可用。

**Decision**
所有 mise 交互通过 CLI 子进程完成，优先解析 JSON；不链接 mise 的 Rust crate，不解析人类表格。对 JSON 使用“已知字段 + 忽略未知字段”的宽容解析，并在启动时做能力探测。最低支持版本在 M1 用真实输出确定。

**Consequences**
- 与 mise 升级解耦；但必须维护契约夹具与版本能力矩阵。
- 无法使用 mise 内部优化；对大规模操作可能多一次进程开销（可接受）。
- 需要处理 stderr、退出码、交互提示、ANSI、取消与进程树。

**Alternatives**
- 直接依赖 mise 内部库：版本耦合、编译复杂，拒绝。
- 抓取人类输出：不稳定，拒绝。

**Evidence**
本机 `mise 2026.12.4 windows-x64` 已验证 `doctor/ls/ls-remote/registry/config/settings/outdated --json` 可用。

---

## ADR-0002 — Tauri 2 + React/TypeScript + Rust 核心

**Date:** 2026-12-07
**Status:** Accepted

**Context**
需要一个 Windows 优先、体积可控、能安全管理本机进程与文件的桌面应用；用户/贡献者以 JS 全栈为主。候选：Electron、Tauri、Wails、本地 Web 服务。

**Decision**
- 桌面壳：Tauri 2；
- 前端：React + TypeScript + Vite；
- 系统核心：Rust crate（`mise-core`），负责进程、路径、包管理器、配置写入；
- 前端不直接 spawn/读写任意文件。

**Consequences**
- 安装包小、内存低、原生能力清晰；Windows WebView2 现成。
- Rust 提高贡献门槛；核心保持薄，契约测试充分。
- 需要 Rust 工具链与 Tauri 构建环境；CI 需要 Windows runner。

**Alternatives**
- Electron：贡献者多、迭代快，但包体/内存大，对本项目无额外收益；拒绝作为 v0.1。
- 本地 Web 服务：端口/来源/CSRF 风险，桌面壳更简单；拒绝。
- Wails：Go 生态与本项目工具链不匹配；拒绝。

---

## ADR-0003 — 工具优先，预设后置

**Date:** 2026-12-07
**Status:** Accepted

**Context**
常见“环境管理器”把语言栈做成套餐，用户被迫整组安装；实际项目只需要其中一两个工具。首次启动如果先让用户选预设，会掩盖 mise 的检测与单工具能力。

**Decision**
- 首启先检测 mise，再让用户挑选单个工具；
- 预设入口存在，但不是必经步骤；
- 单工具安装是第一等流程，必须在预设之前实现（M2 先于 M3）；
- 预设只负责“快速带入清单”，不直接执行安装。

**Consequences**
- 首启更长，但每一步都可跳过；不会把用户锁进套餐。
- 预设页的文案必须避免“完成度/必须安装”的暗示。
- 产品验收包含“只装一个工具，不经过预设”。

**Alternatives**
- 预设优先：转化快，但与用户真实需求冲突；拒绝。
- 只做工具列表、不做预设：初期简单，但缺少发现性；保留预设作为后置模板。

---

## ADR-0004 — 一个安装清单，版本/发行版/范围可编辑

**Date:** 2026-12-07
**Status:** Accepted

**Context**
用户会从工具页、推荐组合、托盘多个入口选择工具；如果每个入口各自安装，无法统一预检、改版本或取消。

**Decision**
所有选择汇入同一个 **安装清单**，每项包含 tool、version、edition、source、scope。清单支持增删、改版本/发行版、切换范围、预检、统一安装、日志与取消。完成后清空清单，保留操作历史。

**Consequences**
- 需要稳定的清单数据模型与去重规则（同工具同版本合并，来源保留数组）。
- 预设不能绕过清单直接安装。
- 预检必须能解释“复用/新装/升级”，发行版不确定时不得误标复用。

**Alternatives**
- 每个入口即时安装：实现简单，但无法统一修改与取消；拒绝。
- 多清单/购物车分组：v0.1 过度设计；拒绝。

---

## ADR-0005 — 范围默认全局，但必须显式可见

**Date:** 2026-12-07
**Status:** Accepted

**Context**
`mise install` 只下载版本，不写配置；`mise use --global` 会写全局 `mise.toml`。两者对用户的影响不同，GUI 不能默认静默写配置。

**Decision**
清单提供两种范围：

- **安装并设为全局默认**（默认）：写入全局配置；
- **仅安装**：只下载到数据目录，不修改配置。

安装前展示目标范围与配置路径；切换范围立即更新说明；不提供“静默写入”。

**Consequences**
- 用户能先安装后决定是否设为默认。
- 需要处理全局配置不存在、不可写、被其他工具修改等错误。
- 项目级写入推迟到 v0.2。

**Alternatives**
- 始终 `mise use`：方便但副作用大；拒绝。
- 始终 `mise install`：安全但用户不知道为什么命令找不到；拒绝。

---

## ADR-0006 — mise 自身更新按安装方式分派

**Date:** 2026-12-07
**Status:** Accepted

**Context**
本机 mise 由 WinGet 安装，`doctor.self_update_available` 为 `false`；无条件展示 `mise self-update` 会失败。不同安装方式（WinGet/Scoop/Homebrew/独立脚本）更新路径不同。

**Decision**
更新前检测安装方式与 `self_update_available`：

- 独立安装且允许自更新 → `mise self-update`；
- WinGet → `winget upgrade --id jdx.mise -e`；
- Scoop → `scoop update mise`；
- Homebrew → `brew upgrade mise`；
- 未知/托管 → 显示手动方式，不执行猜测命令。

**Consequences**
- 需要包管理器探测与命令预览；某些更新会触发 UAC。
- 更新后必须重新检测版本与 `self_update_available`。
- 不能把“有 self-update 子命令”等同于“可以自更新”。

**Evidence**
本机 `mise doctor --json`：`"self_update_available": false`，安装路径位于 WinGet Packages。

---

## ADR-0007 — 项目页 v0.1 只读

**Date:** 2026-12-07
**Status:** Accepted

**Context**
项目配置写入影响团队与版本控制，且需要处理信任、冲突、备份与项目根识别。首版把写入做错，代价高于收益。

**Decision**
v0.1 只扫描并展示项目请求的工具/版本与差异，不写项目配置、不自动安装、不运行任务。写入能力在 v0.2 单独设计并确认。

**Consequences**
- 降低误写风险；项目页仍有“看清差异”的价值。
- 用户需要手动执行命令或回到全局安装；文档要说明。

**Alternatives**
- v0.1 支持项目写入：范围膨胀、风险高；拒绝。

---

## ADR-0008 — MIT 许可证，非官方项目

**Date:** 2026-12-07
**Status:** Accepted

**Context**
项目将公开到 GitHub，需要明确使用许可与身份，避免与 mise 官方混淆。mise 本身是 MIT。

**Decision**
使用 MIT；README 与发布页显著标注 “Unofficial / 非官方”，不暗示与 mise 或 jdx 的隶属关系。贡献者提交即同意按 MIT 授权。

**Consequences**
- 便于采用与二次开发；无 copyleft 约束。
- 需要使用自己的名称/图标，不挪用 mise 商标作为产品标识。

---

## ADR-0009 — 文档状态由仓库维护，STATUS 是唯一当前事实

> 日常交接与变更记录部分由 [DEV-01](decisions/parallel-checks.md) 更新。

**Date:** 2026-12-07
**Status:** Accepted

**Context**
项目会跨多个会话、可能由不同代理/贡献者接手；如果状态只存在聊天里，会重复调研、丢失决策、把计划误当完成。

**Decision**
- `docs/STATUS.md` 是当前状态的唯一入口；
- `ROADMAP.md` 放计划与验收；
- `DECISIONS.md` 放理由；
- `CHANGELOG.md` 放用户可见变化；
- `AGENTS.md` 规定每次改动的文档义务与交接格式；
- PR 模板与 CI 检查文档结构（不检查内容真实性，人工负责）。

**Consequences**
- 每个 PR 有少量文档成本；换来可交接、可审计。
- 文档冲突时以代码+最新 ADR 为准，并在同一次改动修正。
- 需要定期清理过期截图与失效链接。

**Alternatives**
- 只写 README：状态会迅速过期；拒绝。
- 只靠 issue/PR：新会话无法快速恢复上下文；拒绝。

---

## ADR-0010 — 输入 DTO 与输出模型分离（snake_case / camelCase）

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M1 脚手架把 `ToolVersion` 同时当作「反序列化 mise JSON 的结构」和「序列化给前端的结构」，并标注了 `rename_all = "camelCase"`。真实 `mise ls --json` 使用 snake_case（`requested_version`、`install_path`），结果这些字段永远解析为 `None`：单测暴露 1 例失败，界面上的「配置请求 / 安装路径 / 来源」会静默变成 `—`。

**Decision**
分两层：

- `crates/mise-core/src/raw.rs`：只负责反序列化，字段名为 mise 的 snake_case，可选字段用 `#[serde(default)]`；
- `crates/mise-core/src/model.rs`：只负责输出，统一 `rename_all = "camelCase"`，通过 `From<Raw*>` 转换。

解析函数集中在 `parse.rs`，由 `mise_core::contract` 对外暴露给夹具测试；命令执行在 `binary.rs`，两者不互相依赖。

**Consequences**
- 契约变更只影响一层，测试可以直接对夹具断言（`tests/fixtures.rs`）。
- 增加少量样板代码（每个 raw 结构一个 `From`），换来确定性。
- 序列化格式（camelCase）与 mise 输入格式（snake_case）不再共享一个 derive 属性。

**Alternatives**
- 给字段加 `serde(alias = "...")` 双向兼容：改动最小，但一个结构体继续承担两种语义，日后仍会误改；拒绝。
- 让前端直接消费 snake_case：与 TS 命名风格冲突，且把 CLI 契约泄漏到 UI；拒绝。

---

## ADR-0011 — 只读的更新检查必须由用户显式触发

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M1-05 需要展示「有没有可升级项」，但 `mise outdated --json` 会访问 registry 网络端点。仓库硬约束要求网络请求必须说明目标并可控，同时不得引入遥测。

**Decision**
- `mise outdated --json` 只在用户点击「检查更新」时执行，不在启动或切换页面时自动运行；
- 界面明确写出「会访问 mise registry 网络端点」「不执行升级」；
- 结果只读展示（当前/最新/发布页），升级入口留到 M2/M4；
- 不新增任何自建网络请求与上报。

**Consequences**
- 首次打开诊断页没有网络流量；用户可预测。
- 需要为慢网络提供「检查中」状态，但不做自动重试。
- 若未来要加自动检查，必须新增 ADR 并提供开关。

**Alternatives**
- 启动时预取：体验好但不可预测，且违反网络约束；拒绝。
- 完全不提供检查：M1-05 无法验收「更新检查」的可见性；拒绝。

---

## ADR-0012 — 清单草稿：原子写入、损坏报错、读取时归一

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2-01 需要「重启可恢复草稿」。草稿是用户选择状态的唯一副本，一旦被静默重置，用户会以为只装了一部分；写入过程中断电也会留下半个 JSON。另外同一工具可能存在 `version`、`edition`、`scope` 三种差异，合并规则不明确会导致重复项或范围被意外改写。

**Decision**
- **判重键** = `tool + version + edition`；重复加入时合并 `sources`（去重排序），`scope` 以最后一次选择为准；
- **写入**：先写 `basket.json.tmp` 再 `rename` 覆盖，父目录不存在则创建；
- **读取**：文件不存在 → 空清单（首次使用）；JSON 损坏 → 返回 `Error::Json` 并**保留原文件**，不静默重置；
- **归一**：读取时裁剪空白、丢弃空工具名、合并重复项、按工具名（不区分大小写）排序；
- 草稿带 `schemaVersion`，后续迁移据此判断。

**Consequences**
- 用户能明确知道草稿是否损坏，可手工修复或备份；
- 范围切换是「最后写入生效」，UI 需要在切换时明确反馈；
- 丢弃空工具名属于防御性清理，错误数据不会进入执行阶段。

**Alternatives**
- 损坏时重置为空：体验顺滑但会丢失用户选择，且掩盖 bug；拒绝。
- 直接覆盖写目标文件：实现简单，断电可能留下截断 JSON；拒绝。
- 按 `tool` 单项合并（忽略版本/发行版）：会让用户无法同时准备两个 JDK 版本；拒绝。

---

## ADR-0013 — 项目页只读，但允许复制建议命令

**Date:** 2026-12-08
**Status:** Accepted

**Context**
ADR-0007 把项目页限定为只读。用户看到「项目要求 node 24，当前激活 node 22」之后，下一步几乎必然要去终端执行命令，而手抄版本号是最容易出错的环节。完全只读会让这个页面停在「知道有问题」而不解决。

**Decision**
- 项目页展示项目请求、当前激活与差异；
- 提供「复制命令」，把建议命令（如 `mise use node@24`）写入剪贴板；
- **复制不等于执行**：应用不写配置、不运行命令、不改变任何状态；
- 复制区域必须标明目标项目根目录，并提示「需在项目根目录执行」；
- 执行入口与日志属于 v0.2，需单独 ADR。

**Consequences**
- 用户少一次手抄，减少版本号写错；
- 应用仍保持零写操作，不需要新的权限模型；
- 需要防止误导：文案必须说明命令的影响范围（项目级 vs 全局）。

**Alternatives**
- 完全只读：最保守，但把最容易出错的步骤留给用户；拒绝。
- 直接执行安装：越权写项目配置，需要确认、日志、失败重试；v0.2 再议。

---

## ADR-0014 — 清单写入以磁盘为准；读取失败时停用写入

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2-01 阶段 B 把草稿接到界面后，出现三类风险：前端本地状态与磁盘分叉（保存失败、连续点击）；草稿损坏后继续写入会覆盖用户的选择；用户不知道自己的选择被写到哪里。ADR-0012 规定了原子写入与「损坏不重置」，但没有规定界面在读取失败或保存失败时该怎么做。

**Decision**
- 草稿读写只经 `load_basket` / `save_basket` 两个命令；路径固定为 Tauri `app_data_dir()/basket.json`，并随结果返回，界面必须展示该路径。
- 读取失败（含 JSON 损坏）进入 **blocked 态**：界面报错、停用全部写入入口（工具页「加入清单」禁用）、不改动原文件；只有用户点击「重新读取」并成功后才恢复写入。不提供自动重置按钮。
- 写入采用「前端乐观推演 + 串行保存 + 以磁盘为准」：前端按与 Rust 相同的规则即时更新界面；保存按点击顺序串行执行；保存成功后以 Rust 回传的归一结果覆盖本地状态；保存失败则回读磁盘，不保留内存中的乐观状态。
- 草稿只在应用加载时读取，不监听外部修改；外部改动需「重新读取」或重启后生效。

**Consequences**
- 用户看到的清单始终等于磁盘内容，不会出现「界面有、磁盘没有」。
- 损坏文件不会被覆盖，但需要用户手工备份或修复；这是刻意的取舍。
- 保存后多一次读盘（回读归一结果），换取确定性与可解释性。
- 损坏态没有「一键清空」，清空草稿只能通过逐项移除或手工处理文件。

**Alternatives**
- 损坏时自动重置为空：会丢失用户选择并掩盖 bug；拒绝。
- 保存失败保留乐观状态：界面与磁盘分叉，后续操作基于不存在的数据；拒绝。
- 前端直接读写文件：绕过 Rust 边界，违反架构约束；拒绝。

**Evidence**
2026-12-08 实测：写入截断 JSON 后刷新页面，顶栏显示「安装清单 · 需处理」，抽屉提示「清单草稿已损坏 / 已停用写入 / 原文件未被修改」并给出文件路径，工具页 8 个「加入清单」全部禁用，磁盘文件字节未变；恢复原内容后「重新读取」回到 1 项。重启应用后草稿与范围（`installOnly`）完整恢复。

---

## ADR-0015 — 设计系统：Magpie 骨架 + shadcn 视觉，令牌唯一源并由 CI 校验

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M1 落地后，真实界面与原型观感差距明显：正文 9–11px、标签 8–9px，颜色与尺寸散落在单个样式文件里，没有字阶、没有表面层级，边界靠 1px 深色描边勉强区分。产品负责人评审时直接否定，并要求把风格固定下来、每次新功能都遵守。

此前只有「参考 Magpie 风格」这一句口头约束，无法执行：Magpie 是 WinUI 桌面应用，提供的是结构与密度，不提供可复用的令牌体系；照抄它的实现细节（Mica、系统强调色）会引入平台绑定。

**Decision**
1. **分工固定**：Magpie 提供骨架（固定侧栏 + 顶栏 + 独立滚动内容区、卡片分组、单一强调色、可取消的操作面板）；shadcn/ui 提供视觉纪律（OKLCH 语义令牌成对使用、由单一 `--radius` 派生的圆角阶梯、1px 边框与低幅度阴影、12/13/14/15/22 字阶、可见焦点环）。
2. **令牌唯一源**：颜色、字阶、间距、圆角、阴影只在 `apps/desktop/src/ui/tokens.css` 定义，明暗两块必须定义同一批令牌；其他样式文件只用 `var(--token)`，不得出现颜色字面量。
3. **三层样式**：`tokens.css`（值）→ `base.css`（元素基线）→ `components.css`（组件）→ `styles.css`（仅外壳骨架）。页面不再拥有自己的样式。
4. **12px 字阶下限**：元信息最低 12px，界面默认 13px，正文 14px，不再出现 9/10/11px。
5. **样式指南由产品 CSS 生成**：`docs/design/build.mjs` 把同一批 CSS 内联进 `styleguide.html`，杜绝「文档一套、实现一套」。
6. **规则可执行**：`tools/check-design.mjs` 进 CI 与 `pnpm check`，拦截颜色字面量、小于 12px 的字号、`!important`、明暗令牌不配对、样式指南与 CSS 不同步。
7. **原型只保留流程价值**：`prototype.html` 冻结在 M0 版本，不再回写视觉；新界面对照 `styleguide.html`。

**Consequences**
- 新增视觉语义要走「先令牌、再组件、再页面」的顺序，比直接写一行 CSS 慢一点，但不会出现第二个紫色、第五种字号。
- 明暗双主题成为默认要求，任何组件必须两种主题都能看。
- 文档与实现同步成为 CI 条件：改了 CSS 不重建样式指南会直接失败。
- 原型截图与新界面的视觉不再一致；这是刻意取舍，原型只证明流程，不证明观感。
- 仍有人工判断项（层级是否只靠表面与字重、状态色是否被当装饰），校验脚本不覆盖。

**Alternatives**
- 只写一份更严格的 Magpie 复刻：无法解决「没有令牌体系」的根因，且绑定 WinUI 材质，拒绝。
- 引入 shadcn/ui + Tailwind + Radix：实现最省事，但为一个 Tauri 桌面应用引入 Tailwind 构建链与运行时依赖，收益不抵成本；只借其设计语言，拒绝。
- 引入现成组件库（Mantine / Ant Design）：会立刻得到「别人的产品观感」，与「mise 的桌面工具」定位冲突，拒绝。
- 继续手写单文件 CSS 并靠评审把关：本次问题正是评审无法阻止退化，拒绝。

**Evidence**
2026-12-08：`node tools/check-design.mjs` → design check ok（36 个成对令牌、颜色字面量 0、字号下限 12px、`!important` 0）；负向测试注入 `font-size: 10px` 与 `#ff0000` 后三项检查全部失败；`pnpm build` 通过（CSS 21.96 kB / gzip 4.55 kB）；深色、浅色与抽屉三态在 1280×800 下实际截图核对。

---

## ADR-0016 — 发行版由版本前缀解析；下拉框按数据决定，且把差异当作产品内容

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2-02 要实现「版本 / 发行版选择」，但实测发现一个硬约束：`mise ls-remote --json <tool>` 只返回 `{version, created_at}`，**没有发行版字段**；发行版编码在版本字符串前缀里（`cpython-3.12.0`、`pypy3.7-7.3.4`、`temurin-21.0.1`）。registry 里也没有 `jdk` 这类通用别名（实测 `mise ls-remote --json jdk` → `jdk not found in mise tool registry`）。同时产品侧确认了一个定位判断：能装上 mise 的用户已经跨过技术入门门槛，**把「一个工具其实有多个实现」讲清楚是产品价值**，不该像技术噪音一样藏起来。

**Decision**
- 发行版从版本字符串前缀解析：按 `-` 切段，从前往后**累积**不像版本号的段，遇到第一个版本段（数字开头，或 `v`+数字）即停，剩余部分为版本号；累积为空或没有剩余版本号则视为无发行版（该工具默认发行版）。**不维护工具/发行版白名单**，新发行版出现时不需要改代码。
- 之所以不是「取第一个 `-` 之前」：java 的真实版本形如 `graalvm-community-innovation-25.0.3`，只取第一段会把多个不同发行版塌缩成 `graalvm`，让清单判重把不同实现当成同一项。这条是被实测推翻后修正的规则。
- `RemoteVersion` 在 model 层增加派生字段 `edition`，由 `raw` → `model` 转换时计算；不改变 mise 原始契约的解析方式（沿用 ADR-0010 的 raw/model 分层）。
- **下拉框按数据决定**：把某工具的可安装版本按发行版分组；分组数 ≥ 2 才展示发行版选择，且必须显式说明「该工具共有 N 个发行版」。分组数为 1 时按默认发行版处理，不打扰用户。
- 判重键保持 `tool + version + edition`（ADR-0012 已有实现与测试）：不同发行版是不同清单项，不允许静默覆盖。
- 清单与工具详情都要展示发行版，不能让用户只看到「python 3.12.0」而不知道装的是哪个实现。

**Consequences**
- node 这类单发行版工具不会多出一步选择；python / java 这类会自动出现下拉框并说明差异。
- 前缀规则是启发式，必须用代表性字符串锁测试（预发布后缀、`v` 前缀、纯数字版本），误判会直接导致判重错误。
- 派生字段意味着 `RemoteVersion` 不能再直接反序列化自 mise 的 JSON；必须经 `raw` 转换。这与既有分层一致，但新增远端契约时不能偷懒。
- 发行版分组依赖全量 `ls-remote` 结果（python 上千条），界面需要截断与延迟加载；超时/取消仍属 M2-05。

**Alternatives**
- 维护发行版白名单：可预测，但每出现一个新发行版都要改代码，且必然漏；拒绝。
- v0.1 完全不做发行版：判重会吞掉用户选择，清单无法解释装的是什么实现；拒绝。
- 无条件展示发行版下拉：所有工具都多一步，node 这类只有一种实现的工具被迫暴露无意义选项；拒绝。

**Evidence**
2026-12-08：`mise x rust -- cargo test -p mise-core` → 28 单测 + 9 夹具全绿（新增 4 项前缀解析用例，含 `20.11.0-rc1` / `v1.2.3-rc1` / `pypy3.7-7.3.4` / `graalvm-community-innovation-25.0.3`）；`pnpm test:ui` → 19 项全绿（新增 4 项分组、排序、下拉判定与摘要文案）；实测 `mise ls-remote --json python` 与 `--json java` 的输出仅含 `version`/`created_at`，前缀涵盖 `cpython-`、`pypy*`、`graalpy-`、`graalvm-community-*`、`temurin-`。

---

## ADR-0017 — 预检分类：只算不执行，第四态「需确认」承载不确定性

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2-03 要在执行安装前说清「这一项是复用、新装还是升级」。但 `mise ls --json` 给的是「配置请求 / 已安装 / 安装路径」，清单项是「工具 + 版本 + 发行版 + 范围」，两边不是一一对应。三件真实现象让「三分类」不够用：

1. 版本记录存在但没有 `install_path`（配置里请求过、尚未下载）：下载是必要的，既不能算复用，说成升级也不对；
2. 同一工具、同核心版本的不同发行版（`temurin-25.0.4` 与 `liberica-25.0.4`）：会并存两个实现，既非复用也非「已有旧版本」；
3. 清单项没有版本（`latest`）或没有发行版信息：离线无法判定。

**Decision**
- 分类是**纯函数**：输入清单 + `mise ls` 快照，输出 `reuse / new / upgrade / verify`；不调用任何 mise 子命令、不读配置、不写文件。快照由前端把启动或上次「重新检测」的结果显式传入（命令 `preflight_basket(basket, tools)`）。
- 判定顺序保守优先：同工具 + 同版本字符串 + 同发行版 + 有安装路径 → `reuse`；同版本字符串但无路径 → `new`；工具无任何已下载版本 → `new`；同核心版本但发行版不符或缺失 → `verify`；目标版本低于已装最高版本 → `verify`；其余「已有旧版本、目标不同」 → `upgrade`；未指定版本时有已装版本 → `verify`，否则 `new`。
- **复用只看 `install_path`**：mise 只在真正下载后给出路径；`installed` 与它可能不同步，以路径为准。
- 版本比较只比**数字核心**（去掉发行版前缀与预发布/构建后缀、裁掉末尾 0），不猜语义版本顺序；无法解析就按「不同版本」处理，不排序也不宣称更高。
- 界面用词与产品术语一致，`verify` 显示为「需确认」，并且**必须给出原因**（发行版不符 / 发行版未知 / 版本回退 / 未指定版本），不能只给一个颜色。
- 命令预览由核心层生成（`mise use --global <spec>` / `mise install <spec>`），M2-03 **只展示不执行**；M2-04 执行前必须重新校验范围与快照。

**Consequences**
- 清单抽屉能逐项给出「结论 + 原因 + 命令」，执行前可审阅；「统一安装」在 M2-04 之前保持禁用。
- 不确定性有独立出口（`verify`），不必为了凑三分类而撒谎；代价是界面要解释第四态，M2-04 要为它设计确认流程。
- 结论只对当前 `mise ls` 快照成立；快照过期时由用户「重新检测」，界面必须说明依据。
- 数字核心比较是启发式：`1.0.0-beta.2` 与 `1.0.0` 核心相同，会按「另一个版本」处理而不是「更低」——刻意不猜预发布顺序，避免把回退判成升级或反之。

**Alternatives**
- 只用三分类，把不确定项塞进 `new` / `upgrade`：界面更简单，但会把版本回退说成升级；拒绝。
- 预检时现场跑 `mise ls`：数据最新，但把「只读预检」变成「每次展开都调命令」，且 M2-03 的验收明确要求只计算；拒绝（刷新交给用户的「重新检测」）。
- 在界面重复实现分类规则：省一次 IPC，但两套规则必然分叉（ADR-0012 的清单判重已付过代价）；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 41 单测 + 10 夹具全绿（新增 13 项预检用例与 1 项真实快照夹具用例）；`pnpm test:ui` → 32 项全绿（新增 12 项预检文案/汇总用例）；`check-desktop` 断言：工具页已装版本判为复用、远端未装版本不得判为复用、范围切换后命令从 `mise use --global` 变为 `mise install`。

---

## ADR-0018 — 单项安装：计划先行、执行前重读快照、输出只留尾部

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2-04 要让清单里的一项真正装上，且写入范围可审阅。这里有三处风险：一是「安装」一旦点下去就写配置，用户没机会看清会改哪个文件；二是界面上的预检结论是若干秒前的快照，直接拿去写配置可能写出过期决定；三是 `mise install` 的输出可能有上千行下载进度，原样塞回界面会拖垮渲染。

**Decision**
- **计划与执行分离**：`plan_install(item)` 读一次 `doctor` + `mise ls`，产出 `InstallPlan`（`args` 数组、`display` 文本、`writes_config`、`target_config`、执行前预检、`requires_confirmation`），只展示不执行；`install_item(item, confirmed)` 才真正跑命令。
- **执行前重读快照**：`install_item` 内部重新读 `ls` 并重算预检，不沿用界面上的旧结论；预检预览与真正执行的规格都来自 `preflight::spec`，只有一处事实。
- **「需确认」在核心层兜底**：`requires_confirmation` 为真时，`confirmed = false` 直接返回 `InvalidArgument`，不是只靠界面禁用按钮。
- **参数用数组，不拼 shell**：`args = ["use", "--global", "maven@3.9.16"]` 或 `["install", "bun@1.4.4"]`，`Command::new(binary).args(...)`，`stdin(null)`，`NO_COLOR=1`。
- **失败不是 `Err`**：非零退出码属于结果（`InstallStatus::Failed` + `exit_code` + `stderr`），要原样给用户看；只有「无法启动进程」才是 `Err`。
- **输出只留尾部**：保留最后 40 行、最多 8000 字符；流式日志与取消属于 M2-05，这里不假装有实时进度。
- **安装后重读快照**：成功后界面调用 `detect_mise` + `list_tools` 刷新，徽标应从「新装/升级」变成「复用」，不靠命令输出猜状态。

**Consequences**
- 用户先看到「跑什么、改哪个文件、当前预检结论」，再决定是否执行；取消计划不产生任何写入（`check-desktop` 已断言）。
- 一次安装是一个命令、一个结果；批量、日志归属、取消留到 M2-05，避免把两者混在一个不可中断的长操作里。
- 输出截断意味着失败时可能看不到最早的错误行；M2-05 的流式日志会解决，当前以 `stderr` 尾部 + 退出码为准。
- 应用进程的环境决定 mise 能否下载（本机 GitHub 需代理）；这不是代码缺陷，但必须在文档里说清，否则会误判成安装功能坏了。

**Alternatives**
- 点一下就装、不做计划：交互最短，但用户看不到会改哪个配置文件；与「不静默写配置」冲突；拒绝。
- 计划与执行共用同一份快照：省一次 `ls`，但可能拿着过期结论写配置；拒绝。
- 失败返回 `Err` 让前端只显示一条错误：会丢掉退出码与 stderr 尾部，用户无法判断是网络、权限还是版本不存在；拒绝。
- 现在就把流式日志塞进来：需要事件通道、环形缓冲与取消，属于 M2-05；硬塞会让 M2-04 无法收口；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 47 单测 + 10 夹具全绿（新增 6 项安装用例：全局/仅安装的命令与目标文件、`target_config` 缺文件时退化为目录、`verify` 需确认、未确认被拒、输出截断）；`pnpm test:ui` → 37 项（新增 5 项计划/结果文案）；真机：`maven@3.9.16` 全局写入成功（退出码 0、0.2s，输出 `tools: maven@3.9.16`，计划面板显示目标 `E:\workspace\Env\Mise\config\config.toml`）；`bun@1.4.4`（版本回退）在应用内被要求确认，确认后因应用进程未走代理而下载失败，失败结果与 stderr 正确回传。

---

## ADR-0019 — 批量安装：串行、事件推送、取消即「未执行」而非失败

**Date:** 2026-12-08
**Status:** Accepted

**Context**
「统一安装」要和单项安装共用同一套计划与预检，但要解决三个新问题：多个工具一次装完时进度和日志归谁；用户中途取消时，正在跑的和没跑的项怎么记账；`mise install` 的进度输出会原地刷新（`\r`）且可能上千行，直接塞回界面会拖垮渲染。此外 `mise` 下载时会起子进程，只杀父进程会留下孤儿继续下载。

**Decision**
- **串行**：一次只跑一个 `mise` 进程，日志与退出码归属清晰；并行留到以后且默认关闭（ADR 里的 v0.1 明确不并行）。
- **事件推送**：命令只负责启动，进度通过 Tauri 事件 `install://batch` 推送，阶段为 `started` / `line` / `finished` / `done` / `failed`。前端用纯 reducer（`applyBatchEvent`）把这些事件折成界面状态，便于单测。
- **取消不是失败**：取消后当前项为 `cancelled`，剩余项 `skipped`；`failed` 只统计真正非零退出。界面把三者分列显示，不把取消算进失败。
- **终止进程树**：Windows 用 `taskkill /T /F /PID`；只 `kill()` 父进程会把下载子进程留成孤儿（实测现象）。
- **输出有上限**：单行截断到 2000 字符、按 `\r` 拆成多行、每流保留尾部 60 行；前端日志环只留 300 行。
- **一批一锁**：同一时间只允许一个批次（`BatchRunner` 互斥），避免两个 `mise` 抢同一份配置。
- **需确认整批确认**：批内只要有一项 `verify`，整批必须 `confirmed = true`；不做「先跑一半再问」。
- **失败项重试**：重试会重新出计划再确认，不复用旧计划（快照可能已变）。

**Consequences**
- 用户能看到逐项进度与真实 mise 输出，取消后界面不会谎报失败；
- 串行意味着 N 项耗时线性叠加，这是 v0.1 的刻意取舍（日志归属与资源控制优先）；
- 事件通道让预览页需要最小事件桥（mock `plugin:event|listen`），这是开发工具成本，不影响生产；
- `list_remote_versions` 同时加了 30s 超时（超时即终止进程树并报 `Error::Timeout`）；「取消远端查询」还没有界面入口，属已知缺口。

**Alternatives**
- 用一个长命令返回整批日志：实现简单，但取消与逐项归属都做不了；拒绝。
- 并行安装：更快，但日志交错、失败重试归属混乱，且 mise 自身没有并发保证；拒绝。
- 取消时把剩余项标 `failed`：会让用户以为装坏了；拒绝。
- 取消时只 `Child::kill()`：留下下载子进程继续写数据目录；拒绝（实测复现）。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 56 单测（新增 9 项：取消标志、尾部缓冲、批量汇总/取消/跳过、确认计数）+ 10 夹具；`pnpm test:ui` → 44 项（新增 7 项 reducer 与文案）；真机：两项已装工具批量「全部完成：成功 2」（仅安装，未写配置）；含下载的批次执行中取消 → 「已取消：成功 0 · 取消 1 · 未执行 1」，环境校验 `config.toml` sha256 未变、`gradle` 未安装、`bun` 仍只有 1.4.5。

---

## ADR-0020 — 首启引导是一次性浮层；状态独立于清单，标记不等于「已装好」

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2-06 的验收是「未装 mise → 引导；已装 → 挑工具；不强制预设」。落地前实测到四个具体问题：

1. 工具页只列 `mise ls` 的**已安装**工具，工具详情也只能从已安装行打开——**没有挑选「未安装工具」的入口**，首启的「挑工具」无从谈起；
2. `mise_core::list_registry()` 早已实现（实测 `mise registry --json` 返回 1084 条），但没注册成 Tauri 命令，前端拿不到；
3. 应用没有「首启是否看过」的任何记录，每次都从概览开始；
4. 未装 mise 时只有一张卡片：命令硬编码为 WinGet（macOS/Linux 也给这条），没有复制、没有「重新检测」，文案还停在「M4 会接入」。

**Decision**
1. **形态**：一次性居中浮层（`.overlay.onboarding`），三步「检测 → 挑选 → 完成」；不新增导航页（M0 已冻结页面结构），侧栏保留「重新查看引导」。任何时刻可关闭/跳过，Escape 等同跳过。
2. **状态**：`app_data_dir/ui-state.json`，只存 `onboardingDone` + `schemaVersion`；原子写入；缺失=未完成；损坏=未完成且回传 `recovered = true`，**读取阶段不改原文件**。
3. **不用 localStorage**：它与 `app_data_dir` 不同源、清缓存即丢，且 `check-desktop` 无法断言。
4. **标记语义**：`onboardingDone` 只表示「看过引导」，**不表示 mise 已安装**。未装 mise 是持续事实，由检测态与 `MissingCard` 继续负责；因此「标记为已完成 + mise 消失」仍会看到引导。
5. **未装 mise**：按平台给命令（Windows WinGet / macOS Homebrew / Linux 官方脚本；未知平台只给文档链接，不猜命令），提供「复制命令」与「重新检测」。复制≠执行（沿用 ADR-0013），**本应用不调用包管理器**，一键安装仍属 M4-02。
6. **已装 mise**：直接进入挑选，绝不跑 `winget`/`brew`，不重复安装。
7. **挑工具**：暴露已有 `list_registry`，按 `short` / `aliases` / `bins` 过滤（实测按 bins 命中会带出 `pulumi-language-python` 这类条目，排序把完全命中与前缀命中放在前面）。加入清单的版本为「未指定」，由 mise 解析最新版；版本与发行版在清单和工具详情里改——**不在首启内实现第二套版本选择**（ADR-0012 已为重复规则付过代价）。
8. **完成页**只说「清单 N 项，安装要再确认计划」，不自动安装；`sources` 记为 `onboarding`，来源可追溯。

**Consequences**
- 首启不引入新数据模型，registry 是工具全集而非套餐；文案不得暗示「必须选一组」。
- registry 有上千条，列表上限 24 条并给出「共 N 个、先显示 M 个」的计数，输入即过滤；命令失败可重试，不降级成假数据。
- 标记与清单是两份数据，删其一会出现不一致（再引导一次 / 清单仍在），文档说明「不静默修复」。
- `ui-state.json` 损坏会被「用户显式关闭引导」时的写入替换；这是用户动作，不是静默重置。
- 「重新查看引导」会再次关闭即再写一次标记，语义仍是「看过」。

**Alternatives**
- 独立导航页做首启：一次性流程常驻入口没有意义，且 M0 页面结构已冻结；拒绝。
- 用 localStorage 记首启：不同源、清缓存丢、验收脚本不可断言；拒绝。
- 首启内直接执行 WinGet/brew：越权且属 M4-02，还没有 UAC/权限说明；拒绝。
- 首启内嵌版本选择：与工具详情重复，必然分叉；拒绝。
- 用「推荐工具」短名单代替 registry：那是预设的变体，违反 ADR-0003；拒绝。
- 未知平台猜一条命令：比只给文档更糟；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core --lib` → 61 单测全绿（新增 5 项 `ui_state`：缺失/往返/损坏不改文件/未知字段/建目录）+ 10 夹具；`pnpm test:ui` → 52 项全绿（新增 8 项：平台判断、命令不被猜测、权限说明、registry 排序与别名命中、空查询切片、计数文案、完成页文案）；`node docs/design/build.mjs && node tools/check-design.mjs` → ok（36 对令牌、颜色字面量 0、字号下限 12px、`!important` 0）。
真机（`--config .mise-ui/tauri.cdp.conf.json`，删除 `ui-state.json` 后冷启动）：首启停在「检测」，显示「已检测到 mise 2026.12.4 / 独立安装」，点跳过写入 `{"schemaVersion":1,"onboardingDone":true}`，`check-desktop` 断言 `load_ui_state` 回 `onboardingDone = true`、侧栏「重新查看引导」存在，9 张截图、控制台 0 错误；`list_registry` 实测 1084 条，挑工具页显示 24 条，搜索 `python` → 2 条（`python`、`pulumi`（bins 含 `pulumi-language-python`））。

---

## ADR-0021 — 前端按「外壳 / 页面 / 功能」分层，并给渲染加错误边界

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M2 收尾时 `App.tsx` 已到 2094 行：装着 12 个组件（首启浮层、三个页面、清单抽屉、工具详情、单项与批量面板、四个状态卡片）、7 组状态类型和全部跨页副作用，`App()` 函数体约 452 行、31 个 hook 调用。它带来两个具体代价：

1. **改一个功能要读整份文件**：任何一个交互改动都会触碰 300 行以上无关代码，评审无法只看 diff；
2. **并行开发不可行**：计划中的 M3 组合页、M5 项目页都要在同一文件里加分支，多会话必然互相覆盖（本仓库已因并行改同一工作区丢过一次文档改动）。

同时发现一个独立风险：应用没有错误边界。渲染期异常在桌面壳里表现为白屏，用户看不到原因、也没有恢复入口——这比"文件太长"更接近真实用户损失。

**Decision**
1. **三层目录**：`pages/`（页面，接收 props，不取数）、`features/`（有业务含义的功能组件，如 `features/basket`、`features/install`）、`components/`（无业务语义的通用组件，如状态卡片）；跨页共享的视图类型与导航元数据放 `appTypes.ts`。
2. **外壳职责收窄**：`App.tsx` 只做四件事——取数、跨页状态编排、页面切换、抽屉/浮层挂载。页面不再被外壳持有内部状态。
3. **加错误边界**（`ErrorBoundary.tsx`）：渲染期异常降级为卡片，提供「重新加载」与「复制诊断信息」，异常只写本机控制台，不上报（沿用 ADR-0011 的网络约束）。命令失败仍由各页面自己的错误态处理，不被边界吞掉。
4. **仍然不引入路由与状态库**：页面是 3–6 个静态视图，`View` 联合 + 分支足够；跨页状态只有一组，拆页后每个页面持有 2–4 个 `useState`，引 zustand/redux 是净增依赖。
5. **多会话并行的操作约定落到 `docs/notes/PARALLEL-WORK.md`**：工作树、独占文件、共享注册点、端口与 identifier 隔离、写入类验证排队、文档单写者。

**Consequences**
- 新增页面/功能的落点有明确答案，PR diff 可以只含自己的目录 + 4 处注册点。
- 外壳仍然 ~520 行（跨页状态编排），没有进一步抽 `useAppState` hook：那是为了好看而加的一层间接，等真的出现第二个消费方再抽。
- 错误边界只接住渲染期异常；异步命令的错误仍走各页面的错误态，两套机制并存但边界清晰（渲染 vs 数据）。
- 目录分层是约定不是强制：新增文件放错目录不会被 CI 拦住，靠 review。

**Alternatives**
- 只拆 `pages/` 不拆 `features/`：`App.tsx` 仍会剩下清单抽屉与安装面板（约 700 行），冲突面只减一半；拒绝。
- 引入 react-router：为 3 个静态视图引入路由依赖与 URL 语义，桌面壳里没有收益；拒绝。
- 引入 zustand 统一跨页状态：拆页后剩余状态耦合很低，属于为架构而架构；拒绝。
- 只加错误边界不做拆分：风险降低但并行度不变，而并行是本次改动的目标之一；拒绝。

**Evidence**
2026-12-08：`App.tsx` 2094 → 519 行；新增 `pages/{Overview,Tools,Diagnostics}Page.tsx`、`features/{onboarding,tools,basket,install}/`、`components/StateCards.tsx`、`appTypes.ts`、`ErrorBoundary.tsx`；`pnpm --filter @mise-ui/desktop build`（tsc + vite）通过，`pnpm test:ui` 52 项全绿，`node tools/check-design.mjs` → design check ok；`node docs/design/build.mjs` 重新生成样式指南（新增 `.actions` 组件类）。标记、类名与 `data-*` 钩子按原样搬移，`check-desktop` 在两种配置下各跑一遍均 ok（默认 identifier 8 张截图；`verify-m3` 隔离 identifier + vite 1431 则 9 张截图，含首启）。

---

## ADR-0022 — 安装方式给「结论 + 证据链」，证据冲突时降级为 unknown

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M1 的 `parse::install_method_from` 只有两段判断：路径里出现 `winget` / `scoop` / `homebrew` / `cellar` 就认包管理器，否则看 `self_update_available`，两者都没有就是 `unknown`。界面据此显示「独立安装」或「不确定」，但用户看不到**为什么**——同一个结论可能来自路径，也可能来自自更新标志。而 ADR-0006 要求「更新按安装方式分派」，分派错就会给出跑不通的命令（WinGet 安装的 mise 上执行 `mise self-update`）。M4-01 的验收是「有证据链」，本质是要求结论可复核、不可猜。

同时确认了一个事实：mise `2026.12.4` 的 `doctor --json` **没有**安装方式字段（顶层键为 `activated` / `aqua` / `build_info` / `config_files` / `dirs` / `env_files` / `env_vars` / `ignored_config_files` / `paths` / `plugins` / `self_update_available` / `settings` / `shell` / `shims_on_path` / `toolset` / `version` / `warnings`）。因此「doctor 字段」这条证据当前必然缺失，界面必须如实说明「没有这个字段」，而不是假装读过。

**Decision**
1. 新增 `crates/mise-core/src/install_method.rs`：纯函数 `detect(binary_path, doctor_method, self_update_available)` → `InstallMethodReport { kind, evidence }`；证据三类（`path` / `doctor` / `selfUpdate`），每条带具体观察值。
2. 判定保守：候选（路径命中的包管理器 ∪ doctor 字段）必须唯一才定案。两个包管理器目录同时命中、路径与 doctor 不一致、包管理器路径与 `self_update_available = true` 矛盾，三种情况一律 `unknown` 并写明冲突原因。无包管理器证据且自更新可用 → `standalone`；其余 `unknown`。**不猜命令**。
3. 只读、不查包管理器：不执行 `winget list` / `scoop list` / `brew list`（`ARCHITECTURE.md` 里的「优先级 3」）。那要起额外进程，结果同样可能过期；本次把「能解释」放在「更多证据」之前，包管理器查询留到 M4-03 真需要时再加。
4. 单一事实源：`parse::install_method_from` 改为委托 `install_method::detect(...).kind`（签名不变），`MiseInfo.install_method` 与 `detect_install_method` 命令不会再出现两个结论。
5. 命令层新增 `detect_install_method`，而不是给 `MiseInfo` 加字段：证据链只属于诊断页且会随重新检测变化，独立命令让界面能只刷证据。代价是进页面多跑一次 `mise doctor --json`（本机 ~0.37s，只读、不联网）。
6. 文案分层：核心层只陈述「观察到什么」，界面标签与摘要（`EVIDENCE_KIND_LABEL` / `evidenceSummary`）放 `viewModel.ts`，沿用 ADR-0017「核心层不承担文案」。证据用 `details` 默认折叠，与 doctor 告警全文同一交互；未新增 CSS。

**Consequences**
- 结论可复核：用户能看出结论凭哪条路径、哪个标志；`unknown` 时也说得清缺什么。
- `unknown` 会比 M1 多：`winget` 目录 + `self_update_available = true` 这种自相矛盾的机器从「WinGet」变成「不确定」。这是刻意的——冲突时宁可不下结论。
- 每次进诊断页多一个 mise 进程（~0.37s）；不缓存，避免装完更新后仍显示旧结论。
- `doctor_method` 入参当前恒为 `None`；等 mise 提供该字段时只认 `/install_method`，界面不用改。
- M4-03 可直接消费 `kind`：`standalone` + 自更新可用才显示 `mise self-update`，其余按包管理器分派，`unknown` 只给手动说明。

**Alternatives**
- 给 `MiseInfo` 加 `installEvidence` 字段：一次 doctor 调用就够，但把诊断证据塞进每次启动都读的主模型，`detect_mise` 的契约会变重；拒绝。
- 用 `winget list --id jdx.mise` / `scoop list` / `brew list` 交叉验证：证据更强，但要起额外进程且要求各自 CLI 在 PATH；本次不做，留待 M4-03。
- 冲突时按「路径优先」定案（M1 的行为）：会让矛盾的机器得到一个确定但可能错的命令；拒绝。
- 把证据文案写在 Rust：与 ADR-0017 冲突，且前端无法按来源分组；拒绝（Rust 只陈述观察事实）。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 77 单测（新增 16 项：WinGet Packages/Links、Scoop apps/shims、Homebrew 三个前缀、官方目录 + 自更新、证据不足、路径冲突、路径与自更新冲突、doctor 字段命中/矛盾/不可识别、反斜杠与大小写、三类证据齐全、枚举映射、doctor 字段只认约定名）+ 10 夹具；`cargo test -p mise-core --test live -- --ignored` → 4 项全绿（新增 1 项：真实环境 `kind` 与 `MiseInfo.install_method` 一致，本机输出 `Standalone` + 3 条证据）；`pnpm test:ui` → 56 项全绿（新增 4 项：证据标签、摘要计数、`unknown` 不猜命令、空证据）；`pnpm --filter @mise-ui/desktop build`、`node tools/check-design.mjs` 通过。真机（`--config .mise-ui/tauri.cdp.conf.json`，identifier `dev.miseui.app.verify-m4`，vite 1432 / CDP 9326）：`check-desktop` ok（9 张截图，控制台 0 错误）；一次性脚本断言诊断页证据块默认折叠、展开后 3 条证据分别带真实可执行文件路径与 `self_update_available = true`。全程只读，`E:\workspace\Env\Mise\config\config.toml` sha256 前后一致（`dae38f13…7dcce`）。

---

## ADR-0023 — 项目扫描只读且保守：两个文件、一个优先级、四态差异

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M5-01 要实现「识别项目根的 `mise.toml` / `.tool-versions`，展示项目请求 vs 当前激活」。ADR-0007 已把项目页限定为只读，ADR-0013 允许复制建议命令，但落地前有四件具体的事没有答案：

1. **从哪个目录开始**：用户在界面里可能输入项目根，也可能输入它的子目录；不向上找就得让用户自己认路，向上找又可能一路扫到盘根。
2. **两个文件谁是事实**：同一目录下 `mise.toml` 与 `.tool-versions` 可以同时存在且写不同的版本，界面必须只呈现一个结论。
3. **配置里的值不都是字符串**：`node = "24"` 最常见，但也有 `python = ["3.12", "3.13"]`、`ruby = 3`、`java = { version = "17", postinstall = "..." }`。用正则硬抠会把「读不懂」误报成「没有要求」。
4. **离线无法判断的情况太多**：`latest` / `lts` 这类别名、`java = "17"` 而本机激活的是 `temurin-17`（发行版前缀）——把它们塞进「已满足 / 有差异 / 未安装」中的任何一个都是在撒谎。

**Decision**
- **向上查找有上限**：从界面传入的目录（若是文件则取其父目录）向上查找第一个含 `mise.toml` 或 `.tool-versions` 的目录，最多 16 层，找到即停。找不到就返回 `None`，界面说明「没找到」，**不猜项目根**。
- **优先级：`mise.toml` 优先于 `.tool-versions`**（与 mise 自身的配置优先级一致）。两个文件都列出的工具以 `mise.toml` 为准，`.tool-versions` 只补充未出现的工具；来源文件与优先级都写在界面上。
- **不引入 TOML 依赖**：只解析 `[tools]` 段里的 `工具 = "版本"`，以及内联表里的 `version = "..."`。其余形式（数组、整数、布尔、没有 `version` 的内联表、点号分段键、`.tool-versions` 一行多版本）**保留原值并标 `unknown` + 原因**，不丢弃、不执行、不求值。宁可说「读不懂」，也不假装读懂了。
- **四态差异**：`satisfied`（请求的版本就是当前激活的版本）/ `mismatch`（已装但未激活，或激活的是别的版本）/ `missing`（本机没有该工具，或只有配置记录未下载）/ `unknown`（离线无法判断：别名、发行版对不上、值不可解析）。每条差异都带 `reason` 短码与已装版本列表，中文文案在前端。
- **版本满足判定是「数字段前缀 + 发行版相等」**：`24` 满足 `24.21.0`，`2` 不满足 `24.21.0`（按数字段比较，不做字符串前缀）。同数字核心但发行版不同 → `unknown`，绝不判为已满足（沿用 ADR-0017 的保守规则）。
- **快照由命令层传入**：`scan_project(path, tools)` 与 `preflight_basket(basket, tools)` 同构，核心层只读这两个配置文件，不调用任何 mise 子命令、不联网、不写文件。结论只对传入的 `mise ls` 快照成立，界面写明「刷新请先重新检测」。
- **命令只可复制**：`mise use <tool>@<version>` 由核心层生成，界面只提供「复制命令」，并固定说明「复制不等于执行 / 需在项目根目录执行 / 这是项目级写入，不改全局配置」（ADR-0013）。已满足与不可解析的项不出现命令。
- **路径由用户输入**：v0.1 不引入 `@tauri-apps/plugin-dialog`，保持零新依赖；系统目录选择器留到有需要时再评估。

**Consequences**
- 两个文件冲突时用户看到的是一个明确结论，而不是两份互相矛盾的列表；代价是想看 `.tool-versions` 里被覆盖的值只能自己打开文件。
- `unknown` 会成为常态（`latest`、无发行版的 `java`、数组形式的多版本）：这是刻意的诚实，界面必须解释原因，否则会被当成 bug。
- 手写解析器只覆盖最常见的写法；遇到新写法时是「标 unknown」而不是「解析错误」，升级成本低，但需要补测试而不是放宽规则。
- 判定依赖传入快照；用户刚在终端装过工具时需要先「重新检测」，这条写在页面上。
- 零写入意味着这一页不需要新的权限模型，也不需要备份或确认流程。

**Alternatives**
- 引入 `toml` crate 做完整解析：能读懂更多写法，但仍旧要自己决定「多版本 / 别名 / 发行版」的语义，收益不抵依赖成本；拒绝（也是本次「零新依赖」的一部分）。
- 只认 `mise.toml`、忽略 `.tool-versions`：老项目会显示「没有配置」，等于告诉用户没有要求；拒绝。
- 两个文件都列、让用户自己判断：界面出现两套事实，与「看清差异」的目的相反；拒绝。
- 别名与无发行版请求按字符串相等处理：会把 `latest` 说成「未安装」、把 `17` 说成「已满足」，都是错误结论；拒绝。
- 核心层自己去跑 `mise ls`：把「只读扫描」变成「每次扫描都调命令」，且界面已有快照；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 82 单测（新增 21 项 `project`：向上查找含文件路径、只有 `.tool-versions`、两者共存时 `mise.toml` 优先、`.tool-versions` 空行与注释、数组/整数/无 version 内联表标 unknown 且保留原值、四态各一例、别名与发行版不一致判 unknown、前缀满足、汇总计数）+ 10 夹具全绿；`pnpm test:ui` → 64 项全绿（新增 12 项项目文案）。真机（WebView2 + CDP，identifier `dev.miseui.app.verify-m5`，vite 1433）：夹具项目（`node = "24"`、`java = "17"`、`gradle = "8.10.2"`、`python = ["3.12","3.13"]` + `.tool-versions` 的 `maven 3.9.16`／`node 22.5.0`）→ 共 5 项、已满足 2 · 未安装 1 · 不确定 2；`node` 只出现一次且请求为 `24`（优先级生效）、`java` 判 `unknown`（发行版对不上）、`gradle` 判 `missing`、`python` 判 `unknown` 且展示原值；建议命令只出现 `java` 与 `gradle`，可信点击「复制命令」后剪贴板内容为 `mise use gradle@8.10.2`；没有配置的目录显示「没有找到项目配置」而不是编一个根。扫描前后 `mise` 全局 `config.toml` 的 sha256 未变。

---

## ADR-0024 — 推荐组合是数据 + 校验，不是页面里的数组

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M3 要按分类浏览推荐组合。最容易走的错路是把组合写成页面里的 TSX 数组或 Rust 常量：改一个工具就要改代码、无法用数据回归、也无法解释「这个组合为什么有这些项」。同时组合要校验「工具/版本是否存在」，但 `mise ls-remote` 会联网（ADR-0011：网络请求必须由用户显式触发），而分类列表必须能离线打开。

第三个坑是发行版：清单的 spec 由 `preflight::spec` 拼成 `tool@edition-version`（ADR-0016），若组合里只写 `edition` 不写 `version`，拼出来是 `java@temurin-latest`——不是合法目标。

**Decision**
1. **组合是数据**：`crates/mise-core/src/presets.json`，用 `include_str!` 编译期内嵌；Rust 只提供模型、校验与转换，界面不硬编码任何组合内容。
2. **模型**：`Preset { id, name, category, summary, items }`；`PresetItem { tool, version?, edition? }`。`version` 缺省表示交给 mise 解析 latest（与 M2-06 首启加入的清单项同义）。
3. **`edition` 必须伴随 `version`**：校验把它当错误报出来，而不是在执行时才发现命令非法。
4. **分类是开放集合**：未知分类归入 `other`，不解析失败、不丢数据；筛选条只列 `全部/Web/Java/Python/Rust`，`other` 在「全部」里仍可见。
5. **校验分两层，且如实说明**：结构/格式校验（重复 id、空组合、空工具名、版本含空白、发行版缺版本、组合内重复项）永远离线执行；**工具存在性**只在调用方提供 registry 快照时校验（`validate(catalog, Some(known))`），否则界面必须说「未校验」。**版本存在性不在 M3-01 校验**，由加入清单后的预检暴露（ADR-0017）。
6. **组合 → 清单只做转换**：`to_basket_items` 产出 `sources: ["preset:<id>"]`，不做去重与合并；合并规则唯一实现在 M3-04，避免出现第二套判重。

**Consequences**
- 内置组合的增删改需要发版（v0.1 可接受）；换来可测试与可审计。
- 「校验」是尽力而为：离线时只保证结构正确，界面文案必须写清边界，不能暗示「已确认可用」。
- 分类若将来增加（例如 Go、Node），只需改 `presets.json` 与筛选条常量，核心层代码不动。
- `to_basket_items` 与 M3-04 的合并函数必须保持职责分离，否则清单去重会出现两处实现。

**Alternatives**
- 组合写成 Rust 常量或 TSX 数组：改数据要动代码、无法数据驱动测试；拒绝。
- 运行时读安装目录下的外部 JSON：多一条资源与错误路径，v0.1 无收益；拒绝。
- M3-01 就校验版本存在性：需要 `ls-remote` 联网，违反 ADR-0011 且让分类页依赖网络；拒绝。
- 允许只写发行版（版本取 latest）：会生成非法 spec，把错误推迟到执行阶段；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 73 单测（新增 12 项组合用例：内置数据合法且 id 唯一、四个计划分类齐全、重复 id、空组合、空工具名、版本含空白（含归一化后合法）、发行版缺版本、重复项与不同发行版不误判、未知工具仅在提供快照时报出、来源与顺序、未知分类归 other、损坏 JSON）+ 10 夹具；`pnpm test:ui` → 59 项（新增 7 项：分类条与 other 可见性、卡片不暗示必须装完、显示标签与执行 spec 的区别、问题码文案、总说明、加入清单三种结果、校验边界措辞）；`pnpm --filter @mise-ui/desktop build` 与 `cargo check`（src-tauri）通过。

---

## ADR-0025 — 项目页：数据源按工具合并且 `mise.toml` 优先，四态里给「不确定」独立出口

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M5-01 要让用户看清「项目要求什么、本机是什么」。实现时撞上三个必须先定的规则，而 PRODUCT.md 当时只写了「扫描并展示差异」：

1. **两份配置谁赢**：仓库里 `mise.toml` 与 `.tool-versions` 常常同时存在（历史迁移的残留），同一工具可能两边都有且版本不同；
2. **四态还是三态**：`latest` / `lts` 这类别名、以及「请求没写发行版但本机装的是带发行版的同版本」，既不能说「已满足」，也不能说「有差异」——它们是**无法离线定论**；
3. **给不给命令**：项目页允许复制建议命令（ADR-0013），但如果结论本身不确定，给出 `mise use node@latest` 等于把判断权丢回给用户还伪装成建议。

**Decision**
1. **按工具合并，不是按文件二选一**：同一工具在两份文件都出现时以 `mise.toml` 为准；只在一份出现的项各自生效（否则只用 `.tool-versions` 的仓库会整份消失）。界面必须标明每项的来源文件，并说明该优先级。
2. **四态**：`satisfied`（已满足）/ `mismatch`（有差异）/ `missing`（未安装）/ `unknown`（不确定）。判定只依据本机 `mise ls` 快照，离线、不联网、不调 mise 子命令。
3. **不确定性有独立出口**：`latest`、`lts`、请求未写发行版而同版本本机是带发行版、以及无法解析的形式（数组、内联表、一行多版本）一律 `unknown`，并保留原始写法。
4. **版本满足用保守比较**：数字段前缀相等且发行版相等才算 `satisfied`；不猜语义版本顺序，不把 `19.4.5 → 19.4.7` 之外的差异算作满足（沿用 ADR-0016 / ADR-0017 的规则）。
5. **`unknown` 与 `satisfied` 都不给建议命令**：没结论就不给命令，避免把不确定包装成建议。

**Consequences**
- 用户会看到比预期多的「不确定」。这是刻意的：把别名或发行版差异说成「已满足」才是错。
- `mise.toml` 优先意味着 `.tool-versions` 里的同工具旧版本会被隐藏；来源文件与优先级必须一直可见，否则用户会以为程序漏读。
- 项目页不联网，所以 `latest` 永远无法在本机判定是否满足——这是永久的不确定性，不是待修的 bug。
- 与推荐组合的四态命名（复用/新装/升级/需确认）不同：两者语境不同（本机安装状态 vs 项目请求），刻意不强行统一术语。

**Alternatives**
- 只读 `mise.toml`、忽略 `.tool-versions`：会漏掉大量只用 asdf 文件的仓库；拒绝。
- 两份文件都展示、冲突时并列两个结论：用户无法判断该信哪个；拒绝。
- 把 `latest` 当作「已满足」：谎报，且掩盖了版本漂移；拒绝。
- 三态（满足/不满足/未安装）：会让别名与发行版差异被迫塞进「不满足」并触发无意义的「去装一下」；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 82 单测（新增 21 项：只找到 `mise.toml`、只找到 `.tool-versions`、两份共存按工具合并、无配置返回 None、空行与注释、数组/内联表/一行多版本记为 unknown、四态各一例、深度上限）；`pnpm test:ui` → 64 项（新增 12 项：四态文案与汇总、复制说明强调项目级而非全局、已满足与不确定不给命令）；真机（隔离 identifier，vite 1433 / CDP 9327）：夹具项目共 5 项 → 已满足 2、未安装 1、不确定 2，`node` 只出现一行（`mise.toml` 的 24 覆盖 `.tool-versions` 的 22.5.0），可信点击复制后剪贴板为 `mise use gradle@8.10.2`，夹具文件与全局 `config.toml` 的 sha256 前后一致。

---

## ADR-0026 — 交付决策：NSIS 优先、免费签名、操作历史用 SQLite、英文文档进 MVP

**Date:** 2026-12-08
**Status:** Accepted（第 2 条中「并行申请 SignPath」的部分由 **ADR-0033** 取代；其余仍有效）

**Context**
M4-05、M5-03、M5-04 之前一直卡在四个未定项上（ADR 末尾「待决」表里挂了很久）。不定这些，任务无法给出可验证的验收，也无法决定要不要加依赖。产品负责人 2026-12-08 给出方向：包格式「MSI 可以，exe 也行，哪个好用用哪个」、签名「用免费的」、操作历史「用 SQLite」、英文文档「MVP 前补」。

**Decision**
1. **包格式：NSIS（`.exe`）为 v0.1 默认，MSI 作为可选项后置**。理由：Tauri 2 的 NSIS 目标不需要 WiX 工具链、支持按用户安装（不需要管理员提权）、产物体积更小；MSI 的价值在企业批量分发与组策略，v0.1 没有这个场景。`bundle.targets` 先设 `["nsis"]`，等真有企业诉求再加 `msi`。
2. **签名：先自签名跑通链路，同时申请 SignPath（开源项目免费）**。必须写清一件事实：**免费的受信任证书不存在**——自签名会让 SmartScreen 继续警告，它只解决「更新包能被验签、能验证回滚」这条工程链路。因此：
   - M5-03 的验收改为两条：① 自签名下「签名 → 发布 → 更新验签 → 回滚」四步可复现；② 文档明确告知用户首次运行会遇到 SmartScreen 提示，并给出校验方式（哈希/签名指纹）。
   - ~~SignPath Foundation 申请作为并行事务推进；拿到后只换签名证书，流程不变。~~ 该条已由 **ADR-0033** 取代：v0.1 不申请任何证书，拦截作为已知问题接受。
3. **操作历史：SQLite**（`rusqlite`，`bundled` 特性，避免依赖系统 sqlite）。放弃 JSON 的理由：历史是追加写 + 区间查询（「上周装了什么」「某次失败的原因」），JSON 全量重写在大文件下会退化成 O(n) 且写坏就全丢。表结构最小化：`events(id, at, kind, tool, version, edition, scope, outcome, exit_code, message)`；只记应用自己发起的动作，不记录 mise 的其它使用。
   - 新增依赖属于「新增依赖」义务：要同时更新 `CONTRIBUTING.md` / `README.md` 的构建说明。
   - 数据库放应用数据目录（与 `basket.json` 同级），损坏时的语义与 ADR-0012 一致：报错、不静默重建、不阻塞只读页面。
4. **英文文档进 MVP**：`README.en.md` + `CONTRIBUTING.en.md` 摘要，与 M5-04 Beta 包同批交付；不要求逐篇翻译 STATUS/DECISIONS（它们是维护者文档）。

**Consequences**
- M5-03 / M5-04 / M4-05 从「阻塞」变为可开工；M4-05 需要先加一个 SQLite 依赖与迁移入口。
- 自签名意味着 v0.1 的公开下载仍会被 SmartScreen 拦一次；这是已知且被接受的代价，不能在任何文案里暗示「已消除警告」。
- SQLite 引入后，`basket.json` 与 `ui-state.json` 保持原样不动——不为了统一存储去做无收益的迁移。
- 只有 NSIS 目标，Linux/macOS 的打包方式留给 M5-02 单独决定（不在本 ADR 范围）。

**Alternatives**
- MSI 优先：企业友好，但要 WiX、要提权、体积更大；v0.1 无收益，拒绝。
- 暂不签名：省事，但更新验签链路无法验证，M5-03 会变成「写了代码没验证」；拒绝。
- 操作历史用 JSON 追加行（JSONL）：实现简单，但查询要全量扫描、并发与损坏处理都要自己写；拒绝。
- 英文文档推迟到 beta 后：公开项目的第一印象成本高于翻译成本；拒绝。

**Evidence**
决策来源：产品负责人 2026-12-08 的明确指示（包格式 / 签名 / 存储 / 文档时机四项）。本 ADR 只记录决策与后果，实际实现与验证落在 M4-05 / M5-03 / M5-04 的验收里。

---

## ADR-0027 — shell 集成诊断只解释不修：四态 + 证据链，绝不写 profile

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M4-04 的验收是「`activate` / `shims` / 未激活可解释；不静默改 profile」。落地前有三件事没有答案：

1. **`MiseInfo` 的两个布尔不够用**：`activated` / `shims_on_path` 在 `parse::info` 里缺省为 `false`，把「doctor 没报告这个字段」伪装成「观察到未激活」，于是 `Neither`（真的找不到命令）与 `Unknown`（信息不足）无法区分。
2. **ShimsOnly 与 Neither 的后果不同**：shims 在 PATH 时 mise 装的工具通常能用（由 shims 转发）；两者都没有时命令直接找不到。原界面只显示「Shims 模式 / 未激活」，没解释这意味着什么。
3. **写 profile 的边界**：`mise activate` 的输出要落到 `.bashrc` / `.zshrc` / `config.fish` / `Microsoft.PowerShell_profile.ps1`，位置随 shell 与平台变化，写错会污染用户环境，且仓库硬约束禁止静默修改用户配置。

同时确认：`doctor --json` 的 `paths` 是完整 PATH 快照，`dirs.shims` 给出 shims 目录，两者可以互相核对，不需要起额外进程（ADR-0022 的「不查包管理器」同理）。

**Decision**
1. 新增 `crates/mise-core/src/shell_integration.rs`：`ShellFacts { shell_name, activated: Option<bool>, shims_on_path: Option<bool>, shims_dir, paths }` → `ShellIntegrationReport { shell, mode, evidence }`。纯函数 `detect` 可完全离线单测，`detect_from_doctor` 只读 doctor JSON；`activated` / `shims_on_path` **缺失必须是 `None`**，不用 `false` 冒充观察值。
2. **四态判定顺序固定**：`activated = true` → `Activated`；`false` + shims 在 PATH → `ShimsOnly`；`false` + shims 不在 PATH → `Neither`；其余（`activated` 缺失、shims 状态无法确定、两者矛盾）→ `Unknown`。
3. **证据四类**（`ShellEvidenceKind`）：`Activated` / `ShimsOnPath` / `ShimsPath` / `ShellName`。不复用 `install_method::Evidence`：那套 `kind`（`path` / `doctor` / `selfUpdate`）是安装方式语义，硬套会让 `activated` 落进 `doctor`，界面无法按来源分组。结构仍是「来源 + 观察值」（ADR-0022 的写法）。
4. **`shims_on_path` 与 `paths` 互相核对**：字段与 PATH 快照矛盾时给 `Unknown` 并写明冲突；字段缺失但 `paths` 命中 shims 目录时按「在 PATH」处理（观察到的证据优先于缺失字段）。冲突只影响依赖 shims 的结论——`Activated` 由 `activated` 独立支撑，不因 shims 矛盾降级。
5. **只解释不修**：不调用 `mise activate`，不写任何 profile，不提供「帮我改」按钮。手动修复说明是纯文本（目标 profile + 追加命令），由用户自己确认后执行；文案放 `viewModel.ts`（ADR-0017 的文案分层）。
6. 命令层新增 `detect_shell_integration`（读一次 `mise doctor --json`，只读、不联网），不改 `MiseInfo` 契约：结论会随重新检测变化，独立命令让界面只刷这一块。
7. 界面在诊断页用 `details` 折叠证据与修复说明，复用 `card` / `kv` / `pill` / `mono` / `notes` / `warning-details` / `actions`，**未新增 CSS**。

**Consequences**
- 「没观察到」不再显示成「未激活」；`Unknown` 会比 M1 多，这是刻意的——缺字段时不猜。
- 进诊断页多一个 doctor 进程（与 M4-01 同级，本机约 0.4s）；不缓存，避免改完 profile 还看旧结论。
- 应用不验证 profile 是否改对，只能「重新读取状态」；这符合「不静默改配置」的边界，代价是多一步手工。
- **`doctor.activated` 反映的是运行 mise 的那个进程环境**：本机经 pnpm（mise 的 shim）启动应用时，环境里带 `__MISE_DIFF`，doctor 报 `activated = true`；直接运行同一个 exe 则报 `false`（`shims_on_path` 两种情况下都是 `true`）。两种观察都真实，所以界面写明「结论来自 mise doctor 对本应用进程环境的观察，你自己的终端可能不同」；判断用户终端是否激活仍需用户自己核对。
- `ShellMode` 与证据都是可序列化的字符串枚举，M4-05 的操作历史可直接记录。

**Alternatives**
- 复用 `install_method::Evidence` / `EvidenceKind`：语义不合，界面无法分组；拒绝。
- 只用 `MiseInfo.activated`，`false` 就说「未激活」：区分不了 `ShimsOnly` 与 `Neither`，而后者才是真的坏；拒绝。
- 提供「一键写入 profile」：违反硬约束（静默改用户配置），且无法确认 shell、无法回滚；拒绝。
- 用 `where node` / `mise which` 验证命令能否解析：会起额外进程，且只反映当前进程的 PATH；本次不做。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 125 单测（新增 15 项 `shell_integration`：activated 优先、shims-only、两者都无、shell 字段缺失、`(unknown)`、activated 字段缺失、shims 字段缺失、字段缺失但 paths 命中、Windows 反斜杠/大小写/尾斜杠、字段与 paths 矛盾、矛盾不影响 activated、四类证据齐全、枚举文案、doctor JSON 形状、空 paths）+ 10 夹具；`pnpm test:ui` → 82 项全绿（新增 7 项 shell 文案）；`pnpm --filter @mise-ui/desktop build`、`cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml`、`node tools/check-design.mjs`、`node tools/check-docs.mjs` 通过。

真机（WebView2 + CDP，identifier `dev.miseui.app.verify-m4shell`，vite 1432 / CDP 9326，深色）用两种启动方式覆盖了两态：
- 经 `pnpm exec tauri dev`（pnpm 是 mise 的 shim，环境里带 `__MISE_DIFF`）→ doctor `activated = true`、`shims_on_path = true`、shell `(unknown)` → `activated`；`check-desktop` ok（10 图）；一次性脚本断言证据块默认折叠、展开后 4 条（activate / shims 字段 / paths 第 42 项 / shell 名）、修复段为「已生效，无需修改 shell profile」且 0 条命令、0 个可点击入口。
- 直接运行同一份 `target\debug\mise-ui.exe`（bash 环境无 `__MISE_DIFF`）→ `activated = false`、`shims_on_path = true` → `shimsOnly`；`check-desktop` ok（9 图）；脚本断言 4 条证据、修复段给出 `Microsoft.PowerShell_profile.ps1` 的 `mise activate pwsh` 文本、0 个可点击入口。
两次 `E:\workspace\Env\Mise\config\config.toml` 的 sha256 前后一致（`dae38f13…7dcce`），全程只读。

## ADR-0028 — 桌面壳硬化：CSP 最小可用策略、原生焦点陷阱、窄窗口断点

**Date:** 2026-12-08
**Status:** Accepted

**Context**
`docs/STATUS.md` 的跨切面缺口里挂着三条（CSP 为 `null`、抽屉没有焦点陷阱、`body` 最小宽度 960px）。它们不属于任何里程碑，但都会在其他功能之前变成返工成本：CSP 一旦在引入外部资源后才补，就会被迫放宽；焦点与窄窗口越晚做，要改的组件越多。三件事的具体约束：

1. **CSP**：应用只用 Tauri IPC（`withGlobalTauri: false`），不加载远程脚本/样式/字体，图片只有本地与 `data:`。真正的未知只有一处——Tauri v2 的 IPC 在 WebView2 上到底走什么 URL。凭记忆写 `connect-src` 会把 IPC 悄悄降级到 `postMessage` 回退路径（只打一条 console.warn，不会让断言变红）。
2. **焦点**：三个浮层（清单抽屉、工具详情、首启引导）只有 Escape 与点击遮罩关闭；`aria` 只到 `role="dialog"` + `aria-modal`。Tab 可以把焦点走到背景，读屏也没有可读描述。
3. **窄窗口**：`body { min-width: 960px }` + 窗口 `minWidth: 1024`，用户在 900 宽的窗口里只会看到横向裁切。

**Decision**

### 1. CSP（写入 `apps/desktop/src-tauri/tauri.conf.json` 的 `app.security.csp`）

```text
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
```

逐条理由：

| 指令 | 取值 | 为什么 |
| --- | --- | --- |
| `default-src` | `'self'` | 兜底。所有资源（脚本、样式、字体、图片）都来自打包产物里的相对路径。 |
| `script-src` | `'self'` | 只有 `/assets/index-*.js` 一个外链模块。`dist/index.html` 里那段「首帧前写 `data-theme`」的内联脚本由 Tauri 在**构建期**算 sha256 并追加到这条指令（`tauri-codegen` 的 `inject_script_hashes`），所以不需要 `'unsafe-inline'`。 |
| `style-src` | `'self'` | 只有 `/assets/index-*.css` 一个外链样式；不注入 `<style>`，样式表里也没有 `url()` 外链。 |
| `style-src-attr` | `'unsafe-inline'` | **唯一放宽项**：批量安装进度条用 React 内联 `style` 写宽度百分比（`BatchPanelView.tsx` 的 `<span style={{ width }}>`）。放在 `style-src-attr` 而不是 `style-src`，是为了只放开「元素上的样式属性」，仍然禁止注入 `<style>` 块与远程样式表；样式注入不构成脚本执行面。 |
| `img-src` | `'self' data:` | favicon 与图标走同源；`data:` 留给后续可能的占位图/内联图标。 |
| `font-src` | `'self'` | 只用系统字体栈，没有 `@font-face`；留着是为了将来放本地字体时不至于连 `default-src` 一起放宽。 |
| `connect-src` | `ipc: http://ipc.localhost` | **实测得出**，不是记忆：Tauri 的 `convertFileSrc(cmd, 'ipc')` 在 Windows 上返回 `http://ipc.localhost/<cmd>`（`tauri-2.13.0/scripts/core.js` 里 `osName === 'windows' ? ${protocolScheme}://${protocol}... `），其余平台是 `ipc://localhost`；`ipc:` 覆盖后者。缺这条不会报错，只会让 IPC 静默回退到 `postMessage`，所以必须显式写。 |
| `object-src` | `'none'` | 应用里没有任何 `<object>`/`<embed>`；关掉历史插件面。 |
| `base-uri` | `'self'` | 防止注入的 `<base>` 改掉相对路径解析目标。 |
| `form-action` | `'none'` | 没有表单提交（搜索框在本地过滤，不发请求）。 |
| `frame-ancestors` | `'none'` | 桌面窗口不该被嵌入；配合 `aria-modal` 之外的「不可被第三方内嵌」保障。 |

- `dangerousDisableAssetCspModification` 保持默认（`false`）：一旦设为 `true`，内联脚本的 sha256 不会再被注入，`script-src 'self'` 会立刻打掉主题脚本，首帧会闪白/闪黑。这条「不要改成 true」是 ADR 的一部分，不是建议。
- 不引入 `remoteIp`/`devUrl` 相关例外：dev 模式（`devUrl`）由 Vite 提供页面，Tauri 不注入 CSP，因此**CSP 只在打包产物上生效**，验证必须走 `tauri build --no-bundle` + 运行 exe，不能拿 `tauri dev` 的结论冒充。

### 2. 焦点陷阱与 aria（`apps/desktop/src/focus.ts`，零依赖）

- **不引入 `focus-trap-react`**：需要的行为只有三件（移入、循环、还原），用原生 `<dialog>` 会改结构，用依赖会为一屏加一个包。
- **`useDialogFocus(panelRef, { active, onEscape, resetKey })`**：
  - 打开时记录 `document.activeElement`，把焦点放到面板本身（面板 `tabIndex={-1}`）——先让读屏播报标题，而不是直接落在「统一安装」这种有副作用的按钮上；
  - `keydown` 捕获阶段处理 `Tab`/`Shift+Tab`：焦点在最后一个可聚焦元素上继续 Tab → 回到第一个；不在面板内 → 拉回第一个；
  - `Escape` 由该 hook 统一分发到各组件的 `onClose`（工具详情此前没有 Escape，本次补齐；App 里原来为清单抽屉单独挂的 window 监听已删除，避免双份语义）；
  - 关闭时移除 inert 并把焦点还原到触发按钮（触发按钮已被卸载时跳过）。
- **背景不可聚焦用 `inert`，不用 `aria-hidden`**：`inert` 同时阻止指针、Tab 与可访问性树，`aria-hidden` 只隐藏读屏但仍可 Tab 进去，还需要额外兜代码。实现上把「面板祖先链之外的同级节点」逐个标记 inert——这样嵌在 `.card` 里的工具详情不会把自己的容器冻住（如果只写 `.main` 一个祖先，抽屉会跟着一起失效）。
- **aria 补齐**：三个面板都有 `aria-labelledby` 指向面板标题、`aria-describedby` 指向副标题/导语（新增 `basketSub` / `batchSub` / `toolSub` / `onbLead`），关闭按钮全部有 `aria-label`（「关闭安装清单」「关闭工具详情」「关闭引导」）。首启换步骤时 `resetKey` 变化会把焦点放回面板，读屏会重播新标题。
- **不动 CDP 钩子**：`data-basket-*`、`data-onb-*`、`data-install-panel`、`data-batch-panel` 与 `.btn` / `.drawer` / `.overlay` 类名一个都没改；`inert` 只加在背景节点上，且程序化 `.click()` 不受影响（`check-desktop.mjs` 全程用可信/程序化点击，实测未变红）。

### 3. 窄窗口

- 去掉 `body { min-width: 960px }`；窗口 `minWidth` 1024 → **900**、`minHeight` 680 → **640**（不改这两个数，用户根本拖不到 900）。
- 断点只加在已有的两个媒体查询里（`styles.css`，页面骨架层，符合「页面级样式只允许在 `styles.css` 的骨架部分」）：
  - `≤1100px`：侧栏 200px、统计卡 2 列、键值表 1 列（原有）；
  - `≤900px`：侧栏 176px；顶栏 `height: auto` + 换行（阶段标记、清单、重新检测不再互相挤压）；页面头改为纵向；内容区左右内边距收到 `--space-4`；`.card-head` 允许换行且其中的 `.search`/`.input` 占满一行。
- **表格不挤压**：`.table-wrap` 已有 `overflow-x: auto`，`.tools-table` 的 `min-width: 880px` 保持不变——窄窗口下横向滚动，而不是把 7 列压成不可读。
- 全部用现有令牌（`--space-*`、`--topbar-height`），没有新增颜色/字号；没有新增 CSS 文件，故不需要新组件类。

**Consequences**
- CSP 是「白名单已经关到最小」的状态：往后要加远程资源（字体、图片、更新检查的端点）必须先改 ADR 再改配置，不能顺手加 `https:`。`connect-src` 只有 IPC，若将来前端直接 `fetch` 远端（现在没有，全部走 Rust 命令）会立刻被拦——这是期望的行为。
- IPC 一旦真有 CSP 违规会**静默降级**成 `postMessage`（只 warn），所以验证不能只看「有没有红色错误」，还要确认没有那条 warn；这一点写进 `docs/notes/shell-hardening.md`。
- `style-src-attr 'unsafe-inline'` 是唯一的放宽，且只覆盖元素样式属性；如果以后要去掉，得先把进度条宽度改成 CSS 变量+`<progress>`，属于可选优化，不影响安全基线。
- 焦点陷阱按「面板祖先链之外全部 inert」实现，代价是打开浮层期间背景的 hover 样式也不响应（预期行为）；列表页的滚动条仍可滚（inert 不锁滚动），这属于后续 enhancment，不在本次范围。
- 窄窗口下侧栏最窄 176px，`nav-item` 文字仍为 13px；再窄（<900）不在支持范围，由窗口 `minWidth` 兜住。

**Alternatives**
- CSP 里直接写 `connect-src 'self' ipc: http://ipc.localhost https:`：省事，但等于放开了任意 HTTPS 外联；拒绝。
- `script-src 'self' 'unsafe-inline'`：会同时放过注入的内联脚本，而 Tauri 已经能在构建期给内联脚本算 hash；拒绝。
- `style-src 'self' 'unsafe-inline'`（而不是 `style-src-attr`）：范围更大，且没必要；拒绝。
- 用 `focus-trap-react` / Radix Dialog：一行搞定，但为一个浮层引入依赖，且要重写现有结构；拒绝（与 ADR-0021「零新依赖」一致）。
- 用 `aria-hidden` 代替 `inert`：读屏能隐藏但 Tab 仍可进入背景，需要再写一套兜底；拒绝。
- 把浮层 portal 到 `document.body` 再 inert 整个 `.app`：更"标准"，但会改变现有 DOM 层级（`check-desktop` 的 `.content` 读取、CSS 层叠都要复验）；本次用「祖先链之外 inert」达到同样效果，改动面最小。
- 窄窗口下把侧栏收成图标条：需要新增图标资产与 tooltip，超出本次范围；先收窄，图标化留给托盘/导航改版。

**Evidence**
见 `docs/notes/shell-hardening.md`：CSP 在生产资源路径（`tauri build --no-bundle` 产物 + WebView2）实测，含 `connect-src` 缺失时的 warn 对照；焦点/aria 的键盘走查与 CDP 断言；900×700 与 1280×800 截图核对项。

## ADR-0029 — mise 自身的安装/更新：先探测再给命令，执行前后都重新检测

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M4-02（安装引导）与 M4-03（按方式更新）要解决的是「怎么把 mise 装上、怎么把它升上去」。ADR-0006 定了分派表，ADR-0022 给了 `kind` 证据链，但落地前有四件事没有答案：

1. **命令可能根本跑不通**：分派表写着 `winget upgrade --id jdx.mise -e`，可 `winget` 未必在 PATH（精简系统、非交互环境、PATH 被裁剪）。给一条跑不通的命令比不给更糟：用户会以为是产品坏了。
2. **`unknown` 怎么办**：ADR-0006 说「只给手动说明」，但没说界面长什么样，也没说会不会顺手给一条「猜的」命令。
3. **安装完成 ≠ 装好了**：WinGet 装完会把 `Links` 目录写进**用户 PATH 注册表**，当前进程的环境变量不会刷新。`detect_mise()` 很可能仍然返回 `MiseNotFound`。把它显示成「安装失败」是撒谎，显示成「安装成功」同样是撒谎。
4. **调试覆盖变量会误导**：`MISE_UI_MISE_BIN` 生效时检测根本不看 PATH，安装/更新完成后本进程依然可能显示「未检测到」。文案必须解释，否则会被当成 bug。

**Decision**
1. **先探测，再给命令**：新增 `lifecycle::Probe`（`mise` / `winget` / `scoop` / `brew` 在 PATH 的绝对路径）。计划里的 `available` 由探测结果决定；探测不到就降级为 `strategy = manual`，`display = ""`（**空就是不给命令**），`blocked_reason` 写明原因，`manual_note` 指向官方文档。界面只给「复制命令」与文档链接，**不给执行按钮**。
2. **分派表严格按 ADR-0006**：`standalone` + `self_update_available` → `mise self-update`；`winget` → `winget upgrade --id jdx.mise -e`；`scoop` → `scoop update mise`；`homebrew` → `brew upgrade mise`；`unknown`（以及 `standalone` 但不可自更新）→ 手动说明，**没有命令**。参数一律数组，不拼 shell。
3. **计划必须说清四件事**：会改什么（`effects`：只动 mise，不动用户工具，不写 `config.toml`）、命令（`args` + `display`）、是否需要提权（`elevation` = `none` / `maybe` / `unknown` + 说明）、怎么回滚（`rollback`，并写明包管理器不一定能装回旧版本）。另附 `risks`（失败原因）与 `doc_url`。
4. **执行前重新探测、执行后重新检测**：`execute` 不信任计划里的路径，按程序名重新解析；解析不到直接 `InvalidArgument` 并声明「没有执行任何命令」。执行用 `stream::Runner` + `run_streaming`（复用 `taskkill /T /F` 进程树终止），可取消；取消不算失败（沿用 ADR-0019）。执行后重跑 `detect_mise()`，把 `version_before` / `version_after` / `detected` 交给界面：安装后仍检测不到就如实写「仍检测不到 mise，PATH 变更要重启应用或新开终端」。
5. **命令层不接受前端传来的命令**：`execute_lifecycle(action, platform, confirmed)` 在命令层**重新出计划**再执行，界面拿到的命令与实际执行的命令不可能分叉；`confirmed = false` 由核心层拒绝（ADR-0018 的同一原则）。
6. **安装入口只在「检测不到 mise」时出现**：首启「检测」步骤与缺失态卡片里才有；已装 mise 时诊断页只有更新卡片，没有安装按钮（ADR-0020 的同一原则）。
7. **不执行远程脚本**：Linux 的 `curl https://mise.run | sh` 只作为可复制的手动说明；macOS 同理（本版本只在 Windows 提供一键安装，且未在 macOS 验证）。`winget install --id jdx.mise -e` 是唯一会真正执行的安装命令。
8. **调试变量显式提示**：`debug_override = true` 时计划里多一条风险说明（`MISE_UI_MISE_BIN` 生效，检测不看 PATH），界面单独展示。
9. **按需探测**：计划生成与探测都由用户点击触发，不在页面加载或启动时运行；现有 `mise outdated` 只读检查保持不动。

**Consequences**
- 用户不会拿到一条本机跑不通的更新命令；代价是 `unknown` 与「包管理器不在 PATH」两种情况下界面上没有可点的执行按钮，只有文档链接。
- 安装成功后界面可能仍显示「未检测到 mise」，这是 PATH 的真实行为，文案已解释；用户需要重启应用或新开终端。
- 执行路径需要起第二个进程（包管理器），本机验证只能做到「计划 + 探测失败分支」；真机不执行 `self-update` / `winget upgrade`，见 `docs/notes/m4-lifecycle2.md`。
- `#[tauri::command(async)]` 让执行走线程池，`cancel_lifecycle` 才能在执行期间被处理（同步命令会占住主线程，取消永远排在后面）。
- 更新只动 mise 自身：工具升级仍在安装清单里走预检 + 计划，两条路径不会互相覆盖。

**Alternatives**
- 只按 `kind` 给命令、不做探测：实现最短，但会在没有 `winget` 的机器上给出一条必然失败的命令；拒绝。
- 探测失败时仍然展示命令、只把按钮置灰：用户会复制去跑，等于把「跑不通」外包给用户；拒绝（空字符串是更强的信号）。
- 安装后强制刷新进程 PATH：Windows 上需要重新读注册表并重建环境，副作用不可控，且会掩盖「新终端才生效」这一事实；拒绝。
- 用一条长命令 + 事件推送做流式日志：更新输出通常只有几行，收益不抵复杂度；沿用「结果 + 输出尾部」（M4-05 的操作历史会保留完整记录字段）。
- 让前端把计划里的命令传回命令层执行：省一次探测，但界面可以构造任意命令；拒绝。

**Evidence**
2026-12-08：`cargo test -p mise-core` → 131 单测（新增 21 项 `lifecycle`：WinGet 安装的数组参数与 PATH/UAC 说明、Windows 无 winget 时不给命令、macOS/Linux/未知平台只给手动说明、`standalone` + 自更新 → `self-update`、不可自更新不提供、`winget`/`scoop`/`homebrew` 分派、包管理器缺失降级手动、`unknown` 不给命令、每个计划都有影响/回滚/风险、调试变量提示、未确认被拒、手动计划被拒、程序消失后拒绝且「没有执行任何命令」、不可执行桩回传 Io 错误、PATH 探测命中与落空、平台解析不猜、共享枚举映射）+ 10 夹具；`pnpm test:ui` → 83 项（新增 8 项生命周期文案：策略标题、可用性说明、权限与 PATH、无命令不给复制、安装后仍缺失、版本变化/未变化、取消不算失败、调试变量提示）；`cargo check`（src-tauri）与 `pnpm --filter @mise-ui/desktop build` 通过。

## ADR-0030 — 操作历史：SQLite 单库、损坏不重建、导出 Markdown

**Date:** 2026-12-08
**Status:** Accepted

**Context**
ADR-0026 已决定操作历史用 SQLite（`rusqlite` + `bundled`），但没有定表结构、损坏语义、时间格式，以及「导出」到底导出什么。M4-05 落地时这四项必须写死，否则「历史」会变成第二个无法解释的存储：损坏后静默重建、导出 sqlite 文件给用户、时间格式各写一套。

**Decision**
1. **位置与所有权**：库文件 `<app_data_dir>/history.sqlite3`，与 `basket.json` / `ui-state.json` 同级；路径由命令层从 Tauri `app_data_dir()` 取得后传给核心层，核心层不猜目录。
2. **表结构（schema_version = 1）**：
   ```sql
   CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE events (
     id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL,
     tool TEXT, version TEXT, edition TEXT, scope TEXT,
     outcome TEXT, exit_code INTEGER, message TEXT
   );
   ```
   `meta.schema_version` 记录版本。版本不符或表结构读不出来时**直接报错**；迁移入口留空但存在版本判断，将来升版必须显式写迁移，不允许「顺手 `CREATE TABLE IF NOT EXISTS` 一把」。
3. **写什么、谁写**：只记录**应用自己发起**的动作，不读取/导入 mise 的其它使用，不联网、不上报。写入点在命令层（`apps/desktop/src-tauri/src/lib.rs`）而不是核心层，避免核心层依赖 Tauri 事件：
   - `install_item` 返回后写一条 `kind = install`；
   - 批量执行中每个 `install://batch` 的 `finished` 事件写一条 `kind = batch`。
   `outcome` 与 `InstallStatus` 同值（`succeeded` / `failed` / `cancelled`），取消不记为失败（ADR-0019）；失败时 `message` 只留一行原因（stderr 首条非空行，最多 300 字符），成功与取消留空。历史写入失败**不影响**安装结果。
4. **损坏语义（沿用 ADR-0012）**：打开时先做**只读探查**（`PRAGMA schema_version`），再做建表；非 sqlite 文件在第一步就失败，因此不会被 `CREATE TABLE` 改写。任何打不开、版本不符、缺表缺列都返回 `Error::History` 并保留原文件；界面显示「历史不可用」与原因，停用清空/导出，**不提供「重置数据库」按钮**。
5. **时间**：不引入 `chrono` / `time`，用 `std::time::SystemTime` + 自写的 `civil_from_days` 生成 `YYYY-MM-DDTHH:MM:SSZ`。取舍是「只格式化、不解析、不转换时区」：历史只需要一种稳定格式，界面统一标注 UTC；将来若需要本地时区或区间查询再换库，届时写 ADR 并迁移 `at` 之外不改表。
6. **导出 Markdown，不导出 sqlite 文件**：
   - 用户能直接读、能贴进 issue，不需要 sqlite 客户端；
   - sqlite 文件是二进制，且删除过的行可能残留在空闲页里，导出「当前记录」的人可读文本更符合「我要提交复现信息」的用途；
   - 导出固定落在 `<app_data_dir>/history-export.md`，不弹系统对话框、不引入 dialog 插件；
   - 内容含本机工具名与版本，界面在导出前固定提示「会包含本机工具名与路径，请自行检查」。
7. **界面只显示最近 20 条**，总条数单独展示；更早的记录通过导出查看。没有自动清理/保留期，清空是用户显式动作且需二次确认。

**Consequences**
- 新增依赖（`rusqlite` bundled）意味着构建机需要 C 编译器，已在 `README.md` / `CONTRIBUTING.md` 写明；CI 的 windows runner 自带 MSVC。
- 历史是「摘要」不是「日志」：只有一行失败原因，没有完整输出；完整输出仍以当次界面与批量日志为准。
- 库损坏时用户只能备份后自行删除再重启生成，界面不代劳；这是与清单草稿一致的可解释性取舍。
- 早于 M4-03 的更新动作不会出现在历史里（当前只有两个写入点）；M4-03 落地时补第三个写入点。
- 导出文件与数据库都在应用数据目录，测试/卸载脚本需要一并清理（`dev.miseui.app.*` 目录）。

**Alternatives**
- 导出 sqlite 文件（或附带 `.sqlite3`）：用户打不开、含空闲页残留、体积大；拒绝。
- 损坏时删库重建：一次坏文件就丢掉全部历史，且掩盖 bug；拒绝（ADR-0012 已为草稿否过同一选项）。
- 引入 `chrono`：只需要一种固定格式，多一个依赖与一次缓存失效；拒绝。
- 在核心层直接推 Tauri 事件/写库：会让核心依赖宿主框架，测试也得起 Tauri；拒绝。
- 记录 mise 的全部使用（读 shell history / 日志）：超出「应用自己发起的动作」，且涉及隐私与解析成本；拒绝。

**Evidence**

## ADR-0031 — 首启的组合入口是并行次要路径：内置数据、只写清单、失败即隐藏

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M3-05 要在首启「挑选」步加「或者从推荐组合开始」。落地前有三个具体问题：

1. **组合入口会不会变成新的「必经步骤」**：M0 已签收「首启不强制、可只装一个」，ADR-0003 也把预设放在工具之后。若把组合列表放在挑选之上、或让「挑选」必须经过组合，等于推翻两条已接受决策。
2. **未装 mise 时能不能用**：组合是内嵌在 `mise-core` 的 `presets.json`（ADR-0024），`list_presets` 不依赖本机 mise；但 M2-06 的「挑选」步只在已装 mise 的「检测」分支里可达，未装用户根本走不到组合。
3. **失败怎么收场**：`list_presets` 若失败，组合区块不能把首启卡住——首启的核心仍然是挑单个工具。

**Decision**
- **入口位置**：放在挑选页主列表（registry）**之后**，用一句 muted 引导加最多 3 个组合按钮（`带入「前端 Web」（2 项）`）。registry 与组合互不依赖，任何一侧失败都不影响另一侧；不用组合也能直接「下一步」或「稍后再说」。
- **未装 mise 也有入口**：检测步骤在未装状态加一个次要按钮「先看看内置组合」，直接进入挑选页。挑选页的 registry 会如实报错（`mise was not found on PATH`），组合区块照常可用——因为它是内置数据。检测页固定说明「内置组合不依赖 mise：可以先看、先加入清单，真正安装仍需要本机有 mise」。
- **只写清单，不安装**：带入复用 M3-04 的 `addItemsToBasket`（一次归并、一次写盘），来源记 `preset:<id>` + `onboarding`；已在清单里的项跳过。带入后切到「完成」页，显示「已从「X」带入 N 项；组合只是起点，还要你在安装清单里确认安装」。**不触发预检、不打开确认面板、不执行安装**。
- **文案边界**：入口与完成页都不得出现「建议安装 / 必须 / 完成度」；按钮只说「带入 N 项」，不说「安装」。
- **失败隐藏**：`list_presets` 失败时区块整体不渲染，只留一句「推荐组合暂时读不出来；不影响挑单个工具。」；非桌面壳（浏览器预览）直接隐藏，不给假数据。

**Consequences**
- 首启有三条等价出口：挑单个工具、带入组合、直接跳过；组合不是门槛，也不会让「只看过组合」被记成装好了。
- 未装 mise 的用户能先看清可装什么、先攒清单，但安装仍然要求 mise 存在；界面不假装可以安装。
- 带入项的版本/发行版来自组合数据，之后仍可在清单与工具详情里改；组合数据本身不回写。
- 组合读取失败时用户看不到组合，但不会因此无法完成首启；代价是「为什么没有组合」只能靠那句说明。

**Alternatives**
- 把组合放到挑选页顶部、registry 折叠：等于把预设提到工具之前，违反 ADR-0003；拒绝。
- 新增独立的「组合」步骤：首启变四步，且暗示必须看组合；拒绝。
- 未装 mise 时隐藏组合入口：与「组合是内置数据」矛盾，也浪费了唯一不依赖 mise 的路径；拒绝。
- 带入后自动打开安装清单或自动预检：越权且与 ADR-0017/0020 的「计划先行、用户确认」冲突；拒绝。
- 组合失败时回退到硬编码列表：会出现两套事实；拒绝。

**Evidence**
2026-12-08：`pnpm test:ui` → 84 项全绿（新增 5 项：首启组合上限与顺序、按钮文案、入口说明、失败说明、完成页带入文案）；`pnpm --filter @mise-ui/desktop build` 通过；`node tools/check-design.mjs` / `node tools/check-docs.mjs` 通过；`cargo test -p mise-core` → 110 单测 + 10 夹具全绿（核心无改动）。
真机（WebView2 + CDP，identifier `dev.miseui.app.verify-m3onb`，vite 1438，CDP 9335）：
- 已装 mise：挑选步列出 3 个组合（`前端 Web（2 项）`、`Web 运行时（2 项）`、`Java 后端（3 项）`）；点「带入「前端 Web」」→ 完成页「已从「前端 Web」带入 2 项…」、清单 `0 → 2`，`invoke` 记录里没有任何 `install_item` / `plan_install` / `plan_batch` / `start_batch` / `preflight_basket`，也没有确认面板；
- 未装 mise（清空 PATH 后直接运行同一 `mise-ui.exe`）：检测步显示 `missing` 与「先看看内置组合」，点击后挑选页报 `mise was not found on PATH`，组合区块仍可读、仍能带入 2 项且不触发安装；

## ADR-0032 — 应用自身更新：公钥入库、检查/下载/安装三分离、端点强制 HTTPS

**Date:** 2026-12-08
**Status:** Accepted

**Context**
M5-03 要给 mise-ui 自己加更新能力。它和「用 mise 更新工具」是两条完全不同的链路：工具更新由 mise 负责，应用更新由 Tauri 的 updater 负责，后者的信任根是一对 minisign 密钥。定这条链路时要回答四个问题：公钥放哪、私钥放哪、什么时候检查、下载与安装是否一步。

**Decision**
1. **公钥进仓库，私钥永不入库**：`tauri.conf.json` 的 `plugins.updater.pubkey` 就是公钥（公开信息，随仓库分发）；私钥由 `tauri signer generate` 生成在 `.mise-ui/`（gitignored），发布时通过 `TAURI_SIGNING_PRIVATE_KEY` 环境变量传入。CI 里放 Secrets。**丢失私钥等于再也发不出可被旧版本接受的更新**，这是该机制不可逆的代价。
2. **三段分离：检查 → 下载 → 安装**。启动时不检查、不轮询；`check()` 只在用户点击时调用。`download()` 内部完成签名校验，因此"下载完成"就等于"这个包可以用"；`install()` 单独一步，由用户再确认一次。写成一个 `downloadAndInstall` 会少一次确认，也会让"验签失败"和"装上去了但不对"混在同一个按钮里。
3. **端点强制 HTTPS**：插件本身会拒绝 `http://` 端点（实测报 `The configured updater endpoint must use a secure protocol like https`）。本地端到端验证需要 `dangerousInsecureTransportProtocol: true`，该开关**只允许出现在 `.mise-ui/` 的测试覆盖配置里**，不得进入 `tauri.conf.json`。
4. **版本号是发布契约**：安装包文件名、`latest.json` 的 `version`、payload 内嵌的版本三者必须一致。实测中把"签名属于 0.1.0、端点声称 0.2.0"的载荷喂给更新器时，它**拒绝并原样报错**（`The update was signed for version 0.1.0 but the update endpoint announced version 0.2.0`）——这是防篡改检查在工作，不是 bug。

**Consequences**
- 用户永远会在"检查""下载""安装"三个节点各做一次决定，不会有后台流量与静默替换。
- 发布流程多两个不可省的动作：私钥注入、`latest.json` 生成与上传。前者丢失即断链，后者缺失即更新器 404。
- 本地验证无法覆盖真实端点：draft release 的资产需要鉴权，更新器取不到，所以 GitHub 端点的验证必须等到正式发布之后。
- 端点一旦指向 `releases/latest/download/latest.json`，**草稿发布不会生效**，这也是"草稿发布不改变用户行为"的天然保证。

**Alternatives**
- 启动时自动检查更新：一次网络请求换不来什么，却会让离线用户看到失败提示；拒绝。
- `downloadAndInstall` 一步到位：少一次确认、错误归因困难；拒绝。
- 把私钥提交进仓库（哪怕加密）：仓库一旦公开就等于泄露；拒绝。
- 只验证"能下载"，不验证签名绑定版本：会漏掉最关键的一类攻击（用旧签名配新版本号）；实测证明插件会挡住，验收里要保留这个反向用例。

**Evidence**
2026-12-08 本机端到端（本地 HTTPS-less 测试端点 + 覆盖配置，`dangerousInsecureTransportProtocol` 仅测试用）：
```text
0.1.0 应用 → 点「检查更新」→ available，显示 0.2.0 与说明
→ 点「下载」→ 载荷签名为 0.1.0 但端点称 0.2.0 → downloaded=失败
   报错原文：The update was signed for version 0.1.0 but the update endpoint announced version 0.2.0
→ 换成真正的 0.2.0 载荷（配置覆盖 version 构建，不动仓库版本）→ 点「下载」→ downloaded
   界面：0.2.0 已下载并通过签名校验；装不装由你决定。
```
**未验证**：`install()` 实际替换、失败回滚、GitHub 真实端点（draft 不可读）。三者都需要一次正式发布，已写进 `docs/notes/release-checklist-0.1.0.md` 的发布前清单。
顺带修掉一个真 bug：状态标签原来是三元链，新增 `downloaded` 后徽标显示「未检查」；已收敛为 `APP_UPDATE_LABEL` 映射并加测试锁住「每个阶段都有独立标签」。

---

## ADR-0033 — v0.1 不做受信任签名，也不申请任何证书

**Date:** 2026-12-09
**Status:** Accepted
**Supersedes:** ADR-0026 第 2 条中「同时申请 SignPath（开源项目免费）」的部分

**Context**
ADR-0026 定的是「先自签名跑通链路，同时申请 SignPath」，把受信任签名当作并行事务。M5-03 实现完成后已验到「下载并通过验签」，此时剩下的是一个取舍问题：为了消除 SmartScreen 的首次运行拦截，值不值得引入外部审批。产品负责人 2026-12-09 的判断是：拦截可以接受，用户点「更多信息 → 仍要运行」即可，不为此投入精力。

**Decision**
v0.1 只做自签名，**不申请 SignPath，也不购买商业证书**。分发的信任依据改为「哈希 + 指纹 + 可复现构建」，写进发布说明：

- 公布安装包 SHA256 与签名证书指纹，并给出 `Get-FileHash` / `Get-AuthenticodeSignature` 命令。
- SmartScreen 拦截作为已知问题保留，文案不得出现任何暗示「警告已消除」的表述。
- 发布流程不引入任何需要外部审批的环节。

**Consequences**
- v0.1 的发布不被外部审核周期阻塞；CI 不需要托管签名密钥，也不需要为 SignPath 改工作流。
- 用户首次运行必然看到拦截，需要手工选择「仍要运行」。这会降低一部分用户的安装完成率，是已接受且明确写出的代价。
- 更新链路不受影响：updater 的信任根是 minisign 密钥对，与 Authenticode 无关，换不换签名都不改变验签逻辑。
- 将来若要受信任分发，需要重开决策（SignPath 或购买证书）；届时只替换签名证书，流程不变。

**Alternatives**
- 等 SignPath 批准再发：审核以周计且不保证通过，会把 M5-03 的 install/回滚验证与 M5-05 无限期挂起；拒绝。
- 购买 OV/EV 证书：每年数千元且有企业资质与硬件令牌门槛，对 v0.1 的收益不抵成本；拒绝。
- 完全不签名：省事，但「签名 → 发布 → 验签 → 回滚」这条链路无法验证，M5-03 会退化成「写了代码没验证」；拒绝（沿用 ADR-0026 的理由）。

---

## ADR-0034 — 一键安装 mise 走 GitHub 官方 zip，WinGet 退出推荐位

**Date:** 2026-12-09
**Status:** Accepted
**Supersedes:** ADR-0026 第 2 条之外、ADR-0029 中「Windows 默认推荐 WinGet 安装」的取向（分派表本身不变）

**Context**
2026-12-09 装包试用后，产品负责人指出：WinGet 被放在推荐位，但用 WinGet 装的 mise 只能靠 `winget upgrade` 更新，`mise self-update` 不可用（ADR-0022 的分派表）；这等于给新用户选了一条后续更难维护的路。要求改成引导 GitHub 原生下载，并提供加速地址。

实现前核实的事实：

- mise 官方 Windows 产物只有 `mise-v{ver}-windows-{x64,arm64}.exe` 与 `.zip`，**没有安装器**；`.exe` 270.9 MB，`.zip` 91.8 MB，zip 内为 `mise/bin/mise.exe` + `mise/bin/mise-shim.exe`。
- GitHub Release API 的资产带 `digest: sha256:...`，可直接作为校验依据，无需自建哈希清单。
- 本机 mise 恰好装在 `%LOCALAPPDATA%\mise\bin`，是 standalone，`self_update_available = true`——说明这个目录布局就是 mise 自己的约定，装到那里等于装出了「官方形态」。

**Decision**
1. **一键安装 = 下载官方 zip + 校验 + 解压 + 加 PATH**：取 `releases/latest` → 选 `windows-{arch}.zip` → 边下边算 SHA-256 并与 `digest` 比对 → 解压出 `mise/bin/mise.exe` 与 `mise/bin/mise-shim.exe` 到 `%LOCALAPPDATA%` → 把 `%LOCALAPPDATA%\mise\bin` 追加进**用户级** PATH。
2. **绝不覆盖已有安装**：目标位置已存在 `mise.exe` 时计划直接给出拒绝原因，执行前再拦一次。
3. **只写用户级 PATH**（`HKCU\Environment`），不写系统级、不改其它环境变量；PATH 已包含时不重复追加。
4. **不执行下载物、不跑远程脚本**：只解压两个已知条目名，不按目录整体解压。
5. **拿不到官方哈希就不装**：资产缺少 `digest` 时计划阶段即失败，不降级为「不校验也装」。
6. **WinGet 退出推荐位**，但在「已装 mise 的更新」路径里保留——按安装方式分派（ADR-0022 / ADR-0029）不变，只是不再把它推给新用户。
7. **网络**：reqwest + `native-tls`（Windows 落到 schannel，无需 C 工具链）+ `system-proxy`，同时尊重 `HTTP(S)_PROXY`；失败时回传原文，不静默重试。

**Consequences**
- 新用户装完即 standalone，之后可用 `mise self-update` 自己升级；这条正是换掉 WinGet 的收益。
- 下载量 91.8 MB（zip）而非 270.9 MB（exe），但仍远大于 WinGet 的增量，计划里必须显示体积与进度。
- 新增依赖 `reqwest` / `sha2` / `hex` / `zip` / `winreg`，已写入 CONTRIBUTING 的构建前置说明。
- 无网或被墙时一键安装会失败；首启仍保留「复制命令」与「稍后」两条路，不因下载失败而卡死。
- 该能力**仅 Windows**：Linux/macOS 只编译纯逻辑，IO 入口返回「暂不支持」。
- PATH 改动需要新终端才生效；应用内必须说明，不能显示成「装好了就能用」。

**Alternatives**
- 继续推荐 WinGet：由包管理器负责升级，但用户无法 `mise self-update`，且 WinGet 包版本可能落后；被本次反馈否决。
- 下载 270.9 MB 的 `.exe` 而非 zip：少一个 `zip` 依赖，但下载量三倍；拒绝。
- 让用户自己下载后拖进应用：多一步且无法校验；拒绝。
- 用 mise 官方安装脚本：Windows 没有官方脚本（`mise.run` 是 Unix），且「下载并执行远程脚本」违反硬约束；拒绝。
- 装到 `Program Files`：需要提权，与「不默认提权」冲突；拒绝。

**Evidence**
2026-12-09 本机实测（经 `127.0.0.1:7897` 代理）：下载 `mise-v2026.12.5-windows-x64.zip` 91.8 MB 用时 22.5 s，SHA-256 与 GitHub `digest` 一致（`57e7f70b…b63d6e`）；解压得到 `mise/bin/mise.exe` 270.9 MB，与 `%LOCALAPPDATA%\mise\bin\mise.exe` 现有安装的体积一致。

---

## ADR-0035 — 页面只留「做什么」，解释进 `?` 提示

**Date:** 2026-12-09
**Status:** Accepted

**Context**
2026-12-09 装包试用后，产品负责人的判断是：功能描述与免责说明占据了用户视线，每一步操作后面都跟着一段解释，「看着很累」；新用户不知道该先做什么。当时的量化证据：文案层 `viewModel.ts` 1317 行、217 个完整句子；首启「未装 mise」状态堆了 2 段解释 + 1 条免责 + 原始报错 + 一个完整的生命周期面板；全仓库没有悬浮提示机制，只有 3 处原生 `title`。

**Decision**
1. **页面正文只承担「做什么」**：一个页面/一步操作里的可见文案，只保留当前决策需要的信息——状态、目标、体积、下一步按钮。原因、边界、免责、实现细节一律移出正文。
2. **解释走 `?` 提示**：新增 `Hint` 组件（`?` 圆钮 + 气泡），悬停与键盘聚焦都能出，用 `aria-describedby` 关联，读屏可读。可见性由 CSS `:hover` / `:focus-within` 控制，不引入 JS 状态与浮层库。
3. **首启「未装 mise」只给三个选择**：一键安装 / 复制命令自己装 / 稍后再说。删除「本应用不代理 mise」这类关系说明、删除原始检测报错、删除整个生命周期面板（体积、回滚、提权等进提示）。
4. **首启「已装 mise」只给一行状态 + 主按钮**：版本号与「挑工具」；安装方式与可执行文件进提示。
5. **不删除信息，只改变层级**：所有被移出正文的内容必须出现在某个提示或详情里，不能凭空消失。

**Consequences**
- 首屏信息量显著下降，新用户第一眼只有一个主操作；代价是深层信息需要一次悬停或聚焦才能看到。
- 提示依赖悬停，触屏与纯键盘用户的路径是「聚焦」，因此按钮必须是可聚焦元素（用 `<button>` 而非 `<span>`）。
- 后续页面（概览/工具/清单/诊断）按同一规则继续收敛（M6-04），不新增一次性写法。
- 文案的分层责任落在 `viewModel.ts`：正文文案与提示文案分开命名，便于审查「哪句还留在正文里」。

**Alternatives**
- 保留正文解释、只做视觉压缩（更小字号/更浅颜色）：信息量不变，仍是阅读负担；拒绝。
- 折叠面板（`<details>`）承载解释：需要点击展开，比悬停多一步，且展开后仍占布局；只在命令块这类「需要复制」的场景使用；拒绝作为通用方案。
- 引入浮层库（Radix/Floating UI）：定位与无障碍更完善，但为单个提示引入依赖，与 ADR-0021 的「零新依赖」冲突；拒绝，用绝对定位 + `:focus-within` 覆盖当前需求。
- 完全删掉解释：会让「为什么不是 WinGet」「为什么装到 LOCALAPPDATA」这类必要判断失去依据；拒绝（第 5 条）。

**Evidence**
2026-12-09：`Hint` 组件与 `.hint` 样式落地，`node tools/check-design.mjs` 通过（颜色字面量 0、字号下限 12px、`!important` 0）；`pnpm test:ui` 108 项通过（新增 `formatBytes` 与首启引导句两条断言）；`pnpm --filter @mise-ui/desktop build` 通过。首启「未装」状态从 2 段解释 + 免责 + 原始报错 + 生命周期面板，收敛为一句引导 + 三个按钮。

---

## ADR-0036 — 工具页常驻「安装新工具」区块

**Date:** 2026-12-09
**Status:** Accepted

**Context**
`listRegistry` 全仓只在 `OnboardingPick.tsx` 调用一次，工具页的数据源是 `mise ls --json`（只含已安装）。首启关闭后，用户想装一个本机没有的工具无路可走；「重新查看引导」回到检测步，路径也过长。这直接违反产品原则 1「工具优先」与验收标准 3「可以只安装一个工具」。

**Decision**
工具页改为两个区块：**安装新工具**（`mise registry`，不联网）与**本机已安装**（`mise ls`）。导航名保持「工具」，不新增页面；registry 列表抽成 `RegistryPicker`，与首启挑选步共用同一实现（不得复制第二份）。加入清单的版本仍为「未指定」，由 mise 解析最新版。

**Consequences**
- 页面结构变化，M0 冻结的「页面结构」被本次改版触及，因此需要本 ADR；导航五项不变。
- registry 有上千条，必须保留 `REGISTRY_LIMIT` 分页与「共 N 个」计数，否则首屏渲染会卡。
- 首启与工具页共用组件后，任一处改搜索逻辑都会同时影响另一处；这是刻意的，避免两套行为漂移。
- 已激活的行不再提供「加入清单」（预检必为复用，属零收益操作）。

**Alternatives**
- 新增独立「安装」页面：违反 M0 冻结的导航五项；拒绝。
- 允许重开首启并直达挑选步：多一层浮层、且把常驻任务塞进一次性引导；拒绝。
- 工具页只放一个搜索框、不做列表：与下方已装表格混淆，用户分不清搜的是「已装」还是「可装」；拒绝。

**Evidence**
2026-12-09：`RegistryPicker` 落地，首启与工具页共用；`pnpm test:ui` 114 项通过（新增 `registryMatchReason` / `registryMatchNote` 断言）；`node tools/check-design.mjs` 通过。

---

## ADR-0037 — 清单项「改版本」用原子替换，编辑仍在工具详情

**Date:** 2026-12-09
**Status:** Accepted

**Context**
清单判重键是 `tool + version + edition`（`basketKey`）。清单项一旦加入，版本与发行版就无法修改：抽屉内不做编辑（PRODUCT 明确禁止第二套版本选择逻辑），而未安装工具又进不了工具详情。首启加入的 `python@latest` 因此永远选不了发行版，预检恒为「需确认」。

**Decision**
1. 清单项提供「改版本」入口，打开**同一个** `ToolDetailDrawer`（未安装工具也支持，`versions` 为空时只显示可安装版本）。
2. 新增纯函数 `replaceItem(basket, oldKey, next)`：先按旧键移除、再按新规格加入，**强制保留**原 `scope`，来源取并集。禁止用 `addItem` 改版本（会叠加成两项）。
3. 抽屉内仍然不做版本/发行版编辑。

**Consequences**
- 清单与详情之间多一次跳转；换来「只有一套版本选择逻辑」，不会出现两处规则不一致。
- `replaceItem` 是纯函数，可直接用 `node:test` 覆盖「替换后只剩一项且 scope 不丢」。
- 未安装工具能打开详情，顺带解决「从 registry 直接选版本」的路径。

**Alternatives**
- 抽屉内联版本选择：两套逻辑、两处校验；拒绝。
- 直接 `addItem`：产生重复项，用户会看到同一工具两个版本同时待装；拒绝。
- 只允许移除后重新加入：多两步，且丢失原范围与来源；拒绝。

**Evidence**
2026-12-09：`replaceItem` 与两条单测（原子替换、旧键缺失时退化为新增）；`pnpm test:ui` 114 项通过。

---

## ADR-0038 — 抽屉内主操作收敛为一个，单项安装降为次操作

**Date:** 2026-12-09
**Status:** Accepted

**Context**
清单抽屉里每个清单项一个 `.btn.sm.primary`「安装这一项」，底部再一个 `.btn.primary`「统一安装 · N 项」。N=4 时同屏 5 个主色按钮，用户无法判断「该装一项还是统一装」，违反 DESIGN-SYSTEM §6「主操作每屏最多一个」。

**Decision**
抽屉内唯一的 `.btn.primary` 是底部「统一安装 · N 项」。项内「安装这一项」改为 `.btn.sm`（次操作）并改文案「只装这一项」，**功能不变**。单项计划展开时（确认安装）禁用底部主操作，避免两个可点的主色按钮同屏。

**Consequences**
- 单项安装的视觉权重下降，可能被部分用户忽略；用「只装这一项」的文案与项内位置补偿。
- 需确认项在顶部风险条前置，用户点主操作前先看到风险数量。
- 执行逻辑零改动，`check-design` 不受影响（无颜色字面量与字号变更）。

**Alternatives**
- 移除单项安装：破坏 M2-04 已验收能力；拒绝。
- 保持现状：违反设计系统硬规则；拒绝。

**Evidence**
2026-12-09：`BasketDrawer` 项内按钮降级，风险条与撤销条落地；`node tools/check-design.mjs` 通过；`pnpm test:ui` 114 项通过。

---

## ADR-0039 — 安装与已安装分页；清单只承载安装，激活走计划确认

**Date:** 2026-12-09
**Status:** Accepted

**Context**
2026-12-09 试用反馈三条：① registry 行上「加入清单」与「选版本」意图不清——用户不知道前者等于最新版，也不知道后者能选发行版和历史版本；② 已安装工具挤在安装页的表格里，同名工具的多版本不分组；③ 已安装但未激活的版本仍能「加入清单」，而这类项预检恒为「复用」，进清单只会稀释汇总——清单是批量安装用的，不是激活工具用的。

**Decision**
1. **拆成两页**：导航从 5 项变 6 项——概览 / **安装** / **已安装** / 推荐组合 / 项目 / 诊断。「安装」只做 registry 挑选，「已安装」只做本机版本管理。M0 冻结的导航结构由产品负责人本次反馈正式修改。
2. **安装页的默认动作是最新版**：每行标「最新版」，动作为「装这一个」（直接出计划）与「加入清单」（只记录）；「选版本」是例外路径，用于指定版本或发行版。
3. **已安装页按工具名分组**：同名工具的不同版本在同一组，组内激活的排最前；每行最多一个动作——`当前全局默认` / `设为全局默认` / `安装此版本`。
4. **已安装版本不再进清单**：已安装页与工具详情的已安装区块都不提供「加入清单」。切换全局默认走「计划 → 确认 → 执行」的同一条路径（`mise use --global`），与单项安装共用 `PlanDialog`。
5. **列表不展示最新版本号**：`mise registry --json` 没有版本字段，逐行解析要一次网络请求（本机实测 `mise latest` 约 1.5s），24 行不可接受。列表只标「最新版」，具体版本号在「选版本」里加载后可见。

**Consequences**
- 导航多一项；`check-desktop.mjs` 中针对旧工具表与「加入清单」的断言失效，需在 M7-10 重写（脚本不在 CI，`pnpm check` 不受影响）。
- 清单语义收窄为「待安装项」，预检里的「复用」只可能来自推荐组合或手选版本，不再是用户主动制造的常态。
- 「装这一个」默认写全局配置，计划弹层必须显示写入目标，不能静默。
- 列表缺版本号是可见的取舍；若后续要补，需新增批量解析命令并做缓存，不是纯前端能解决的。

**Alternatives**
- 同页两个 tab（安装 / 已安装）：不满足「已安装要单独页面」的诉求，且 tab 会隐藏当前状态；拒绝。
- 列表逐行查最新版：每个工具一次网络请求，首屏要几十秒；拒绝。
- 把「激活」做成清单里的一个动作：清单同时承载安装与激活，预检与汇总会再次失真；拒绝。
- 保留「加入清单」但隐藏已激活行：未激活的已安装版本仍会产生零收益项；拒绝。

**Evidence**
2026-12-09 真机（CDP 只读探针）：导航 6 项、已安装页 7 组 8 行且无「加入清单」按钮、安装页 24 行均有「最新版」徽标；「装这一个」与「设为全局默认」都能打开计划弹层并取消，未执行任何写入。

---

## ADR-0040 — 安装页用分类入口，不用标签栏；组合模板与工具分类分开

**Date:** 2026-12-09
**Status:** Accepted

**Context**
`mise registry` 在本机返回 1084 个工具，安装页此前按字母序平铺前 24 条，首屏是 `1password`、`aapt2` 这类冷门项——用户知道名字时能搜，不知道名字时没有出口。2026-12-09 反馈要求「安装新工具时有个分类」，并给了 JetBrains Toolbox 的分类条截图；随后明确「不能照抄」。中途试过两种形态都被否：等宽标签栏（观感是照搬）、吸顶分组标题（滚动时像列表卡住）。

**Decision**
1. **精选目录**：在 `viewModel.ts` 维护 `TOOL_CATALOG`，覆盖 80 个常用工具，分五类——**语言 / 工具链 / 实用工具 / 数据 / 基础设施**。顺序按「装一个项目时的决策顺序」，不按字母、不按软件品类平铺；命名刻意短于常见分类条。
2. **分类是入口，不是筛选器**：安装页首屏是五张 `.catalog-card`，每张列分类名、工具数与 3 个代表工具；点进去才展开该类完整清单。不做标签栏、不做吸顶标题、不做下拉筛选。
3. **搜索始终跨全量 registry**：分类只在浏览时生效；搜索不受分类限制，另有「浏览全部」按字母序分页列出全部 1084 个工具。分类是入口，不是白名单。
4. **「推荐组合」改名「组合模板」**：它的职责是「一次配置多个工具」的模板，不是「推荐装什么」；工具分类由安装页承担，两者不再混用一个词。

**Consequences**
- `TOOL_CATALOG` 需要随 registry 演进维护；目录里不存在的工具会被 `catalogGroups` 跳过，不补造条目。
- 装一个已知工具多了一步（点分类再点安装）；知道名字的用户直接用搜索，这一步只发生在「逛」的场景。
- 组合模板页仍是表格形态，与安装页/已安装页的卡片语言不一致；若后续要统一，需单独重做（不在本 ADR 范围）。
- `check-desktop.mjs` 里针对旧 registry 平铺列表的断言需要补分类入口（脚本不在 CI，M7-10 一并处理）。

**Alternatives**
- 等宽标签栏（Toolbox 形态）：观感是照搬；且分类在这里不是筛选，标签栏的「选中态」会误导用户以为列表被过滤。拒绝。
- 吸顶分组标题：滚动时标题停在顶部、内容继续滚，用户以为列表卡住。拒绝。
- 下拉筛选分类：发现性差，要展开才知道有哪些分类；且仍是「筛选」语义。拒绝。
- 纯搜索、不做分类：不知道装什么时没有出口，也无法体现 mise 对常见工具的组织。拒绝。
- 把分类塞进「推荐组合」页：组合是「多个工具一起装」，与「浏览单个工具」是两件事，混在一起会让两者都说不清。拒绝。

**Evidence**
2026-12-09 真机（CDP）：安装页首屏 5 张分类卡（语言 21 / 工具链 14 / 实用工具 23 / 数据 7 / 基础设施 15），点「数据」进入 7 条清单并可返回；搜索 `pulumi`（不在精选目录）命中 1 条；「浏览全部」列出 1084 个中的前 40 个并可加载更多。浅色与深色截图均已核对。

---

## 待决（尚未接受）

| 议题 | 选项 | 推荐 |
| --- | --- | --- |
| 产品/仓库名 | `mise-ui` / 其他 | 先查 GitHub 与商标，再定；代码内部暂用 `mise-ui` |
| 更新通道分级 | 只 stable / stable+beta 双通道 | v0.1.1 前定；双通道要两套 endpoint 与两套 latest.json |

包格式、代码签名方案、操作历史存储、英文文档时机已在 **ADR-0026** 决定，不再挂在这里。

## ADR-0041 — 网络配置用进程环境变量注入，镜像按工具能力分档
**Date:** 2026-12-09
**Status:** Accepted

**Context**
国内网络下有两类失败：mise 本体下载（GitHub API + Release 资产）与工具下载（mise 子进程）。后者的可替换点因工具而异——node / go / rust 有 mise 原生的镜像变量，python 只能改写 GitHub 前缀，java 没有任何镜像变量。用户要求「可配置全局代理」与「提供国内镜像」，同时明确「不同工具可选择的镜像不一样，不能增加负担」。

约束来自既有决策：不静默修改用户配置（ADR-0012 / ADR-0018）；写入类操作先给计划；镜像不能降低校验强度。

**Decision**
1. **三层模型**：① 全局代理（跟随环境 / 不使用 / 自定义）；② 全局下载源（直连 / 国内镜像）；③ 按工具覆盖（只对**有镜像机制**的工具出现，默认跟随全局）。不做「每个工具一个镜像页」，也不把镜像选择塞进安装向导。
2. **只注入环境变量，不写 mise 配置**。所有 `mise` 子进程统一经 `binary::run` / `stream::Runner::spawn` 注入；变量只用 mise 2026.12.4 实测支持的：`MISE_NODE_MIRROR_URL`、`MISE_GO_DOWNLOAD_MIRROR`、`MISE_URL_REPLACEMENTS`、`RUSTUP_DIST_SERVER`、`RUSTUP_UPDATE_ROOT`。代价是只影响本应用发起的安装，终端里的 mise 不受影响——界面必须写明。
3. **镜像只改「从哪下载」，不关校验**：mise 仍校验 checksum；mise 本体仍校验 SHA-256。
4. **mise 本体优先官方 CDN**：`mise.jdx.dev/VERSION` → `SHASUMS256.txt` → `v{ver}/mise-v{ver}-windows-{arch}.zip`，完全绕开 GitHub；失败再回退 GitHub Release。两条通道都返回官方校验和，回退不降低安全性。
5. **第三方 GitHub 加速默认关闭**。前缀由用户显式填写（示例 `https://gh-proxy.com/`），界面标注「第三方，内容不经验证」。填写后 GitHub 资产统一走该前缀，此时不再单独把 Python 指向 npmmirror——两条规则会命中同一个 URL，而 mise 只取第一条，顺序在 JSON 序列化后没有保证。
6. **失败现场给一键修复**，不要求用户先理解设置：下载失败的错误旁边给「启用国内镜像并重试」与「网络设置」。前者落盘 `source.mode = mirror` 后重试原操作。
7. **代理只支持 `http://` / `https://`**。本应用自己的下载器（reqwest）未开 socks 特性，允许填写 `socks5://` 只会得到「测试通过、下载失败」。

**Consequences**
- 配置存在应用数据目录的 `network.json`，与 mise 的 `~/.config/mise/config.toml` 分离；卸载应用不会留下对 mise 的隐式影响。
- 用户若已在 mise 配置里写了镜像，本应用的环境变量会覆盖同名设置（环境变量优先级高于配置文件）。这是有意的：设置页显示的就是实际生效值；但**不会**改写那些文件。
- 「国内镜像」对 Java 无效，界面如实标「仅代理」；这是上游没有可替换地址，不是实现遗漏。
- 探测是并发 + 每个地址 6s 超时，最坏等待约 6s；探测只读 1 字节，不下载完整产物。
- 新增命令 4 条（get / preview / save / probe），Tauri 命令总数 28 → 32。

**Alternatives**
- 直接写 `~/.config/mise/config.toml`：能让终端也生效，但会改用户配置、与项目级配置产生优先级纠缠，且难以撤销。拒绝。
- 一个「国内镜像」总开关覆盖全部工具：java 没有镜像机制，开关会对它撒谎。拒绝。
- 在安装向导里先让用户选镜像：多数用户在失败之前不知道自己要选什么；把决策提前等于增加负担。拒绝。
- 用系统代理设置代替应用内配置：应用无法可靠读取 Windows 的 PAC/WinINET 配置，且用户可能只想让 mise 走代理。拒绝。

**Evidence**
2026-12-09 本机 mise 2026.12.4 实测：`MISE_NODE_MIRROR_URL` / `MISE_GO_DOWNLOAD_MIRROR` / `MISE_URL_REPLACEMENTS` 均能被 `mise settings get` 读到；冷缓存 + 坏代理（`HTTPS_PROXY=http://127.0.0.1:1`）下 `mise ls-remote node` 立即失败，证明 mise 遵守代理变量。镜像可达性：npmmirror node 302→CDN、阿里云 Go 200、npmmirror python-build-standalone 302→CDN 且资产可读、中科大 rust-static 200。官方 CDN：`VERSION` 返回 `2026.12.5`，`SHASUMS256.txt` 与 zip 均 200；`cdn_release_exposes_version_and_checksum` 走真实网络通过。`cargo test -p mise-core` 185 项通过（含网络模块 17 项）。

## ADR-0042 — 卸载与配置移除分成两步，版本级与工具级默认不同
**Date:** 2026-12-09
**Status:** Accepted

**Context**
用户反馈「能安装工具，却不能删除工具」。mise 的两个命令语义不同：`mise uninstall` 只删已安装文件，不改配置；`mise unuse` 只删配置请求，并顺带清理不再被引用的安装。只做前者，配置仍声明时工具会以「未安装」留在列表里，下次安装又回来；只做后者，手动安装（没有配置来源）的版本不会被清理。项目配置也不该由本应用改写。

**Decision**
1. **入口按层级分开**：
   - 已安装卡片只显示**当前生效的一个版本**（默认 → 已安装 → 配置声明的那个）。多版本不在卡片里铺开——一张卡变成版本表格后，扫一眼说不出结论，「管理版本」也被架空。
   - **工具级**卸载在卡片脚：「卸载 / 卸载全部」，删的是整个工具；多版本时等于全部版本。
   - **版本级**删除在工具详情的「已安装版本」里：未生效的「设为默认」，已安装的可「删除」。
   - **当前生效的版本不提供删除**（按钮禁用 + 说明）：删掉正在用的版本等于让工具立刻失效。要删它先切换默认；要移除工具用卡片脚。没有安装记录的版本不显示删除。
2. **计划先行 + 显式确认**：弹层写清命令、将删除的安装目录、是否包含当前默认版本；执行前重新取 `mise ls` 快照并重算计划，不信任界面上的旧路径。
3. **配置移除是可选项，默认值按意图区分**：
   - 版本级：默认**不勾**（其他版本可能还要用同一工具的配置请求）；不勾时明确写「会以未安装留在列表里，下次安装会重新下载」。
   - 工具级：若全局配置声明了它，默认**勾选**（用户意图是「删掉这个工具」）。
4. **`unuse` 按配置里的原始请求匹配**：版本级用 `requested_version`（`22` / `latest` / 完整版本号），不能用解析后的安装版本；工具级用 `mise unuse --global <tool>` 删掉该工具的全部请求。
5. **顺序固定**：先 `uninstall`，成功后才 `unuse`。第一步失败时改配置会让「安装」与「请求」同时半完成，更难恢复。
6. **只改全局 `config.toml`**：来源是项目配置或 `config.override.toml` 时只提示「仍请求它」，不给移除选项——`mise unuse --global` 不会改这两个文件。
7. **删除交给 mise**：安装路径只用于展示，应用不自己删目录，避免与 mise 的数据模型（stubs、cache、共享安装）不一致。

6. **版本管理里的删除不立刻刷新全局快照**：卸载成功后只更新抽屉内的本地列表，关闭抽屉时才让外壳重读 `mise ls`。立刻重读会让整页进入 loading，抽屉与结果面板一起卸载，用户看不到结果。
7. **嵌套面板的键盘交给栈**：抽屉上再开卸载弹层或计划弹层时，`focus.ts` 用面板栈裁决，只有最上层响应 Escape / Tab。逐个调用点传「上层是否打开」会漏（清单抽屉 + 计划弹层也是同样的组合）。

**Consequences**
- 卸载后不会记录到操作历史（`history.rs` 目前只收安装与批量）；要补需要新的历史事件类型。
- 只支持移除**全局**配置；项目配置需要在项目中自行处理。
- 手动安装的版本没有配置步骤，卸载后直接从列表消失。
- 卸载是阻塞命令，没有实时日志；输出尾部在结果面板里展示。
- 只有单版本且生效的工具，版本管理里没有可删项；要移除它只能用卡片脚的「卸载」。这是有意的——版本级删除不承担「移除工具」的职责。

**Alternatives**
- 只做 `mise uninstall`：用户会发现「删了还在」，再回来问。拒绝。
- 只做 `mise unuse`：手动安装的版本残留，且会改动配置却不在界面说明。拒绝。
- 应用自己删除安装目录：绕过 mise 的共享安装与 stub 管理，容易留下不一致状态。拒绝。
- 在版本行直接执行、不弹计划：破坏性操作不符合 ADR-0018。拒绝。

**Evidence**
2026-12-09 真机（CDP）：安装 `jq@1.8.2`（无配置来源）→ 版本行卸载 → 计划只含 `mise uninstall jq@1.8.2` → 确认后结果「已卸载 jq@1.8.2」，关闭弹层后卡片消失，`mise ls jq` 为空。`java@temurin-25.0.4+101.0.LTS`（全局声明、当前默认）：计划含默认版本警告与配置勾选，勾选后出现 `mise unuse --global java@temurin-25.0.4+101.0.LTS`，取消勾选后消失。工具级「卸载全部 java」默认勾选，第二步为 `mise unuse --global java`。`cargo test -p mise-core` 卸载模块 11 项通过。

## ADR-0043 — 应用数据单一入口；mise 位置独立且默认不干预
**Date:** 2026-12-10
**Status:** Accepted

**Context**
三件事此前没有边界：本应用的清单、网络配置、历史、引导状态都直接写在 `app_data_dir()` 根下；mise 本体的安装位置写死 `%LOCALAPPDATA%`；mise 的数据目录完全没有被管理。后果有三个：升级时说不清哪些文件要保留、卸载时说不清要删什么、新用户无法在装 mise 之前指定工具安装位置。开发机就是后者：先装 mise 并手工配了 `MISE_DATA_DIR=E:/workspace/Env/Mise/data`，再装本应用——如果应用默认塞一个推荐路径，已有工具会全部「消失」。

**Decision**
1. **应用数据只有一个入口** `AppPaths`，根由 Tauri 的 `identifier`（`dev.miseui.app`）解析，三平台默认位置固定，升级不变：
   - Windows `%APPDATA%\dev.miseui.app`
   - macOS `~/Library/Application Support/dev.miseui.app`
   - Linux `~/.local/share/dev.miseui.app`
2. 根下分两类：`config/`（清单、网络、mise 位置）与 `state/`（引导状态、操作历史、历史导出）。配置可备份，状态可丢弃——分开才能对用户说清。
3. **0.1.x 的文件在启动时迁移**：只搬不删、不覆盖新位置、幂等；`history.sqlite3` 连同 `-wal` / `-shm` 一起搬，否则会丢掉未 checkpoint 的事务。
4. **mise 位置独立** `config/mise.json`，两个字段：
   - `installRoot`：一键安装的解压根（zip 内 `mise/bin/...` 解压到这里）；空 = 平台默认。
   - `dataDir`：工具与下载目录（`MISE_DATA_DIR`）；**空 = 完全不干预**，沿用 mise 自己的（含系统环境变量与 mise 配置）。
5. **只注入子进程环境变量**（`MISE_DATA_DIR`、`MISE_INSTALL_PATH`），不写 `~/.config/mise/config.toml`。边界与 ADR-0041 一致：只影响本应用发起的安装。
6. **检测优先级**：`MISE_UI_MISE_BIN`（仅调试）→ 用户指定的位置（**文件存在才命中**）→ `PATH`。配置指向已删除目录时继续找 PATH，不让整个应用报「找不到 mise」。
7. **卸载**：Windows NSIS 在卸载前用 `MessageBox` 询问是否删除 `%APPDATA%\dev.miseui.app`；Linux/macOS 没有卸载器，在设置页提供「打开目录」并在文档写明路径。**任何平台都不删 mise 本体与工具**。
8. **不提供应用内的「清空数据」按钮**：删除用户数据不可逆，交给卸载器与文件管理器更安全。

**Consequences**
- 升级不会移动或删除数据；老版本的根目录文件会自动就位，用户不会看到「清单没了」。
- 用户改了 `installRoot` 之后，检测会优先用那里的 mise，即使 PATH 里还有另一个。这是有意的：设置里写的位置就是实际用的那个。想回到 PATH 里的版本，把字段清空即可。
- `dataDir` 为空时不注入任何变量，因此系统环境变量、mise 配置、项目级设置仍按 mise 自己的优先级工作。
- 设置页在 mise 缺失时也可用——装 mise 本身就需要先配代理与位置。
- 卸载时删除数据需要用户在 NSIS 对话框里明确选「是」；默认（关闭对话框/选否）保留。
- Linux/macOS 的清理只能手动，文档给出确切路径。

**Alternatives**
- 把应用数据写进安装目录（如 `<install>\data`）：升级/重装会丢，Program Files 也不可写。拒绝。
- 用一个「数据根」同时管应用数据与 mise 数据：两者的生命周期不同（卸载应用不该带走工具），混在一起会让「删除个人配置」变成危险动作。拒绝。
- `dataDir` 默认填一个推荐路径：会覆盖已有 mise 用户的数据目录。拒绝（本机就是反例）。
- 把位置写进 mise 的 `config.toml`：能让终端也生效，但那是用户的文件，且与项目级配置产生优先级纠缠。拒绝。
- 应用内直接删除数据目录：绕过卸载器、无法确认用户意图。拒绝。

**Evidence**
2026-12-10 真机（CDP + 文件系统）：
- 迁移：启动后 `%APPDATA%\dev.miseui.app` 根下只剩 `config/` 与 `state/`；`basket.json` 内容与迁移前一致（java 一项）；`ui-state.json` / `network.json` / `history.sqlite3` 均在新位置。
- 位置：设置页显示 `dataRoot`、`config/mise.json` 路径与 mise 当前数据目录（`E:/workspace/Env/Mise/data`，来自系统环境变量）。
- 注入：保存 `dataDir` 后 `detect_mise` 的 `dataDir` 立即变为新值，`cacheDir` 仍为系统值；清空后恢复原值——证明只覆盖 data，不连带改 cache/config。
- 安装位置：`plan_mise_download({installRoot: "E:/.../probe-mise"})` 返回 `binDir=E:/.../probe-mise\mise\bin`、`alreadyInstalled=false`、`source=cdn`；相对路径被拒（「必须是绝对路径」）。
- `reveal_path`：相对路径与不存在的路径都被拒，错误文案明确。
- 核心测试：`cargo test -p mise-core --lib` 215 项（`paths` 5 项、`location` 10 项）。

## ADR-0044 — 诊断页按「结论 → 证据」分层；页面单位从数据源改成问题
**Date:** 2026-12-10
**Status:** Accepted

**Context**
诊断页的七张卡片一张对应一个数据源：`install method` / `app update` / `mise lifecycle` / `shell integration` / `mise doctor` / `mise outdated --json` / `history.sqlite3`。每张卡都自带标题、徽标、1–2 段能力说明、键值表、免责声明与一个动作，视觉权重完全相同。

后果是三个具体问题：
1. **用户读完才知道自己有没有事**。整页没有一句「现在是否正常」，`需要处理` 只存在于概览页；诊断页反而要求用户自己把七块拼起来判断。
2. **同一结论写三遍**。安装方式卡：标题「独立安装」→ 正文首句「独立安装：允许 self-update」→ 证据摘要「结论为独立安装」；shell 卡同理（标题 / 徽标 / 正文 / 证据各一次）。
3. **动作没有闭环，功能边界靠文字解释**。「应用自身更新」与「更新 mise 本身」是两件不同的事，却并排成两张标题近似的卡；「检查更新」出表格后要求用户自己去安装页，没有入口；shell 修复只给命令文本；路径是死字符串。为了防误解，每张卡都补一句「不写配置 / 不执行 / 不会自动检查」，政策说明占了正文。

**Decision**
1. **页面单位是用户问题**，不是命令或模块：需要处理 → 环境 → 更新 → 工具版本 → 操作历史。
2. **首屏先回答「有没有事」**。`需要处理` 只收确定的问题：doctor 告警，以及 shell 完全未生效（`neither`）。`shimsOnly` 能用，不算故障；探测中或失败时不猜。
3. **问题条目必须带出口**：一句结论 + 一句后果 + 一个动作；动作直接打开对应证据（`<details>.open = true` + 滚动），不是只把用户送到区块顶部。
4. **环境用事实行**：一行 = 标签 + 值 + 一句后果 + 至多一个动作。安装方式、shell、配置各一行；证据、路径、修复命令、告警原文进 `.fact-detail`（默认收起）。
5. **两个更新并列为两行**：`mise 本体` 与 `本应用`。计划与下载说明 `fact-expand` 在行下展开，标题不再出现两张近似的「更新」卡。
6. **检查结果要有去向**：工具版本检查给「去安装页升级」；mise 行给「打开目录」（复用 `reveal_path`）。
7. **只读边界收敛到一处**：面板头的 `?` 说明「不写 mise 配置、不改 shell profile；只在你点击后执行」，不再每卡复述。
8. **不新增后端能力**：只用既有命令；`AppUpdateCard` 与 `LifecycleGuide` 增加行内形态，首启仍用卡片形态。

**Consequences**
- 首屏从七张同权重卡片降到五个面板：每块只留一句后果，解释进折叠区与 `?`；用户先看到「1 项 / 环境正常」，再看证据。
- 诊断页仍然只读：唯一的写入动作是用户点击后生成计划并二次确认的 mise 更新，以及本应用的下载 / 安装。
- `.fact-*` 与 `.todo-list.is-static` 成为新的组件语义，已写入设计系统与样式指南；页面不再需要单页样式。
- 未识别的 doctor 告警仍显示原文（去掉 `mise WARN ` 日志前缀），不替 mise 猜含义；`(unknown)` 这类占位符统一显示「未报告」。
- 「重新读取状态」按钮删除：顶栏「重新检测」会让诊断页重挂载并重新读取，避免同一页两个相似动作。
- 历史表默认 5 条，`historySummaryText` 随之删除（不再有「共 N 条，显示最近 M 条」的第二套口径）。

**Alternatives**
- 保留七张卡，只压缩文案：字数不是根因，七块同权重与「结论不出现」才是；压完仍然要读完才知道有没有事。拒绝。
- 把诊断并入概览：概览回答「要处理什么」，诊断回答「依据是什么」；合并会让概览重新变成技术面板。拒绝。
- 自动执行 shell 修复或 mise 更新：越过计划确认（ADR-0018），且会改用户 profile。拒绝。
- 给「检查更新」加应用内升级：升级路径按安装方式分派、需要计划与确认，属于安装页职责；诊断页只做检查与跳转。拒绝。

**Evidence**
2026-12-10 预览（CDP，示例数据，1280×800 / 900×900，浅色与深色）与桌面壳（真实 mise 2026.12.4，1080×680，浅色）：
- 首屏五个面板：需要处理 1 项 / 环境 386px（三行事实）/ 更新 199px（两行）/ 工具版本 105px / 操作历史 342px；整页滚动高度 1372px。
- 问题动作：点「查看告警」后 `[data-doctor-warnings]` 的 `open=true`，滚动停在内容区顶部 56px。
- 工具版本：检查后两行（pnpm 12.7.0 → 12.27.0、github:can1357/oh-my-pi 19.4.5 → 19.4.7），出口按钮「去安装页升级」。
- 更新计划：行下展开 `.fact-expand`，命令 `mise self-update`，按钮「复制命令 / 确认执行 / 取消」；未执行。
- 无横向溢出（1280 与 900）；`.fact` 行高 52–65px。
- 桌面壳真实数据：`需要处理` 2 项（mise 2026.12.5、PATH 顺序 39 个目录）；环境 1 个配置文件生效、2 条告警；告警折叠 42 行，容器 218/875 可滚；整页 1390px，无横向溢出。

## ADR-0045 — PATH 顺序只作提示，不再计入「需要处理」
**Date:** 2026-12-10
**Status:** Accepted

**Context**
`mise doctor` 会输出 `mise tool paths are not first in PATH`，并列出排在 shims 之前的目录。诊断页把它当成故障：概览的「需要处理」列一条、诊断页的「需要处理」也列一条，配置行还把它算进「N 条告警」。

这个判断是错的，原因有两条：
1. **它描述的是「当前进程」的 PATH，不是用户的终端。** GUI 应用继承的是启动它的进程环境；从开发终端或代理工具启动时，PATH 里会带 `target\debug`、`node_modules\.bin`、启动器自带的 node/python 等目录。本机实测：诊断页显示 39 个优先目录，其中包含构建目录、重复的 `node_modules\.bin`、WorkBuddy 运行时，以及一个坏条目 `E`；而用户真实的用户 PATH 只有 9 项、系统 PATH 9 项，正常终端里第一个 `node` 命中 `E:\workspace\Env\Mise\data\shims\node.exe`（mise 的 shim），shell profile 里也已有 `mise activate`。
2. **「不在第一位」不等于「你的终端里命令被遮蔽」。** doctor 的原文是 "This may cause…"（可能），不是已发生；它不检查前面那些目录里是否真有同名可执行文件。启动器的目录确实会遮蔽本应用进程里的命令，但这与应用要解决的问题无关。

结果是：每次从图形界面启动应用，用户都会看到一条自己无法复现、也无法处理的「冲突」，并且被要求「修复」一个并不存在的 PATH 问题。

**Decision**
1. PATH 顺序归为**提示**（`isAdvisoryWarning("path-order") === true`），不再进入诊断页「需要处理」，也不进入概览「需要处理」。
2. 计数分开：`warningCounts()` 返回 `issues` 与 `advisories`；配置行写「1 条告警 · 1 条提示」，不把提示算成告警。
3. 原始告警仍保留在证据区（折叠），标题从「PATH 顺序有冲突」改为「PATH 顺序提示」，并说明「这只说明启动本应用的进程 PATH，不代表你的终端」。
4. 证据区给一句可执行的核对方法：在终端执行 `which node`（Windows 为 `where node`），应指向 mise 的 shims。
5. **不新增写能力**：不自动改 PATH、不写 shell profile。用户若确认终端被遮蔽，修复仍是把 `mise activate` 放到 profile 最后执行（现有修复说明已经给出）。

**Consequences**
- 本机：诊断页「需要处理」从 2 项降为 1 项（只剩 mise 新版本）；概览待办里去掉了 PATH 顺序；配置行显示「1 条告警 · 1 条提示」。
- 真正的 shims 遮蔽（例如系统 Node 排在 shims 前且没有 activate）不再被主动报出，只能靠用户按核对方法自查。这是有意的取舍：在没有能力判断用户终端 PATH 之前，宁可少报，也不要在每次启动时误报。
- 如果以后增加「实际遮蔽」检测（扫描优先目录里与 mise shims 同名的可执行文件，并标出来源），可以让它带着证据重新进入「需要处理」；那时的结论是「node 会用到某个路径」，而不是「顺序不对」。
- `warningSummary` 的 path-order 文案与 `environmentIssues` 的输入契约都变了，测试覆盖「只有顺序提示时问题列表为空」与「计数分开」。

**Alternatives**
- 保留为「需要处理」，只在文案里加「可能」：用户仍然每次都被要求处理一个无法复现的问题。拒绝。
- 一键改用户 PATH：Windows 上用户 PATH 排在机器 PATH 之后，压不过系统项；写坏会让 cmd / git / 终端一起失灵。拒绝（ADR-0027 的同一纪律）。
- 一键写 shell 启动脚本：唯一可靠的自动化，但要修订「本应用从不写 profile」的边界，且本机已经配置过，收益低。暂不做。
- 完全隐藏这条告警：丢失了对真实 shims 遮蔽的线索。拒绝；保留为提示与证据。

**Evidence**
2026-12-10 桌面壳（真实 mise 2026.12.4，1080×680，浅色）：
- 修复前：「需要处理 2 项」= mise 新版本 + PATH 顺序。
- 修复后：诊断页「需要处理 1 项」；概览待办只剩安装清单与「mise 有新版本」；配置行「1 个生效 · 1 条告警 · 1 条提示」。
- 证据区出现「顺序提示只说明启动本应用的进程 PATH，不代表你的终端。在终端执行 which node（Windows 为 where node），应指向 mise 的 shims。」
- `pnpm test:ui` 144 项通过（新增 `isAdvisoryWarning` / `warningCounts` 两组，`environmentIssues` 覆盖「只有顺序提示 → 空列表」）。

## ADR-0046 — 目录类路径提供系统选择器，手输保留
**Date:** 2026-12-10
**Status:** Accepted

**Context**
三处需要目录：设置页的「mise 本体位置」「工具安装位置」、首启的「自定义安装位置」、项目页的「扫描项目目录」。此前全部是纯文本输入，`ProjectPage` 的注释还明确写着「用系统目录选择器需要额外的 Tauri 插件，v0.1 保持零新依赖」。实际使用里，用户要逐层打开文件管理器复制路径，或在另一台机器上翻文档；路径长、反斜杠与空格容易出错，输入框又不校验存在性，错误要等到点「保存」或「扫描」才暴露。

**Decision**
1. 引入官方 `tauri-plugin-dialog`（Rust `tauri-plugin-dialog = "2"` + 前端 `@tauri-apps/plugin-dialog`），capability 只加 `dialog:allow-open`：只开「选择」，不开放保存、消息框或文件读写。
2. **手输保留**，按钮只是第二条路径。路径常来自文档、聊天记录或另一台机器，粘贴比逐层点开快；只做选择器会强迫用户从磁盘根开始找。
3. 统一组件 `DirectoryButton`（`components/DirectoryButton.tsx`）：输入框仍在调用方，组件只负责按钮、调用与失败提示。参数由 `directoryDialogOptions`（`viewModel.ts`）生成——`directory: true`、`multiple: false`、标题「选择<字段名>」、当前值优先作为 `defaultPath`，都为空时不传空串。
4. 三处接入：设置页两个位置字段、首启 `.install-path` 两个字段、项目页扫描目录。
5. 设置页位置字段从两列改单列（`.settings-fields.paths`）：两列时输入框只剩约 260px，长路径与「浏览…」互相挤。
6. 预览（非 Tauri）里按钮禁用，`title` 说明「目录选择仅在桌面应用中可用」，不假装能打开。

**Consequences**
- 新增一个官方插件与两层依赖（Rust 侧带入 `rfd` 等），release 增量构建 57s（含新插件与链接），安装包体积略增。
- 权限面扩大一格：`dialog:allow-open` 只能打开选择对话框，不能读写文件；仍不写 mise 配置、不改 shell profile。
- 选择目录只填值，不自动保存、不自动扫描：设置页仍需点「保存位置」，项目页仍需点「扫描目录」。避免「选完就悄悄写盘」。
- 取消选择（返回 `null`）不改动当前值；失败时在字段下方显示一行错误，不弹全局错误框。
- 手输仍是唯一能在预览/无桌面环境使用的方式；组件在非 Tauri 下禁用而不是隐藏，布局不跳。

**Alternatives**
- 自写 Rust 命令包 `rfd`：代码更多，权限边界要在自定义命令里重新说明，且父窗口/异步处理容易出错。拒绝。
- 输入框加路径补全：Windows 路径补全不可靠（网络盘、权限、大小写），且仍要求用户知道层级。拒绝。
- 去掉手输，只保留选择器：丢失粘贴与跨机器复制的场景。拒绝。
- 保持两列布局：实测输入框 260px，长路径不可读。拒绝。

**Evidence**
2026-12-10 桌面壳（tauri dev，CDP，1280×800，真实 mise）：
- 设置页：`.settings-fields.paths` 单列，两个输入框各 856px、按钮 52px，无横向溢出；点击「浏览mise 本体位置」后按钮进入「打开中…」，未出现错误（原生对话框等待选择）。
- 项目页：输入框 780px、「浏览…」+「扫描目录」78px，仍在一行。
- `pnpm test:ui` 145 项通过（新增 `directoryDialogOptions` 覆盖单选/标题/起点兜底）；`tsc` 通过。

## ADR-0047 — 所有控制台子进程统一隐藏窗口
**Date:** 2026-12-10
**Status:** Accepted

**Context**
应用会在多个时机启动控制台程序：`mise`（检测、安装、升级、探测）、`curl.exe`（下载回退通道）、`taskkill`（取消安装时的进程树终止）。Windows 上 GUI 进程启动控制台子进程会分配一个新的控制台窗口，用户看到的是「用着用着弹出一个 cmd 黑框」。代码里有 11 处 `Command::new`，各自独立，补一处漏一处就会复现。

**Decision**
1. 新增 `mise_core::process::hidden_command`：构造命令后，Windows 下设置 `CREATE_NO_WINDOW`（`0x0800_0000`）；macOS/Linux 原样返回。
2. 全部 11 处改走该入口：`binary::run`、`stream::Runner::spawn`、`stream::terminate_tree`（taskkill / kill）、`mise_install` 的 curl 回退、`network` 的两处 probe、桌面壳的 `explorer.exe` / `open` / `xdg-open`。
3. 不再直接 `Command::new`；新增调用必须走 `process::hidden_command`。
4. 单测验证隐藏窗口不影响 stdout/stderr 捕获：`cmd /C echo ok` 与 `sh -c echo ok` 都拿到输出。

**Consequences**
- 应用发起的 mise/curl/taskkill 不再闪窗；mise 自己再起的下载子进程继承无控制台环境，通常也不会新建窗口。
- `CREATE_NO_WINDOW` 只影响控制台分配，不改变管道、退出码与环境变量；`explorer.exe` 仍会正常打开窗口（它本身不是控制台程序）。
- 用户自己终端里的 mise 不受影响；本改动只作用于应用启动的子进程。
- 若将来引入需要交互式控制台的命令，必须显式绕开该入口，并在代码里说明原因。

**Alternatives**
- 只改 `mise` 调用：curl 回退与 taskkill 仍会闪窗，问题只解决一半。拒绝。
- 用 shell 的隐藏窗口参数包一层：多一次进程启动，参数转义更脆弱，且包装层自身也可能闪窗。拒绝。
- 在清单文件里声明 `windows_subsystem = "windows"`：那是应用自身不显示控制台，与子进程无关。不适用。

**Evidence**
2026-12-10 本机：`pnpm test:core` 216 项通过（含 `hidden_command_still_runs_and_captures_output`）；应用启动、检测与一次探测期间未再出现新的控制台窗口。

## ADR-0048 — 批量安装日志按任务替换进度；安装位置拒绝应用目录
**Date:** 2026-12-10
**Status:** Accepted

**Context**
两个问题在实际安装时暴露：
1. mise 的下载进度用 `\r` 原地刷新，`stream::read_lines` 把每个片段当成一行发给前端，前端只追加。141 MB 的 Java 安装会刷出几百行 `java@… downloading`、`1.6/141.3 MB · 116 kB/s`，日志区看起来在「疯狂滚动」。同时顶部进度条按「项」计算，单项安装时永远是 0%，下载再久也没有进度感。
2. 引导安装允许用户把 mise 本体装到任意目录，包括 mise-ui 自己的安装目录。NSIS 升级/卸载会删除 `$INSTDIR`，装在里面的 mise 与已下载工具会被一起删掉。

**Decision**
1. **识别进度行**：`downloading`、`kB/s`/`MB/s`、`1.6/141.3 MB`、`mise 0/1 · 18.1s`、`[###]` 等视为进度；同一帧的「主行 + 字节行」合并成一条，标记 `transient`。
2. **替换而不是追加**：前端按任务 key（行首工具名）替换同 key 的进度行，位置不动；任务 `finished` 时移除该项的进度行，只留「✓/✗」结论。日志行数从几百降到「任务数 + 事件数」。
3. **字节进度条**：从进度行解析 `received/total` 与速度，在按「项」的总进度条下方加一条更细的下载条与「当前下载 N% · 48 MB / 141 MB · 116 kB/s」。解析失败只退回文本，不阻塞。
4. **安装位置防护**：`resolve_install_root` 在返回前检查目标是否等于或位于 `current_exe().parent()` 内，命中就拒绝并说明「升级或卸载会连同它一起删除」。路径比较归一化大小写与斜杠；默认根 `%LOCALAPPDATA%` 是应用目录的父级，不受影响。
5. 只在前端做替换与解析，不新增后端命令；后端只多一个 `transient` 字段。

**Consequences**
- 日志区稳定：每项最多两行进度（主行 + 字节行），随下载更新；完成后只剩一条结论。
- 单项下载能看到真实百分比与速度；「按项」与「按字节」两条进度条分工明确（后者更细、颜色更淡）。
- mise 输出格式变化时，进度识别或字节解析可能失效：识别失效会退回「逐行追加」（旧行为），解析失效只影响进度条，不影响安装。
- 用户不能再把 mise 装进 mise-ui 的安装目录；错误会说明原因并建议换目录，而不是静默接受后在未来升级时删掉。
- WebView 事件量显著下降：同一任务每秒最多一条进度事件，而不是几十条。

**Alternatives**
- 等 mise 提供结构化进度事件：不可控，且当前已有可用文本。拒绝。
- 只在日志区域截断尾部：行数变少但仍在滚，且会丢掉真正的错误行。拒绝。
- 后端直接丢弃进度行：丢失「下载到多少」的信息，单项安装又回到 0%。拒绝。
- 自动把冲突目录改成安全目录：用户明确选了某处，静默改写路径比报错更危险。拒绝。

**Evidence**
2026-12-10 预览（1280×900，4 项模拟安装）：
- 运行到第 1 项：进度行 1 条、普通行 6 条；下载条 68%，文案「96 MB / 141 MB · 88 kB/s」。
- 3.2s 后：3 项完成、当前项 1 条进度行，总行数 10（旧行为同阶段约 40+ 行）。
- 完成后该项进度行被移除，只留「✓ bun@1.4.6 完成」。
2026-12-10 真机（dev，CDP）调用 `plan_mise_download`：
- `E:/…/target/debug` → 拒绝：「安装位置不能放在 mise-ui 自己的安装目录…」；
- `E:/…/target/debug/mise` → 同样拒绝；
- `E:/…/target`（父级）→ 放行。
`pnpm test:ui` 148 项、`cargo test -p mise-core` 216 项、`cargo test -p mise-ui --lib` 1 项通过。

## ADR-0049 — 安装成功后清单收敛；shims 可一键加入用户 PATH
**Date:** 2026-12-10
**Status:** Accepted

**Context**
两件相关的收口问题：
1. 批量安装成功后，清单里的对应项仍原样保留（徽标变「复用」）。用户看到的是「已经装好了，清单还占着」，要逐项手动删除；下一次再点统一安装还会把已装项算进去。
2. 新电脑上装 java 并全局激活，cmd 里 `java -version` 仍是旧版本。真实原因是截图里的两项：`shims 不在 PATH`、shell `未激活`。mise 只把工具装进数据目录，命令通过 shims 暴露；shims 不在 PATH 时，cmd 根本看不到 mise 的版本。更麻烦的是 Windows 的用户 PATH **永远排在系统 PATH 之后**：如果系统里已装过 java，即使把 shims 加进用户 PATH，cmd 仍会先命中系统版本。

**Decision**
1. 前端在 `finished` 事件里按 `basketKey` 累积成功项（`BatchState.succeededKeys`），`done` 时写入 `BatchDone.succeededKeys`；App 在批次结束后调用 `basketAfterBatch` 移除成功项并落盘。失败、取消与未执行项保留——「重试失败项」需要它们。
2. 概览「需要处理」增加 `shims 不在 PATH`（确定问题，不再是只读状态）；点进诊断页可修复。
3. 诊断页的 shell 证据区新增「把 shims 加入用户 PATH」：两次点击确认后写 `HKCU\Environment\Path`。只追加、不写 profile、不改系统 PATH；已包含时不重复写。
4. 同处写明 cmd 的硬限制：系统已装同名程序时，系统 PATH 优先；要用 mise 的版本，请改用 PowerShell 并确保 `mise activate` 已生效，或移除旧版本。安装完成页也补一句「新开终端才生效」。
5. 写入后广播 `WM_SETTINGCHANGE`（`"Environment"`），并让 `process::hidden_command` 统一给子进程注入 `PATH = 当前进程 PATH ∪ 注册表用户 PATH`。应用内「重新检测」因此立即反映新值，不必重启应用；已经打开的终端仍需新开。
6. 不自动重启终端、不自动删除旧程序、不改系统 PATH。

**Consequences**
- 清单在成功后收敛；再次安装不会重复处理已成功项；失败项仍可一键重试。
- 用户在新机器上能直接补上 shims PATH，而不是只看到「未激活」四个字。
- `append_shims_to_path` 是一条新的写入能力，边界明确：目标目录来自 `detect_mise` 的 `shims_dir`（前端不能传任意路径），只写 HKCU，可手动从环境变量里删掉。
- 仍存在「点了加入 PATH，cmd 还是旧 java」的场景：这是 Windows PATH 顺序决定的，界面必须提前说明，避免用户以为按钮无效。
- 概览待办数量会增加一条；修复后 `shimsOnPath` 为真，该项消失。

**Alternatives**
- 成功后清空整个清单：失败项也被删掉，无法重试。拒绝。
- 成功后自动把清单项标「复用」但保留：这正是用户反馈的问题。拒绝。
- 自动修改系统 PATH 或删除旧 java：需要提权且不可逆，越权。拒绝。
- 自动重启终端/刷新资源管理器环境：做不到，也不该在用户不知情时重启。拒绝。
- 只给「复制命令」不给按钮：用户已经看到状态，仍要自己去注册表/系统设置里操作。拒绝。

**Evidence**
2026-12-10：`pnpm test:ui` 150 项（新增 `basketAfterBatch` 只删成功项、`succeededKeys` 随 done 带出）；`cargo test -p mise-core` 217 项（新增 PATH 去重合并）；`cargo check -p mise-ui` 通过；预览批量 4 项完成后清单项减少、失败项保留；诊断页 `[data-shims-path-append]` 在 `shimsOnPath=false` 时出现，二次确认后写 HKCU 并广播；`hidden_command` 注入后的子进程 PATH 包含注册表新增段（合并逻辑单测覆盖）。

## ADR-0050 — 应用的位置设置可同步到用户环境
**Date:** 2026-12-10
**Status:** Accepted

**Context**
设置页允许自定义「mise 本体位置」与「工具安装位置（`MISE_DATA_DIR`）」，但此前只把这两个值注入**应用发起的子进程**（`location::apply_active`）。这造成了三个终端三个世界：
- 应用里：mise 2026.12.6，java 已安装、已全局激活；
- PowerShell 里：`mise list` 显示 `bun 1.4.5 (missing)`、`java temurin-25.0.5+8.0.LTS (missing)`——配置在默认 `~/.config/mise/config.toml`，但安装数据在自定义的 `D:\WorkSpace\IBM\mise data`，两边对不上；
- cmd 里：连 `mise` 都找不到（bin 目录不在用户 PATH，或安装时的写入没有广播、终端继承了旧环境）。

根因不是安装失败，而是**环境变量只存在于应用进程内**。用户装完打开终端，看到的是另一套 mise。

**Decision**
1. **一键安装成功时自动同步**：`install_mise_from_github` 追加 `<install_root>\mise\bin` 后，读取保存后的 `data_dir`；非空就写 `MISE_DATA_DIR` 并把 `<data_dir>\shims` 加入用户 PATH，统一广播。首启装完 mise 即完成，用户不必再去设置页点一次。
2. 新增 `sync_user_environment` 与设置页「同步到用户环境」：用于事后修改位置后重新对齐；未保存改动时禁用，两次点击确认，结果说明写了哪些变量，并提示「已打开的终端需要新开」。
3. 不自动执行：它会影响用户所有终端，必须在明确点击后发生。
4. 不写系统环境、不写 shell profile；`MISE_DATA_DIR` 为空时不写（保持「跟随 mise」）。
5. 文案说明后果：同步后终端以应用的数据目录为准；如果之前终端里有别的 mise 工具，它们会按新目录重新判断。

**Consequences**
- 三个终端终于看到同一份 mise 与同一批工具；`(missing)` 与「cmd 找不到 mise」都有可执行出口。
- 同步是「用户级」的：PowerShell、cmd、IDE 终端都会受影响；这正是目标，但必须让用户知情。
- 用户也可以反向统一：清空设置里的自定义目录，让应用回到 mise 默认位置，再重装工具。
- **切换数据目录不会迁移旧安装**：原默认目录里装过的工具，在新目录会显示 `(missing)`，需要在安装页重装一次；这是 mise 的数据目录语义，不是同步失败。同步结果与首启完成页都会写明这一点。
- `MISE_DATA_DIR` 写的是绝对路径，不依赖 `%VAR%` 展开；移动目录后需要重新同步。
- 与 ADR-0049 的 shims PATH 修复互补：`sync` 解决「mise 与数据目录」，`shims` 解决「工具命令」。

**Alternatives**
- 自动在保存位置时同步：未经确认改变用户所有终端的环境，风险高于收益。拒绝。
- 只提示用户「自己 setx」：这正是用户已经在踩的坑。拒绝。
- 取消自定义位置功能：用户有把数据放 D 盘的真实需求。拒绝。
- 改系统 PATH：需要提权，且影响所有用户。拒绝。

**Evidence**
2026-12-10：`cargo check -p mise-ui` 通过；`tsc` 通过；首启一键安装的 `done` 事件带 `dataDir` / `dataChanged` / `shimsChanged`，完成页写明「已写入 MISE_DATA_DIR 并把 shims 加入 PATH」；设置页按钮在 `locationDirty` 时禁用、保存后可点。真实终端验证需在目标机新开 PowerShell / cmd 后确认 `mise list` 不再 `(missing)`。

## ADR-0051 — 一个安装根接管三处：本体 / 数据 / 配置
**Date:** 2026-12-10
**Status:** Accepted

**Context**
mise 的三个位置此前是分散的：本体解压根（`install_root`）、数据目录（`MISE_DATA_DIR`）、配置目录（`MISE_CONFIG_DIR`，此前应用没有这个字段）。默认情况下它们落在平台各处；自定义时用户要分别理解三个概念，且很容易只改一个——上一轮 `(missing)` 就是配置与数据分裂造成的。干净机器首启时，用户只看到「装到哪」，不知道工具和配置会去哪，装完也没有一个统一的地方可搬。

**Decision**
1. **一个根派生三处**：用户选 `D:\mise` 时，本体在 `D:\mise\mise`（bin `D:\mise\mise\bin`）、工具数据在 `D:\mise\mise-data`、配置在 `D:\mise\mise-config`。根目录本身仍是 `install_root`，沿用现有 `paths_for` 语义。
2. **默认不接管**：不填根目录时，三行显示 mise 的实际默认（本体 `%LOCALAPPDATA%\mise\bin`、数据 `%LOCALAPPDATA%\mise`、配置 `%USERPROFILE%\.config\mise`），不写 `MISE_DATA_DIR` / `MISE_CONFIG_DIR`。已有 mise 的用户不会被切走。
3. 首启的位置步骤先显示三行默认值；打开「自定义安装位置」后，根目录输入 + 三个派生项，工具与配置可单独改；手动改过的子路径不随根目录重算。
4. 安装成功写用户环境：bin 与 shims 进 PATH、`MISE_DATA_DIR`、`MISE_CONFIG_DIR`。新配置目录里没有 `config.toml` 时，从原全局配置**复制**一份（优先当前 `MISE_CONFIG_DIR`，其次 `%USERPROFILE%\.config\mise`），不移动原文件。
5. 升级沿用：三个值保存在 `config/mise.json`，`MISE_INSTALL_PATH` 指向同一 exe，`self-update` 不会另建一份。
6. 代理引导放在首启主按钮下方的小字链接（「网络较慢或需要代理？先配置网络」），不新增必填步骤；下载源/代理沿用设置页的同一套配置。

**Consequences**
- 用户只需要理解「一个安装根」，三处位置自动一致；终端与应用也一致（同步写环境变量）。
- 默认路径零影响：不自定义就不写任何 `MISE_*` 变量；已有 mise 用户升级应用不会被切目录。
- 复制旧配置是只增不删：用户随时可以改回默认，原文件仍在。
- 自定义后旧数据目录里的工具不会迁移，显示 `(missing)` 的需重装；界面在完成页与同步结果里写明。
- 配置目录可单独改，可能出现「配置在 A、数据在 B」的组合；`validate` 只拦三者完全相同，其余组合允许。

**Alternatives**
- 三个独立输入框：用户要同时理解三个环境变量，且容易只改一个。拒绝。
- 强制所有用户接管三处：会切走已有 mise 的配置与工具。拒绝。
- 自动迁移旧安装到新目录：移动大量文件、失败难回滚。拒绝，改为提示重装。
- 首启新增独立「代理」步骤：多数用户不需要，增加一步。拒绝，改为低调入口。

**Evidence**
2026-12-10：`cargo test -p mise-core` 217 项、`cargo test -p mise-ui --lib` 1 项、`test:ui` 150 项通过；`tsc` / `build` / `check-design` / `check-docs` 通过；首启位置表单显示三行默认值，根目录改为 `D:\mise` 时派生 `D:\mise\mise-data`、`D:\mise\mise-config`；安装 `done` 事件带 `configDir` / `configChanged` / `configCopied`；设置页新增配置文件位置输入。

## ADR-0052 — 启动后台检查工具更新，并提供可关闭开关
**Date:** 2026-12-17
**Status:** Accepted

**Context**
ADR-0011 曾规定 `mise outdated` 只在用户点击后执行、启动不联网。新需求要求启动后能发现已安装工具的可用升级，同时保留手动检查。`mise outdated --global --json` 与 `mise latest` 都会访问 mise registry / 各工具后端，不能不做说明就自动联网。

**Decision**
1. 启动后等 `mise` 检测与本地设置读取完成，异步调用 `check_tool_updates` 一次；不阻塞首屏、不轮询、不自动重试。检查只读：`mise ls --global --json`、`mise outdated --global --json`（45s 上限）、精确 pin 的 `mise latest`（30s 上限）、以及检测新版本线时的 `mise outdated --global --bump --json`。
2. 只检查**全局配置里已安装的工具**；项目配置、环境变量、未安装项不进入升级列表。表外工具不猜版本线。
3. 新增 `config/updates.json`（`schemaVersion` + `checkOnStartup`，默认 `true`）与设置页「工具更新」开关；关闭后仅保留手动检查。文件损坏按默认值打开并保留原文件（与 ADR-0012 同一纪律）。
4. 启动检查失败静默降级（概览不报错、不弹窗）；诊断页显示错误与上次结果并允许重试。手动检查在已安装页与诊断页共享同一入口与状态，检查中不重复发起。
5. 网络目标与开关写入设置页说明与文档；不引入遥测，不上报工具使用，不检查项目包依赖（npm/Cargo 等）。

**Consequences**
- 用户打开应用即可在概览看到可升级项与目标版本，且可在设置中关闭自动检查。
- 多一次后台网络请求；检查耗时由各命令超时上限约束，启动不等待它。
- `check_outdated` 旧命令保留兼容，但新界面统一使用 `check_tool_updates`。

**Alternatives**
- 每次启动阻塞等待检查：网络慢时首屏被拖住。拒绝。
- 不做启动检查、只保留手动：不满足需求。拒绝。
- 默认联网且不提供开关：违反仓库网络披露约束。拒绝。
- 把所有工具（含项目配置 / 环境变量）一起升级：可能改到项目文件或用户环境，越权。拒绝。

**Evidence**
2026-12-17：真实 Tauri dev 启动后概览自动出现「3 项可升级 · 2 个新版本线可用」；手动点击「检查更新」成功；设置页显示 `config/updates.json` 路径与开关；`cargo test -p mise-core` 通过，真实只读 live 测试 `checks_real_global_updates_and_plans_without_modifying_config` 通过。

## ADR-0053 — 版本请求策略、LTS/稳定版版本线与 Maven 跨版本线
**Date:** 2026-12-17
**Status:** Accepted

**Context**
安装页「安装」写 `latest`，但工具详情选择一个具体版本时，旧链路执行 `mise use --global tool@<完整版本>`，把 LTS / 稳定版精确写死。mise 的 `mise upgrade` 只升请求范围内版本，`mise outdated --global --json` 因此看不到 `java = "temurin-25.0.4+101.0.LTS"` 的 25 线补丁，也看不到 `node = "24.21.0"` 的 24 线补丁；改用 `mise upgrade --bump` 又会跨过 LTS 线（例如 node 24 → 26），且对带构建元数据的 Java 版本会丢后缀。Maven 的 3.9 与 3.10 差异较大，不能把 3.10 当作默认补丁升级。

**Decision**
1. **版本请求即升级策略**：`latest` 跟随最新；版本线按工具显式规则表生成（Maven / Python / Rust / Bun / pnpm 等取 `major.minor`，Node / Java / .NET 取 major，Java 保留 edition 前缀如 `temurin-25`；表外工具保持精确锁定，不猜测）。
2. **安装交互改为行级动作，不用全局开关**：工具详情加载远端版本时由 Rust 返回 `lineRequest`。具体版本视图（全部 / 稳定版）里，选择某个版本默认「锁定此版本」写精确版本；有版本线规则时另给「跟随 X 线」动作（提示里写当前目标），避免“点了 24.21.0 却装 24.30.0”的歧义。LTS 视图每行本来就是版本线，主操作为「跟随 X 线」、次操作为「锁定此版本」。全局版本线安装先 `mise install <spec>` 拉取该线最新（避免 `mise use tool@24` 复用旧补丁），再 `mise use --global <spec>` 写入版本线请求；`InstallPlan.prepare_args` 记录两步命令，计划提示具体版本在执行时按该线最新解析。预检对版本线请求使用独立的 `versionLine` 原因码。
3. **更新检查**：范围请求走 `mise outdated --global --json`；精确 pin 用规则表求版本线并调用 `mise latest tool@<line>` 求同线目标；再用 `mise outdated --global --bump --json` 的最新总体版本判断是否有更新的版本线。默认列表只放当前范围 / 同线更新；新版本线单独列为 `lineCandidates`，默认不选中。
4. **升级执行**：计划前重新读快照、重新解析目标并校验 `current` / `expectedTarget` 未过期。范围请求执行 `mise upgrade --global <tool>`（不改配置）；精确 pin 默认**保持锁定**，执行 `mise use --global --pin <tool>@<target>`（只升级到目标版本，不改写用户的精确选择）；用户显式勾选「升级后跟随 X 线」时执行 `mise upgrade --global <tool>@<line>`（改配置为版本线）；跨版本线候选（如 Maven 3.9 → 3.10）必须显式勾选，执行 `mise upgrade --global <tool>@<line>`。**执行路径不使用 `--bump`**。
5. 升级结果写入操作历史（`kind = "upgrade"`，version 记目标版本）；执行串行、流式输出、可取消，取消不计失败。

**Consequences**
- 本机真实的 `maven = "3.9.16"` 在同线没有更新时，只显示「有新版本线 3.10（3.10.3）」可选，不会被默认一键升级带过去；`java` / `node` 精确 pin 默认升级到同线新版本并保持精确锁定；只有用户显式选择「升级后跟随 X 线」才改写配置请求。
- 表外工具（如 `github:can1357/oh-my-pi`）不支持版本线时保持锁定，不做猜测。
- 跨版本线当前只提示 `outdated --bump` 的最新总体版本线；更早的中间版本线尚未做 `ls-remote` 分组展开。
- 已安装版本的「设为默认」仍写精确版本；当当前配置是版本线时，`InstallPlan.config_note` 会在计划弹层明确提醒“写入精确版本会停止跟随该版本线”。要从精确版本回到版本线，走升级弹层的「升级后跟随 X 线」或重新选版本。

**Alternatives**
- 继续写精确版本，仅靠一键升级时手动选目标：无法在启动检查里看到 LTS 紧急修复。拒绝。
- 无论请求精度都用 `--bump`：会跨 LTS / 主版本并可能丢 Java 构建后缀。拒绝。
- 用通用 semver 推断版本线：Maven 3.9 vs 3.10、Python 3.12、Go 的 `prefix:` 规则各不相同，猜错会装错版本。拒绝。
- 把 3.10 作为 Maven 3.9 的默认升级：差异过大，不能替用户决定。拒绝。
- 工具详情用全局「跟随版本线 / 精确锁定」开关：同一开关会把“选择 24.21.0 精确版本”悄悄解释成“跟随 24 线并安装 24.30.0”，对指定版本的用户不直观；改为行级动作。拒绝。
- 精确 pin 升级默认改回版本线：升级动作不应默认改变用户的锁定语义；默认保持锁定，改线必须显式勾选。拒绝。

**Evidence**
2026-12-17 真实环境只读验证：
- `check_tool_updates` 返回 `items`：`java temurin-25.0.4+101.0.LTS → temurin-25.0.5.1+2.0.LTS`、`node 24.21.0 → 24.24.0`、`pnpm 12.7.0 → 12.29.0`；`line_candidates`：`maven 3.9.16 → 3.10.3（3.9 → 3.10）`、`node 24.21.0 → 26.15.0（24 → 26）`。
- `plan_upgrade` 真实 live 测试分别验证 Request / Line / Exact 三种命令与 `expected_target` 校验：Line 生成 `mise upgrade --global node@24`，Exact 生成 `mise use --global --pin ...`，均不含 `--bump`；未改真实配置。
- 交互优化后（2026-12-17 续）：预览中「全部 / 稳定版」具体版本行主操作为「锁定此版本」，「跟随 24 线」只作次操作；LTS 视图主操作为「跟随 24 线」、次操作为「锁定此版本」；升级弹层中精确 pin 默认「保持锁定」（`mise use --global --pin`），「升级后跟随 24 线」需手动切换；工具详情提示与 `InstallPlan` 文案写明版本线执行时解析最新；「设为默认」覆盖版本线时计划弹层显示提醒。
- 离线单测覆盖 Maven / Node / Java / Python / Rust / 未知工具的版本线、精确 pin 判别、预检 `versionLine`、版本线安装的 prepare 参数、事件序列化与前端选择/事件折叠。

## ADR-0054 — 升级入口沿用现有页面，仍然只通过计划弹层执行
**Date:** 2026-12-17
**Status:** Accepted

**Context**
旧设计约定概览/工具页只展示状态、诊断页只读；工具版本检查只给「去安装页升级」。新需求要求启动检查、手动检查、一键升级并标出目标版本，必须在现有信息架构里提供写入入口，同时不破坏 ADR-0018 的计划先行。

**Decision**
1. **不新增页面**：概览「需要处理」增加可升级摘要（列出目标版本摘要）；已安装卡片显示「可升级到 <目标>」/「有新版本线」并提供本工具入口；诊断页「工具版本」保留手动检查，显示当前→目标版本与配置请求，并提供「一键升级」/「查看」；设置页增加启动检查开关。
2. 新增 `UpgradeDialog`：列出升级项（默认选当前范围/同线项，跨版本线默认不选）、精确 pin 的「保持锁定（默认）/ 升级后跟随 X 线」选择、发布说明提示（悬停标题，不跳转 WebView）；生成计划后显示每项命令、目标版本、配置请求变化、目标配置与下载源，确认后才调用执行。工具详情按行给「锁定此版本 / 跟随 X 线」，不使用全局模式开关。
3. 执行复用串行流式与取消语义，进度通过 `upgrade://batch` 推送；完成后重新读取工具快照并重新检查更新。
4. 诊断页仍以只读检查与证据为主；所有写入只经 `UpgradeDialog → plan_upgrade → 确认 → start_upgrade`，页面行内不直接写配置。

**Consequences**
- 概览与已安装页可以看到目标版本，不必先跳到安装页；诊断页仍能作为手动检查入口。
- 新增 `config/updates.json`、一组 Tauri 命令（`check_tool_updates` / `get_update_settings` / `save_update_settings` / `plan_upgrade` / `start_upgrade` / `cancel_upgrade`）与一个弹层，不新增页面。
- 原设计文档中「诊断页只读」「页面不放升级按钮」需要按本 ADR 更新：页面只放入口，写入仍在计划确认后发生。

**Alternatives**
- 新增独立「更新」页面：页面结构此前冻结，非必要。拒绝。
- 概览「一键升级」直接执行：绕过计划与配置改写确认。拒绝。
- 只把升级放在诊断只读表格里：用户难以在已安装页看到目标版本。拒绝。

**Evidence**
2026-12-17：
- 预览（`pnpm preview:ui` 1421）实际浏览器：启动后概览显示更新待办；打开升级弹层显示目标版本，精确 pin 默认「保持锁定」；生成计划显示「写入配置 2 项」与精确命令，切换「升级后跟随 24 线」才出现 `mise upgrade --global node@24`；确认后模拟事件流到完成；已安装页显示各卡片目标版本与「有新版本线 3.10（3.10.3）」；诊断页显示手动检查与目标版本表格；设置页显示开关与路径；工具详情「全部/稳定版」默认「锁定此版本」，「LTS」默认「跟随 X 线」。
- 真机 Tauri dev（CDP 9223，交互优化前运行）：启动自动检查真实全局配置，概览显示 3 项 + 2 条新版本线；打开弹层并生成只读计划，显示 `mise upgrade --global java@temurin-25`、`mise upgrade --global node@24`、`mise upgrade --global pnpm` 与目标配置；诊断页手动检查刷新成功；设置页显示 `%APPDATA%\dev.miseui.app\config\updates.json` 与默认开启开关。**未点击确认执行**，真实 `mise.toml` 保持不变。交互优化后精确 pin 默认保持锁定，已通过 `plan_upgrade` Exact 模式 live 测试与预览计划确认（`mise use --global --pin ...`）。
