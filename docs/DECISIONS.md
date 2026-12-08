# 决策记录（ADR）

Last updated: 2026-12-08

本文件记录**已接受**的产品与架构决策。新决策只追加，不重写历史；被取代时标注 `Superseded by ADR-XXXX`。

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

## 待决（尚未接受）

| 议题 | 选项 | 推荐 |
| --- | --- | --- |
| 产品/仓库名 | `mise-ui` / 其他 | 先查 GitHub 与商标，再定；代码内部暂用 `mise-ui` |
| Windows 安装包 | MSI / NSIS | MSI 适合企业，NSIS 更轻；M5 前用真机验证 |
| 代码签名 | 购买证书 / 暂不签名 | 公开 beta 前购买，避免 SmartScreen 阻断；预算需确认 |
| 清单草稿持久化 | 不持久 / 本地 JSON / SQLite | 先本地 JSON；操作历史再考虑 SQLite |
| 英文文档 | 暂缓 / 同步 | MVP 前补英文 README 与 CONTRIBUTING 摘要 |
