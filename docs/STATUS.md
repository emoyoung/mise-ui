# 项目状态

Last updated: 2026-12-25
Current milestone: v0.2.0 已发布（三平台未签名，2026-12-25）— M0–M4 与 M6 完成；M5 只剩 install/回滚与干净 Windows smoke test；M7 31/32 代码落地；M8 4/5 代码落地（M8-05 待干净 Windows）；M9 3/4 代码落地；M10 4/4 代码落地（M10-03 待打包验证、M10-04 UI 待真机）；M11 工具更新 5/6 代码与只读真机验证完成，含评审修复与升级提示 UX 修正（ADR-0055/0056；M11-06 真实升级写入待隔离环境验证）
Overall: M0 100%；M1 100%；设计系统 D-01~D-03 完成（D-04 随任务进行）；M2 100%；M3 100%；M4 100%；M5 3/5（M5-01/02/04 完成；M5-03 In progress——签名+时间戳+下载验签已完成，install/回滚与真实端点未验；M5-05 In progress——v0.1.0/v0.2.0 已发布，干净 Windows smoke test 未执行）；M6 100%（5/5）；M7 交互改版 31/32 代码落地（M7-01~M7-09、M7-11~M7-22、M7-24~M7-32 In progress，M7-23 Done；M7-10 Not started）；M8 网络可达性 4/5 代码落地（M8-01~M8-04 In progress，M8-05 Not started）；M9 卸载 3/4 代码落地（M9-01~M9-03 In progress，M9-04 Not started）；M10 数据与位置 4/4 代码落地（M10-01~M10-04 In progress，其中 M10-03 待打包验证）；M11 工具更新与一键升级 5/6 Done（M11-01~M11-05 Done；评审阻塞与 P1 修复见 ADR-0055，升级提示修正见 ADR-0056；M11-06 真实升级写入验证 Not started）；发布 v0.2.0 三平台未签名

## Current state

DEV-01 · 本地检查与历史回放已通过。普通 PR 在描述里交接，用户可见变化写独立片段。按改动选择检查，远端结果见对应 PR 的 Checks。

**能做什么**

识别与安装 mise

- 读取本机真实 mise：版本（本机实测 2026.12.4 windows-x64）、平台、安装方式、shell 集成、工具/版本/激活数量、doctor 告警摘要。数值随环境变化，不写死。
- 安装方式带证据链（M4-01）：路径命中的包管理器目录、`doctor` 是否有安装方式字段、`self_update_available` 取值；证据冲突时降级「不确定」（ADR-0022）。mise 2026.12.4 的 `doctor --json` 无该字段，实际证据是「路径 + 自更新」两条。
- 没有 mise 时首启只给三个选择（M6-02）：一键安装 / 复制命令自己装 / 稍后再说。
- 一键安装（M6-03，ADR-0034）：`plan_mise_download` → `install_mise_from_github`，查 GitHub 最新 release → 选 `windows-{arch}.zip` → 边下边算 SHA-256 并与 `digest` 比对 → 只解压 `mise.exe` + `mise-shim.exe` 到 `%LOCALAPPDATA%\mise\bin` → 追加用户级 PATH；目标已存在 `mise.exe` 时拒绝覆盖；进度事件 `mise-install://progress`。传输优先 reqwest，失败回退系统 `curl.exe`，两条通道共用同一套哈希校验。
- mise 自身安装/更新（M4-02/M4-03，ADR-0029）：按安装方式分派计划（WinGet / Scoop / Homebrew / 自更新 / 手动），探测不到包管理器时只给文档链接；执行后重新检测。

浏览与选择工具

- 工具表：每行「版本 / 配置请求 / 安装路径 / 来源 / 状态」，可按工具、版本、来源过滤；已在清单的行可直接看到。
- 工具详情（M2-02）：显示已安装版本（带发行版标签）；「加载可安装版本」按需调 `list_remote_versions`，加载前不访问远端；多发行版时出下拉（列前 6 + 总数），选定后列该发行版版本（最多 40 条 + 总数）；失败给原因与重试。实测 java 53 个发行版 / 4142 个版本。
- 项目页（M5-01，ADR-0025）：输入目录向上找项目根，读 `mise.toml` / `.tool-versions`（同目录 `mise.toml` 优先），显示四态差异与来源文件，可复制 `mise use …`；全程只读，不写配置、不调用 mise。

组装清单与安装

- 清单草稿（M2-01，ADR-0012）：工具页每行「加入清单」；顶栏抽屉逐项切范围（全局 / 仅安装）、移除、显示草稿路径；跨重启恢复；损坏时阻塞写入且不改原文件。
- 预检（M2-03，ADR-0017）：四态「复用 / 新装 / 升级 / 需确认」+ 原因 + 命令预览 + 顶部汇总（数量 / 下载数 / 写配置数）。`preflight.rs` 纯函数，快照由前端传入，不调用任何 mise 子命令。
- 单项安装（M2-04）：计划（命令 / 是否写配置 / 目标文件 / 执行前预检）→ 确认 → 执行 → 退出码、用时、输出尾部；核心层拦截未确认的「需确认」调用（ADR-0018）。
- 批量安装（M2-05，ADR-0019）：批量计划 → 串行执行 → 当前项、进度条、滚动日志（按 `\r` 拆行、尾部 300 行）→ 汇总；取消记「取消 / 未执行」不计失败，Windows 用 `taskkill /T /F` 终止进程树；失败项可重试。
- 推荐组合（M3-01~M3-04，ADR-0024）：5 个内置组合以数据内嵌（`presets.json`），启动时校验；按 全部/Web/Java/Python/Rust 过滤；详情默认全选可逐项取消；加入清单一次写盘、来源显示为「推荐组合 · java-backend」。

诊断与记录

- 诊断页（M7-22，ADR-0044）：五段「需要处理 → 环境 → 更新 → 工具版本 → 操作历史」。需要处理只收 doctor 告警与 shell 完全未生效，每条一句结论 + 一句后果 + 一个动作，动作直接打开对应证据；环境三行事实（mise 版本与更新路径 / shell 四态 / 配置文件与告警数），证据链、路径、修复命令与告警原文收在行下折叠区，mise 行可「打开目录」；更新拆成「mise 本体」与「本应用」两行，计划与下载说明在行下展开。
- PATH 顺序只作提示（M7-23，ADR-0045）：`mise doctor` 的 `tool paths are not first in PATH` 描述的是当前进程，不等于命令被遮蔽；概览与诊断页都不再把它计入「需要处理」，配置行分开显示「N 条告警 · N 条提示」，证据区给出终端核对方法。
- 目录选择（M7-24，ADR-0046）：设置页的 mise 本体位置与工具安装位置、首启的自定义安装位置、项目页的扫描目录都可点「浏览…」调系统目录选择。手输保留；选择只填值，不自动保存或扫描；capability 只加 `dialog:allow-open`。设置页位置字段改单列，长路径不再被压到 260px。
- 子进程隐藏窗口（M7-25，ADR-0047）：mise / curl / taskkill 等 11 处调用统一走 `process::hidden_command`（Windows `CREATE_NO_WINDOW`），不再闪 cmd 黑框；单测验证输出捕获不受影响。
- 批量进度（M7-26，ADR-0048）：进度行按任务替换、完成时清理；新增按字节的细进度条与「当前下载 68% · 96 MB / 141 MB · 88 kB/s」；日志行分历史（正常亮度）与进度（淡化）两档。
- 安装位置防护（M7-27，ADR-0048）：拒绝等于或位于 `current_exe().parent()` 的目录（含子目录），错误说明升级/卸载会删除；默认 `%LOCALAPPDATA%` 是父级，不受影响。
- 清单收敛（M7-28，ADR-0049）：批量成功后按 `succeededKeys` 移除对应清单项；失败、取消与未执行项保留，供「重试失败项」。
- shims 修复（M7-29，ADR-0049）：概览「需要处理」增加「shims 不在 PATH」；诊断页可二次确认后把 shims 加入**用户级** PATH（只写 HKCU，不写 profile、不改系统 PATH）；文案说明 cmd 中系统同名程序优先，需 PowerShell + activate 或移除旧版本。
- 环境同步（M7-30，ADR-0050）：**首启一键安装成功后自动**把 mise 本体加入用户 PATH；若设置了工具安装位置，同时写 `MISE_DATA_DIR`、把 `<data>\shims` 加入 PATH，并广播。此前只注入子进程，终端里的 mise 会看默认目录（`mise list` 显示 `(missing)`），cmd 也可能找不到 mise。设置页保留「同步到用户环境」用于事后修改。
- 三目录模型（M7-31，ADR-0051）：自定义根 `R` → 本体 `R\mise`（bin `R\mise\bin`）、数据 `R\mise-data`、配置 `R\mise-config`。首启先显示三行默认值；打开自定义后根目录联动派生，工具/配置可单独改，手动改过的不随根重算。默认不接管 mise 原生位置；安装与同步写 `MISE_CONFIG_DIR`，新目录没有 `config.toml` 时从旧全局配置复制。首启主按钮下方加低调的网络/代理入口。
- 导航命名与页脚（M7-32）：侧边栏「安装」→「浏览」、页面标题「浏览工具」、工具页卡片「选择工具」；底部「重新查看引导」改为轻量入口并推到底部。
- 发布（v0.2.0，2026-12-25）：tag `v0.2.0` 的 GitHub Release 已发布（三平台未签名，5 个资产：Windows NSIS、macOS arm64/x64 dmg、Linux AppImage/deb）；Release 正文与 `docs/RELEASE-NOTES-0.2.0.md` 一致。发布工作流首次运行 macOS (Intel) 因 runner 排队被取消，重跑失败作业后 4 个作业全部成功。v0.1.0 为前一个公开版本。
- 工具更新与一键升级（M11，ADR-0052~0056）：
  - **启动检查**：首屏就绪后后台检查一次（受 `config/updates.json` 控制，默认开启，可在设置页关闭）；启动失败静默降级。已安装页与诊断页可手动检查，共享同一状态。
  - **检查口径**：`mise outdated --global --json` 处理范围内更新；精确 pin 按工具版本线规则（Maven/Python/Rust/Bun/pnpm 为 `major.minor`，Node/Java/.NET 为 major，Java 带 edition）调用 `mise latest` 求同线目标；跨版本线候选由 `outdated --bump` 的最新总体版本给出、单独列出且默认不选。
  - **目标版本与主次展示（ADR-0056）**：概览「需要处理」只统计当前范围升级项并列出目标版本；跨版本线以无底色次要提示（概览）或次级文字行（已安装卡片）呈现，不计入待处理项数。升级弹层与诊断页把其他版本线折叠为默认关闭的分组，仍默认不选。
  - **单工具指引（ADR-0056）**：点击已安装卡片上某个工具的「升级」或「查看新版本线」时，弹层只显示该工具对应目标的指引（单工具模式无复选框、无其他工具）；概览/诊断页的全局入口才打开多项选择。
  - **忽略升级提示（ADR-0056）**：概览主提醒、次要版本线提示与已安装卡片升级行均可「忽略」当前目标版本；记录保存在 `config/updates.json` 的 `ignoredUpdates`（`schemaVersion` 2），同一目标不再出现，目标更新后自动重新提醒；设置页「工具更新」列出已忽略条目并可「恢复提醒」，概览在存在忽略项时提供管理入口。界面不会把「全部已忽略」显示成「最新版本」。
  - **一键升级**：`UpgradeDialog` 先出只读计划（命令、目标版本、配置请求变化、目标文件、下载源），确认后串行执行、流式日志、可取消；执行前重读快照并校验目标未过期。范围请求用 `mise upgrade --global <tool>`（不改配置）；精确 pin 默认保持锁定（`mise use --global --pin`），显式选择「升级后跟随 X 线」才迁移为版本线（`mise upgrade --global <tool>@<line>`）；跨版本线（如 Maven 3.9 → 3.10、Node 24 → 26）必须显式勾选。执行不使用 `--bump`。
  - **安装侧**：工具详情按行给动作——具体版本（全部/稳定版）默认「锁定此版本」，有规则时另给「跟随 X 线」；LTS 视图主操作「跟随 X 线」、次操作「锁定此版本」。全局版本线安装先 `mise install` 拉取该线最新，再 `mise use --global` 写入请求，避免复用旧补丁；计划文案说明目标在执行时解析。设为默认若会把版本线改为精确版本，计划弹层会提醒。
  - **历史**：升级结果写入 `kind = "upgrade"`，版本记目标版本。
- 旧版只读检查命令 `check_outdated` 保留兼容；新界面统一使用 `check_tool_updates`。
- 操作历史（M4-05，ADR-0030）：安装与批量结果写入本机 SQLite，默认 5 条、可展开到最近 20 条、清空（二次确认）、导出 Markdown；损坏时报错并停用写入，不删库不重建。
- 应用自身更新（M5-03，ADR-0032）：公钥入库、检查/下载/安装三分离、端点强制 HTTPS；本地端到端验到「下载并通过签名校验」。

界面与工程

- 交互改版（M7，前端 + 文档，命令层仍 28 条、`crates/mise-core` 零改动）：
  - 安装与已安装拆成两页（ADR-0039）：「安装」只做 registry（每行标「最新版」，动作为「装这一个」「加入清单」「选版本」）；「已安装」按工具名分组、组内激活优先，每行一个动作（当前全局默认 / 设为全局默认 / 安装此版本）。`RegistryPicker` 由首启与安装页共用（ADR-0036）。
  - 已安装版本不再进清单；激活走「已安装」页的「设为全局默认」，与「装这一个」共用 `PlanDialog`（先出计划、确认后执行）。
  - 未安装工具可打开工具详情，选发行版与版本；版本列表支持本地过滤与「再加载 40 个」，发行版按版本数排序（M7-05）。
  - 安装清单只剩一个主操作「统一安装」；项内为「只装这一项」「改版本」「移除」（ADR-0038）；「改版本」是原子替换并保留范围与来源（ADR-0037）；移除后 8 秒可撤销。
  - 需确认项前置到顶部风险条；批量确认把需确认项单独分组，勾选「我已确认这 N 项」后才能执行。
  - 概览重做成三段（2026-12-09）：工具格（图标 + 名称 + 生效版本）成为主视觉，统计条改为工具 / 版本 / 未激活 / 配置管理，doctor 告警由 `warningSummary()` 翻成「结论 + 后果」并可整行点进诊断页；四张等宽统计卡与「下一步」横幅已删除。
  - 诊断页重做为五段（M7-22，ADR-0044）：需要处理 / 环境 / 更新 / 工具版本 / 操作历史；七张同权重卡片与逐卡能力说明取消，证据收进折叠区。
  - 目录选择（M7-24，ADR-0046）：设置页两个位置字段、首启 `.install-path`、项目页扫描目录都加「浏览…」；`DirectoryButton` + `directoryDialogOptions` 统一参数（只选目录、单选、当前值优先作为起点），新增 `tauri-plugin-dialog` 并只开 `dialog:allow-open`。设置页两列会把输入框压到 260px，改单列（实测 856px）。
  - 批量进度与日志（M7-26，ADR-0048）：进度行按任务替换、完成时清理；新增字节进度条；日志行分历史与进度两档。
  - 子进程隐藏窗口（M7-25，ADR-0047）：`process::hidden_command` + `CREATE_NO_WINDOW`，11 处调用统一入口；安装位置拒绝应用自身目录（M7-27）。
  - 界面移除里程碑编号，版本号从侧栏脚注移到品牌区第二行（2026-12-09 侧栏重做后为「名称 + 版本」两行）；五个页面 lead 压到 ≤20 字，被删解释进 `?` 提示；术语表落在 `viewModel.ts` 的 `TERMS`。
  - 组合详情抽屉接入 `useDialogFocus`；`Hint` 移出按钮（修非法嵌套）；新增 6 个组件类并重建 styleguide；提示气泡改为 portal + `position: fixed`（不再被 `overflow` 裁剪）。
- 数据与位置（M10，ADR-0043）：应用数据收口到 identifier 决定的根目录，下分 `config/`（清单 / 网络 / mise 位置）与 `state/`（引导状态 / 历史）；0.1.x 摊在根目录的文件在启动时自动迁移，只搬不删、不覆盖，SQLite 的 `-wal` / `-shm` 一起搬。设置页新增「位置」：显示应用数据目录并可打开；可指定 mise 本体解压根（留空用平台默认，填写后检测优先用它）；可指定工具安装位置（`MISE_DATA_DIR`，留空完全不干预）。两者只注入子进程环境变量，不写 mise 配置。一键安装计划里可「更改安装位置」并按新位置重算。Windows 卸载时询问是否删除个人配置。
- 卸载（M9，ADR-0042）：已安装卡片**只显示当前生效的一个版本**（默认 → 已安装 → 配置声明的那个），多版本记在卡片右上角（`3 个版本`）。版本管理（工具详情）列出全部版本：未生效的「设为默认」，已安装的可「删除」，**当前生效的删除禁用**并说明原因；工具级卸载在卡片脚（「卸载 / 卸载全部」）。弹层写清命令、将删除的目录、默认版本警告与其他配置警告。配置移除是可选项：版本级默认不勾（不勾会说明「以未安装留在列表里，下次安装会重新下载」），工具级默认勾选；勾选后追加 `mise unuse --global`，版本级按配置里的原始请求匹配，工具级移除全部请求。先卸载、成功后才改配置；不碰项目文件；执行前重新取快照重算计划。版本管理里删除成功只更新抽屉内列表，关闭抽屉后才重读快照。
- 网络与下载源（M8，ADR-0041）：设置页分代理 / 下载源 / 连通性三块；代理三态（跟随环境 / 不使用 / 自定义），下载源二态（直连 / 国内镜像），按工具覆盖只对 node / go / python / rust / github 出现，java 标「仅代理」。全部通过子进程环境变量注入，**不写 mise 配置**；保存后下一次安装立即生效。mise 本体改为官方 CDN 优先（`VERSION` → `SHASUMS256.txt` → zip），失败回退 GitHub，两条通道都校验 SHA-256。下载失败的错误旁给「启用国内镜像并重试」；计划、批量计划、批量进度与一键安装进度都显示本次下载源。
- 主题切换（2026-12-09）：顶栏图标按钮按「跟随系统 → 浅色 → 深色」循环，选择存 `localStorage`（纯界面偏好，不写 mise 配置）；首帧在 `index.html` 解析，避免闪白/闪黑；`theme.ts` 的纯函数有单测。
- 侧栏导航（2026-12-09 重做）：品牌区改成「名称 + 版本」两行，导航项补 16px 线稿图标并按任务分「工具」（安装 / 已安装 / 组合模板）与「环境」（项目 / 诊断）两组，「概览」作为首页不挂标签；分组与顺序只在 `appTypes.ts` 的 `NAV_GROUPS` 定义，侧栏与面包屑同源。已安装数量从「· 7」后缀改为右侧 `.nav-count` 徽标；选中态为浅底 + 1px 内描边 + `--primary` 图标。免责说明从品牌旁的 `UNOFFICIAL` 英文徽章改为页脚中文陈述句；页脚删掉常驻的「写配置前一定先展示计划」说明（计划弹层已讲）。图标在 `components/NavIcon.tsx`（24 网格 / stroke 1.8 / currentColor）。
- 已安装页分类（2026-12-09 改）：筛选从 mise 内部状态（多版本 / 无配置引用 / 未安装）改为**工具用途分类**，与安装页同一套 `ToolCategory`；`toolCategory()` 查精选目录，未收录归「其他」，`installedFilterOptions()` 只输出有工具的分类（本机 `全部 7 / 语言 4 / 工具链 2 / 其他 1`）。原分档在本机分别只有 1 / 1 / 0 项，等于空筛选。
- 提示气泡（2026-12-09 重做定位）：`Hint` 改为 portal + `position: fixed`，坐标按锚点计算并夹进最近的可滚动容器，上方放不下自动翻下；滚动/改变窗口尺寸时收起。原先的 `absolute + left:50%` 会被 `.content` / `.stat small` / `.table-wrap` 的 `overflow` 裁掉，靠边时还会越出视口。
- 设计系统（D-01~D-03，ADR-0015）：`ui/` 三层样式（tokens / base / components），明暗令牌成对，跟随系统主题；`check-design` 拦颜色字面量、<12px 字号、`!important` 与样式指南不同步。
- 文案策略（M6-01 / M6-04，ADR-0035）：解释性内容进 `?` 提示（`.hint`，`Hint.tsx`，悬停与键盘聚焦都出气泡、`aria-describedby` 关联），页面正文只留「做什么」。
- 契约与测试：`cargo test -p mise-core` 168 项通过 + 10 项夹具；`pnpm test:ui` 108 项通过；另有 5 项真实环境测试默认 `#[ignore]`（`live.rs` 4 项 + 一键下载 1 项），用 `-- --ignored` 按需运行。
- 打包与签名（M5-04，ADR-0033）：NSIS 按用户安装、无需提权、带中英语言选择；自签名 + DigiCert 时间戳；产物 4,148,296 字节（约 3.96 MiB）。
- 开发工具：`pnpm preview:ui`（1421）用示例数据跑同一套组件，不调用 mise、不写草稿；`check-desktop.mjs` 走 CDP 做真机断言并出截图；`check-docs` / `check-version` / `check-design` / `check-prototype` 进 `pnpm check` 与 CI。
- 原型 `docs/design/prototype.html` 可独立打开走通全流程；M0 已签收，页面结构冻结，视觉停留在 M0、不随设计系统回写。

**不能做什么**

安装与执行

- 单项安装是阻塞命令，没有实时日志（只有结果与输出尾部 40 行 / 8000 字符）；流式与取消只在批量路径。
- 没有并行安装：N 项耗时线性叠加（日志归属与资源控制优先）。
- `ls-remote` 只有 30s 超时，界面没有「取消远端查询」入口。
- 取消或失败后 mise 可能留下半个版本目录，需手工 `mise uninstall <tool>@<version>`，界面不提供清理。

清单与预检

- 清单项的版本/发行版只能在工具详情改；抽屉内只能移除后重加。
- 没有「清空全部」与撤销；损坏态只能手工修文件后「重新读取」。
- 草稿只在应用加载时读取，不监听外部修改。
- 预检结论只对当前 `mise ls` 快照成立，无自动失效标记。
- 版本比较只比数字核心，`1.0.0-beta.2` 与 `1.0.0` 视为不同版本，不排序预发布；复用以 `install_path` 为准。
- 工具详情每个发行版只列最新 40 个版本，不能二次搜索或分页。
- 装完不清空清单（徽标变「复用」）。

网络

- 镜像只影响本应用发起的安装：终端里的 `mise install` 不受影响（环境变量只注入子进程）。要让终端也走镜像，需要自行写 `[settings]`。
- Java 没有可替换的下载源，只能走代理；.NET 运行时同理（`dotnet.registry_url` 只影响包，不影响运行时）。
- asdf 插件自行发起的 `curl` 不受 `url_replacements` 影响（mise 文档明确），这类工具即使开了镜像也可能失败。
- 代理只支持 `http://` / `https://`；本应用下载器未开 socks 特性，填 `socks5://` 会在保存时被拒。
- 第三方 GitHub 加速默认关闭，可用性不保证；镜像只改地址，不额外校验内容（mise 自己的 checksum 仍在）。

界面与平台

- 托盘未实现（`src-tauri` 无 TrayIcon）；页面结构已冻结，新增需先写 ADR。
- M7 改版只做了构建与纯逻辑校验：`check-desktop` 未跑、浅色主题未逐页复核、未做 axe 对比度实测（M7-10）。
- `check-desktop.mjs` 仍按旧结构写：M7-11 拆页后「安装」页已无表格、已安装行不再有「加入清单」；M7-15 后清单项也没有 `[data-basket-scope].on`、`.basket-note`、`[data-basket-install]`（改成 `.switch[aria-checked]` 与 `data-basket-remove`）。脚本不在 CI，`pnpm check` 不受影响，但 M7-10 必须重写这些段落。
- 「跟随系统」在 `.mise-ui/tauri.cdp.conf.json` 启动的窗口里恒为深色：该调试配置把窗口 `theme` 固定成 `Dark`，`prefers-color-scheme` 因此始终报深色。要验证跟随系统，用不带 `--config` 的 `pnpm tauri dev`。
- 图标仍是 `>_` 占位资产。
- macOS/Linux 只过了 CI `cargo check`，无真机运行时验证；CSP 只在 Windows 打包产物上验证（dev 模式不注入）。
- 无组件级前端测试；无屏幕阅读器实测；浅色主题未逐页重跑 CDP 断言。

发布

- Release 说明必须事先写进 `docs/RELEASE-NOTES-<version>.md` 并提交，缺文件时 release job 直接失败；`workflow_dispatch` 没有 tag，不能用来发版。v0.2.0 起按 tag 读取发布说明；v0.1.0 仍是旧的内联文本。
- 自动更新真实端点未验证：当前发布工作流不产出 updater `latest.json` 与签名，应用内更新只验证到本地检查 / 下载 / 验签；真实安装替换与回滚仍待补。
- 三平台产物均未签名，SmartScreen / Gatekeeper 仍会拦截首次运行（ADR-0033，已接受的代价）。

## M0 签收记录

```text
Date: 2026-12-08
Confirmed by: 产品负责人（仓库所有者）
Basis: docs/design/prototype.html（15 张原型截图）、桌面壳三页真实数据截图、CDP 验收记录
```

确认范围：

1. **工具优先**：单工具安装先于推荐组合。
2. **预设非套餐**：只带入清单，不直接安装、不要求整组。
3. **统一清单**：逐项可改版本、发行版、范围（全局 / 仅安装）。
4. **首启不强制**：可跳过挑选、可只装一个。
5. **更新按安装方式分派**：WinGet 安装不展示无效的 `self-update`。
6. **项目页 v0.1 只读**，允许复制建议命令（ADR-0013）。

同时决定：仓库**公开**；产品名与仓库名继续使用 `mise-ui`。

冻结：页面结构与导航（概览 / 工具 / 推荐组合 / 项目 / 设置 / 首启 / 托盘）。新增大块页面需先写 ADR。其中**设置已在 M8 实现**（网络与下载源），托盘仍未实现、导航里不出现。

签收时未决，后续处理：Windows 包格式 → NSIS（M5-04）；代码签名预算 → 不申请证书，自签名发布（ADR-0033）；图标品牌资产 → 仍未决；组件级前端测试 → 仍未决。

## Next actions

1. **M11-06 真实升级执行验证**：在隔离的 `MISE_CONFIG_DIR` / `MISE_DATA_DIR`（或可安全升级的全局工具）实际执行一次同线升级与精确 pin 迁移，核对 `mise.toml`、lockfile、旧版本清理与历史；不改用户真实配置。跨版本线展开全部中间线、Go `prefix:` 规则另记 Known gaps。
2. **M10 收口**：在打包产物上验一次卸载询问（M10-03）；真机过一遍首启「更改安装位置」（M10-04）；结果写回本节与 Verification。
3. **M8-05 干净环境验证**（由用户执行）：无代理装 mise → 受限网络下切国内镜像装 node / python → 确认 Java 提示「仅代理」；结果写回本节与 Verification。
4. **M7-10 收口**：补/更新 `check-desktop` 断言（现含更新入口/目标版本/升级弹层，旧诊断结构断言需同步），浅色逐页截图与 axe 复核；未跑不得标 Done。
5. **M5-05 发布收尾**：v0.1.0 与 v0.2.0 已发布；仍需干净 Windows smoke test（[notes/smoke-test-clean-windows.md](notes/smoke-test-clean-windows.md)）与 M5-03 install/回滚真实端点验证。

## Verification

2026-12-25 升级提示修正（PR #35，ADR-0056）与 v0.2.0 发布：

```text
pnpm check:all → 通过（fmt / rules / docs / version 0.2.0 9 处 / design / prototype / build / test:ui 161 / test:core 274 + 7 ignored / check shell）
预览（真实浏览器浅色 + 深色）→ 单工具升级弹层、单工具新版本线、概览主次提示、折叠分组、忽略后隐藏、设置页恢复提醒均实际打开核对
Tauri dev（真实 mise 2026.12.4）→ 应用启动成功；未执行升级写入
PR #35 / #36 必需检查通过（docs / prototype、web build、rust core、desktop shell (windows)）
发布 run 51771541600 → 首次 macOS (Intel) 排队被取消；`gh run rerun --failed` 后 attempt 2：Linux / Windows / macOS (Apple Silicon) / macOS (Intel) 全部 success
GitHub Release v0.2.0 → published（2026-12-25T10:40:44Z），5 个资产；正文与 `docs/RELEASE-NOTES-0.2.0.md` diff 为空
Windows 安装包本地复核 → 4,898,785 B；sha256 b844a12e6446b76a4c597a54766c70ed691f019f82ad664094f753493f58dce4 与 Release digest 一致；Authenticode Status=NotSigned
未执行：干净 Windows VM 安装 smoke test、macOS/Linux 真机运行、M11-06 真实升级写入、updater 真实端点（latest.json 未发布）
```

2026-12-21 M11 评审阻塞 + P1 修复（分支 `fix/updates-blockers`，ADR-0055）：

```text
pnpm check                          → 通过（docs / version / design / prototype / tsc + vite build / cargo check）
pnpm test:ui                        → 159 passed / 0 failed（新增 updateErrorVisible、upgradeConfigNotes 2 项）
cargo test -p mise-core             → 262 passed + 10 fixtures passed / 0 failed；7 ignored（lib 2 + live 5）
cargo test -p mise-ui --lib         → 2 passed / 0 failed（新增升级槽位 panic 复位）
cargo fmt --all -- --check          → 通过
新增离线夹具单测（updates-ls / updates-outdated / updates-outdated-bump / updates-latest）覆盖：
  版本线跨线候选、Exact/Line/Request 计划、stale 校验、取消、部分失败、配置备份恢复、Python cpython/pypy、
  降级拒绝、latest 总预算、run_collect 大 stderr/超时/外部取消/仅 flag 取消/spawn 前取消/spawn 失败
```

2026-12-17 DEV-01 · `pnpm check:all` 通过（范围测试 11、UI 157、Rust 232 + 10 夹具、格式、规则、前端构建与本机桌面检查）。隔离仓库用 `git merge-tree` 重演 #30/#31，保留其他改动，仅停止每分支改 STATUS 并拆分 CHANGELOG 时，冲突从 2 个文件降到 0。工作流 YAML 解析通过，`node tools/check-scope.mjs --ci` 对 25 个合并提交模拟 PR、push、手动触发共 75 组；按现有六作业基准，PR 作业数由 150 减为 107。未测远端耗时。

2026-12-17 版本号脚本 `tools/check-version.mjs`：

```text
node tools/check-version.mjs               → version check ok (0.1.0, 9 locations)
失败例（apps/desktop/package.json 临时改 9.9.9）→ exit 1：
  version check failed:
  - apps/desktop/package.json: expected 0.1.0, actual 9.9.9
--sync 自测（源头临时改 0.1.1）→ version sync ok (0.1.1, 9 locations)；
  9 处同步后 git diff 仅版本号变化；--sync 0.1.0 → version sync ok (0.1.0, 9 locations)，全部恢复 0.1.0
pnpm check                          → 通过（docs 29 个 markdown；version 0.1.0 9 处；design 37 对令牌；prototype 137.4 KB；tsc + vite build）
pnpm test:ui                        → 150 passed / 0 failed
cargo test -p mise-core             → 217 passed + 10 夹具 / 0 failed（6 ignored：lib 2 + live 4）
cargo test -p mise-ui --lib         → 1 passed / 0 failed
cargo fmt --all -- --check          → 通过
```

2026-12-17 发布说明不再写死 v0.1.0（`.github/workflows/release.yml` 按 tag 读取 `docs/RELEASE-NOTES-<version>.md`）：

```text
pnpm check                          → 通过（docs 29 个 markdown；design 37 对令牌；prototype 137.4 KB；tsc + vite build）
pnpm test:ui                        → 150 passed / 0 failed
cargo test -p mise-core             → 217 passed + 10 夹具 / 0 failed（6 ignored：lib 2 + live 4）
cargo test -p mise-ui --lib         → 1 passed / 0 failed
cargo fmt --all -- --check          → 通过
release.yml 读取步骤（Git Bash 本地模拟）：
  - v0.2.0 + 临时 RELEASE-NOTES-0.2.0.md → exit 0；GITHUB_OUTPUT 的 body 与文件逐字节一致、不含 0.1.0
  - v0.9.9（文件不存在）→ exit 1，报错点名 docs/RELEASE-NOTES-0.9.9.md 并指向 docs/RELEASING.md；输出为空
  - ref=main（workflow_dispatch）→ exit 1，报错说明只能由 v* tag 触发
  - grep '0\.1\.0' .github/workflows/release.yml → 0 处
```

2026-12-17 工具更新与一键升级（M11，ADR-0052~0054）：

```text
cargo test -p mise-core → 232 passed + 10 fixtures passed；5 项 ignored live（新增 M11 真实检查/只读计划 1 项）
cargo test -p mise-ui --lib → 1 passed
cargo check -p mise-ui → 通过
pnpm test:ui → 157 passed（新增 updateSummaryText/updateTodoNote、默认/互斥选择、精确 pin 默认锁定映射、计划/事件折叠 7 项）
tsc --noEmit / vite build → 通过
node docs/design/build.mjs → styleguide.html 重建；check-design → ok（37 对令牌；颜色字面量 0；字号 <12 0；!important 0）
真实 live（只读，真实全局配置）→ check_tool_updates：
  items: java temurin-25.0.4+101.0.LTS → temurin-25.0.5.1+2.0.LTS（Exact, line=temurin-25）
         node 24.21.0 → 24.24.0（Exact, line=24）
         pnpm 12.7.0 → 12.29.0（Line）
  line_candidates: maven 3.9.16 → 3.10.3（3.9 → 3.10）；node 24.21.0 → 26.15.0（24 → 26）
  plan_upgrade：Request → mise upgrade --global pnpm；Line → mise upgrade --global node@24；
                Exact → mise use --global --pin ...；跨线 → mise upgrade --global maven@3.10；均不含 --bump
预览（pnpm preview:ui 1421，真实浏览器 1920×922）→ 启动后概览出现更新待办；升级弹层可切换精确 pin 策略、
  选择跨线候选、生成计划（写入配置 2 项）并模拟事件流到完成；已安装页目标版本/新版本线、诊断手动检查、
  设置开关与工具详情「跟随版本线/精确锁定」均实际打开核对
真机 Tauri dev（CDP 9223，真实 mise 2026.12.4，深色）→ 启动自动检查真实全局配置，概览显示
  「3 项可升级 · 2 个新版本线可用」；升级弹层真实只读计划显示 java/node/pnpm 命令与目标配置；
  诊断页手动检查成功；设置页显示 config/updates.json 路径与默认开启开关；真实 mise.toml 前后一致
未执行：确认真实升级（会改写用户全局配置）；M11-06 待隔离环境；未跑 axe 与全量 CDP 回归；既有 check-desktop 脚本旧断言未更新
```

2026-12-10 v0.1.0 发布与导航调整：

```text
测试 → test:ui 150 passed；cargo test -p mise-core 217 passed；cargo test -p mise-ui --lib 1 passed
校验 → tsc / vite build / check-docs / check-design / check-prototype 通过
截图 → app-overview / app-tools / app-basket / app-diagnostics 重生成（导航显示「浏览」，页脚轻量入口）
发布 → .github/workflows/release.yml：macOS（aarch64 + x86_64）/ Ubuntu 22.04 / Windows，tag v0.1.0 触发
```

2026-12-10 三目录模型（M7-31，ADR-0051）：

```text
cargo test -p mise-core → 217 passed；cargo test -p mise-ui --lib → 1 passed；test:ui → 150 passed
tsc / build / check-design / check-docs → 通过
首启位置表单 → 默认三行（本体 / 工具 / 配置）；根目录 D:\mise → D:\mise\mise-data、D:\mise\mise-config
安装 done → configDir / configChanged / configCopied；设置页新增配置文件位置
```

2026-12-10 环境同步（M7-30，ADR-0050）：

```text
cargo check -p mise-ui → 通过；pnpm --filter @mise-ui/desktop exec tsc → 通过
首启一键安装 → done 事件带 dataDir / dataChanged / shimsChanged；完成页写明写入内容
设置页 → locationDirty 时「同步到用户环境」禁用；保存后两次点击写 HKCU 的 PATH / MISE_DATA_DIR
目标机 → 需新开 PowerShell / cmd 验证 mise list 不再 (missing)、cmd 能找到 mise
```

2026-12-10 清单收敛与 shims PATH（M7-28/M7-29，ADR-0049）：

```text
pnpm test:ui → 150 passed（basketAfterBatch 只删成功项；done 带 succeededKeys）
cargo check -p mise-ui → 通过
预览（4 项批量）→ 成功后清单项减少，失败/取消项保留
诊断页（shimsOnPath=false）→ 出现「把 shims 加入用户 PATH」，二次确认后写 HKCU
```

2026-12-10 子进程与批量进度（M7-25~M7-27，ADR-0047/0048）：

```text
pnpm test:ui → 148 passed（进度替换、parseBatchProgress、batchLogKey、完成清理）
cargo test -p mise-core → 216 passed；cargo test -p mise-ui --lib → 1 passed
预览（1280×900，4 项）→ 运行态 1 条进度行 / 6 条普通行；第 4 项时 3 项完成、1 条进度行、共 10 行；
                          下载条 34%，文案「48 MB / 141 MB · 92 kB/s」
真机（dev + CDP）→ plan_mise_download 对 target/debug 与 target/debug/mise 均拒绝；target 放行
```

2026-12-10 目录选择（M7-24，ADR-0046）：

```text
pnpm test:ui                 → 145 passed（新增 directoryDialogOptions：单选 / 标题 / 起点兜底）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
vite build                   → 69 modules，JS 467.51 kB（gzip 153.08 kB），含 dialog 动态 chunk 1.25 kB
tauri dev 真机（1280×800，CDP）→ 设置页：.settings-fields.paths 单列，两个输入框 856px、按钮 52px，
                               内容区无横向溢出；点击「浏览mise 本体位置」→ 按钮「打开中…」，无错误
                               项目页：输入框 780px，「浏览…」+「扫描目录」78px，同处一行
```

2026-12-10 PATH 顺序提示降级（M7-23，ADR-0045）：

```text
pnpm test:ui                 → 144 passed（新增 isAdvisoryWarning / warningCounts；
                               environmentIssues 覆盖「只有顺序提示 → 空列表」）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
桌面壳（真实 mise 2026.12.4，1080×680，浅色）→ 诊断页「需要处理」2 项 → 1 项（只剩 mise 2026.12.5）；
                               概览待办去掉 PATH 顺序（不计安装清单时只剩 mise 更新）；
                               配置行「1 个生效 · 1 条告警 · 1 条提示」；
                               证据区出现「顺序提示只说明本应用进程的 PATH…which node / where node」；
                               无横向溢出
未跑：node tools/check-desktop.mjs —— 脚本仍按旧诊断结构断言，留 M7-10 一起改
```

2026-12-10 诊断页重构（M7-22，ADR-0044）：

```text
pnpm test:ui                 → 142 passed（新增 updatePathNote / parentPath / shellModeBrief /
                               environmentIssues / shellNameValue / 告警前缀 6 组）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
pnpm --filter @mise-ui/desktop build → 通过（gzip 151.7 kB）
node docs/design/build.mjs   → styleguide.html 103.3 KB（新增「事实行」示例）
node tools/check-design.mjs  → ok（37 对令牌；颜色字面量 0；字号下限 12px；!important 0）
预览（CDP，示例数据，1280×800 / 900×900）→ 五个面板：需要处理 / 环境 386px / 更新 199px /
                              工具版本 105px / 操作历史 342px；问题动作 open=true 且滚到 top=56；
                              检查更新出 2 行并带「去安装页升级」；更新计划在行下展开
                              （mise self-update / 确认 / 取消）；无横向溢出；浅色与深色均核
桌面壳（真实 mise 2026.12.4，1080×680，浅色）→ 需要处理 2 项（mise 2026.12.5、PATH 顺序 39 个目录）；
                              环境 1 个配置文件生效 · 2 条告警；告警折叠 42 行，容器 218/875 可滚；
                              整页 1390px，无横向溢出
未跑：node tools/check-desktop.mjs —— 脚本仍按旧诊断结构断言，留 M7-10 一起改
```

2026-12-10 数据收口与 mise 位置（M10-01~M10-04）：

```text
cargo test -p mise-core --lib → 215 passed（新增 paths 5 项、location 10 项）
pnpm test:ui                  → 136 passed
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
pnpm --filter @mise-ui/desktop build → 通过（gzip 150.3 kB）
node tools/check-design.mjs   → ok；styleguide.html 重建
真机迁移（文件系统）→ 启动后根目录只剩 config/ 与 state/；basket.json 内容与迁移前一致
                    （java 一项）；ui-state / network / history 均在新位置
真机位置页（CDP）→ dataRoot 与 mise.json 路径正确；mise 当前数据目录显示来自系统环境变量
                    的 E:/workspace/Env/Mise/data；保存按钮初始禁用
真机注入（CDP）→ 保存 dataDir 后 detect_mise.dataDir 立即变为新值，cacheDir 仍为系统值；
                  清空后恢复原值
真机安装位置（CDP）→ plan_mise_download({installRoot}) 返回
                    binDir=<root>\mise\bin、alreadyInstalled=false、source=cdn；
                    相对路径被拒；reveal_path 对相对/不存在路径给出明确错误
未验证：NSIS 卸载钩子（需要打包产物）；首启向导的位置输入 UI（需要未装 mise 的环境）
```

2026-12-10 已安装卡片单版本 + 版本管理（M9-02 改版）：

```text
pnpm test:ui                → 136 passed（installedGroupNote 文案改为「2 个版本 / 2 个版本 · 未设默认」）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
node tools/check-design.mjs  → ok；styleguide.html 重建
真机卡片（CDP）→ 7 个工具每张卡只有 1 行版本；java 卡 meta「3 个版本」+ 脚「卸载全部 / 管理版本」，
                  单版本工具脚为「卸载 / 管理版本」
真机版本管理（CDP）→ java 三行：默认行「使用中 + 删除(disabled)」，其余「设为默认 | 删除」；
                  行高 44–45px；路径只留 title；浅色/深色均核
真机嵌套（CDP）→ 抽屉内点「设为默认」打开计划弹层：Esc 只关弹层、抽屉仍在；再 Esc 关抽屉
真机删除链路（CDP）→ 装 jq@1.7.1 + jq@1.8.2（均无配置来源）→ 抽屉删 1.7.1 → 结果「已卸载 jq@1.7.1」
                  → 抽屉列表剩 1.8.2 → 关闭抽屉后卡片 meta 消失、脚变「卸载」→ `mise ls jq` 只剩 1.8.2
                  → 清理后再 `mise ls jq` 为空
```

2026-12-09 卸载（M9-01~M9-03）：

```text
cargo test -p mise-core --lib uninstall → 11 passed（版本级/全部、配置请求匹配、
                              手动安装、项目来源、未确认拒绝）
pnpm test:ui                → 136 passed
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
node tools/check-design.mjs  → ok
真机 jq（CDP）→ 安装 jq@1.8.2（无配置来源）→ 版本行卸载 → 计划仅 `mise uninstall jq@1.8.2`
              → 确认后结果「已卸载 jq@1.8.2」，关闭后卡片消失，`mise ls jq` 为空
真机 java（CDP）→ 单版本计划含默认版本警告与配置勾选（默认不勾）；勾选后出现
              `mise unuse --global java@temurin-25.0.4+101.0.LTS`，取消后消失；
              工具级「卸载全部 java」默认勾选，第二步 `mise unuse --global java`
```

2026-12-09 网络与下载源（M8-01~M8-04）：

```text
cargo test -p mise-core     → 185 passed（网络模块 17 项：代理三态、镜像变量、单工具覆盖、
                              GitHub 前缀互斥、校验、探测目标去重、损坏恢复）
cargo test -p mise-core --lib cdn_release -- --ignored → 通过（真实网络：VERSION 2026.12.5、
                              SHASUMS256.txt 命中 windows-x64.zip、资产地址在 mise.jdx.dev）
pnpm test:ui                → 136 passed（新增 looksLikeNetworkError、toolSourceNote）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
pnpm --filter @mise-ui/desktop build → 通过（gzip 146.6 kB）
node tools/check-design.mjs  → ok（37 对令牌；颜色字面量 0；字号下限 12px；!important 0）
真机设置页（CDP）→ 直连 6 行「官方源 / 仅代理」；切国内镜像后 node=国内镜像 · npmmirror、
                  go=阿里云、python=npmmirror、rust=中科大、github=未覆盖；Node 单工具改回
                  「官方源（已关闭镜像）」；保存后重开保持；配置路径显示 network.json
真机探测（CDP）→ 并发 2s 完成 6 行：mise 206/970ms、GitHub 206/417ms、Go 206/286ms、
                  Python 206/273ms、Rust 200/1170ms、Node 镜像 206/399ms
真机失败帮助（CDP）→ 自定义坏代理 + 清空 java 缓存后加载版本：抽屉出现「下载被网络中断」、
                  原始错误与两个按钮；「网络设置」跳转设置页并关闭抽屉；缓存已恢复
真机下载源（CDP）→ 计划弹层「下载源：国内镜像 · npmmirror」；批量计划逐项标注
                  （go=阿里云、node=npmmirror），「复用」项不标注
镜像可达性（直连）→ npmmirror node 302→CDN、阿里云 Go 200、npmmirror python-build-standalone
                  302→CDN 且资产 206、中科大 rust-static 200、mise.jdx.dev VERSION/SHASUMS/zip 200
```

2026-12-09 发行版选择器（M7-21）：

```text
pnpm test:ui                → 134 passed（移除 editionSummary 的两条断言）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
node docs/design/build.mjs   → styleguide.html 重建
node tools/check-design.mjs  → ok（37 对令牌；颜色字面量 0；字号下限 12px；!important 0）
真机 java 详情（CDP 量测 + 键盘）→ 触发按钮 32px / 419px 宽；弹层 280px 上限、53 个选项、
                          搜索框 32px；输入 "tem" 后剩 2 项；↓ + Enter 选中 temurin-jre
                          并列出 40 行；Esc 只关列表（抽屉仍在，焦点回触发按钮）；
                          点抽屉其他位置关闭；选中后重开，选中项带勾且列表滚动到它
浅色 / 深色截图 → .mise-ui/select-light-final.png、select-dark-open.png、select-check.png
```

2026-12-09 概览页重做（工具格主视觉 + 统计条 + 告警翻译）：

```text
pnpm test:ui                → 136 passed（新增 warningSummary 三类告警 + toolBriefs 两条）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
node docs/design/build.mjs   → styleguide.html 88.0 KB
node tools/check-design.mjs  → ok（37 对令牌；颜色字面量 0；字号下限 12px；!important 0）
真机概览（CDP 整页 reload + 点击）→ 统计条 工具 7 / 版本 8 / 未生效 1 / 配置声明 7；8 个工具格（末格
                              「＋ 安装工具」）；告警「mise 有新版本 2026.12.5」「PATH 顺序有冲突 ·
                              有 39 个目录排在 mise 的 shims 之前」；点工具格 → 已安装、点告警 → 诊断、
                              点「打开清单」→ 抽屉、点末格 → 安装页
窄窗 860px（Emulation 覆盖）→ 统计条降两列、工具格两列（296px），content 无横向溢出
浅色 / 深色截图 → .mise-ui/overview-light.png、overview-dark.png、overview-narrow.png
```

2026-12-09 已安装页分类筛选（按工具用途分类）：

```text
pnpm test:ui                → 134 passed（新增「按用途分类 / 其他 / 0 项不出现」与「分类与搜索叠加」两条，
                              替换原四档断言）
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
真机已安装页（CDP 量测 + 点击）→ 全部 7 / 语言 4 / 工具链 2 / 其他 1；数据 / 基础设施 0 项未渲染；
                              语言视图 4 张卡且 java 仍显示 2 个版本；其他视图只有 github:can1357/oh-my-pi
浅色 / 深色截图 → .mise-ui/installed-cat-light.png、installed-cat-dark.png
```

2026-12-09 侧栏重做（导航图标 + 分组 + 品牌两行）：

```text
pnpm --filter @mise-ui/desktop exec tsc --noEmit → 通过
node docs/design/build.mjs   → styleguide.html 83.9 KB（移除已无引用的 .onboarding-reopen）
node tools/check-design.mjs  → ok（37 对令牌；颜色字面量 0；字号下限 12px；!important 0）
真机侧栏（CDP 整页 reload + 量测）→ 6 个导航行 + 1 个页脚动作，行高 32px、图标 16px、图标左轴 16px；
                              分组标签「工具」「环境」；面包屑「工具 / 安装」；aria-current 只落在当前页
窄窗 860px（Emulation 覆盖）→ 侧栏 176px，品牌两行与 7 个导航文字均无截断
浅色 / 深色截图 → .mise-ui/nav-light.png、nav-dark.png（人工核对选中态、计数徽标、页脚）
```

2026-12-09 M7 交互改版（M7-01~M7-09、M7-11~M7-13 代码落地）：

```text
pnpm test:ui                 → 116 passed / 0 failed（新增 replaceItem 2 条、preflightRiskNote、
                               editionOptions、registryMatchReason/Note、VIEW_META lead、主题 2 条）
pnpm --filter @mise-ui/desktop build → tsc --noEmit + vite build 通过
                               dist/assets/index-*.js 339.98 kB / gzip 102.51 kB
node docs/design/build.mjs   → styleguide.html 64.3 KB（新增 6 类示例）
node tools/check-design.mjs  → ok（36 对令牌；颜色字面量 0；字号下限 12px；!important 0）
真机主题按钮（CDP 只读探针 + 一次往返）→ light → dark，data-theme 与图标同步，已恢复原模式
真机新导航（CDP 只读探针）→ 概览 / 安装 / 已安装 · 7 / 推荐组合 / 项目 / 诊断；
                               已安装页 7 组 8 行、1 个「设为全局默认」、0 个「加入清单」；
                               安装页 24 行均有「最新版」，22 行有「装这一个 / 加入清单」
真机计划弹层（只读，点开即取消）→ 「将 java 设为默认」java@temurin-17.0.20+101 → mise use --global；
                                「安装 7z」7z@latest → mise use --global；两次均未执行写入
真机文案复核（CDP 逐页抓 6 个页面的可见文字）→ 安装页 24 行均为「最新版 + 安装 / 加入清单 / 选择版本」；
                                已安装页「N 个版本 · M 个默认」「默认 / 设为默认」；
                                计划弹层「安装 X」「将 X 设为默认」+「确认安装 / 确认切换」；
                                未再出现「装这一个」「挑一个」「工具页」「latest」等口语或内部写法
已安装页行设计（M7-14，CDP 量测 + 浅色/深色截图）→ 7 组 8 行，行高 37px；
                                版本号与组标题同一左轴（x=246）；默认行仅 java 组有 `--accent` 表面；
                                多版本组 2 行、其余 1 行；行内无发行版徽标、无路径行
工具详情抽屉（CDP 量测）→ 已安装 2 行按「默认在前」排序；路径单行省略（327/457），
                                `.version-body` 可收缩，无横向滚动
安装清单（M7-15，CDP 真机交互）→ 3 项均渲染为「标题 + 后果 + 开关」；关闭第 3 项开关后
                                头部变「3 项 · 2 项设为默认」、冲突提示同步变「2 个版本」；
                                再打开恢复「全部设为默认」，草稿已写回
已安装页工具管理（M7-16，CDP）→ 7 张卡片、两列 473px；卡高 162/200/141（同行等高，卡脚贴底）；
工具图标与描述（M7-17，CDP）→ 7 张卡：6 个 simple-icons 图标 + 1 个首字母（github:can1357/oh-my-pi → OH）；
                                描述 6 条来自 `mise registry`，未收录的工具不占位；安装页 registry 行同样带图标；
                                `pnpm test:ui` 126 项（新增图标/首字母 3 条）；包体 419.28 kB / gzip 137.89 kB；
                                筛选计数 全部 7 / 多版本 1 / 无配置引用 1 / 未安装 0；
                                「多版本」「无配置引用」均只留 java 且保留 2 行；「未安装」给空态与清空入口；
                                工具名 15px semibold 与版本号等宽 13px 形成层级；
                                深色下 `.seg` 选中项 `--raised` 0.30 > 轨道 0.245（此前 0.206 比轨道更暗）
提示气泡（CDP 真实鼠标 hover）→ 概览统计卡 / 工具页标题 / 表格列头三处：parent=BODY、
                               position=fixed，rect 均在视口内且夹在内容区（左 240 / 462 起）
安装页分类入口（M7-18，CDP）→ 首屏 5 张卡：语言 21 / 工具链 14 / 实用工具 23 / 数据 7 / 基础设施 15；
                               点「数据」进入 7 条清单（postgres…cockroach）并可返回；
                               搜索 pulumi（不在精选目录）命中 1 条；「浏览全部」40/1084 可加载更多；
                               浅色 / 深色均核对；`pnpm test:ui` 130 项
版本通道筛选（M7-19，CDP）→ node 886 个版本：全部 886 / 稳定版 882 / LTS 12；
                               LTS 列表 26.14.0 → 4.9.1 共 12 条，每条线一个最新补丁；
                               java temurin 130 个版本：LTS 5（25 / 21 / 17 / 11 / 8）；
                               python 无 LTS 约定：只有「全部 144 / 稳定版 114」，稳定版无预发布；
                               `pnpm test:ui` 134 项（新增通道 / 主版本 / 预发布 / 折叠 4 条）
未跑：node tools/check-desktop.mjs —— 按用户要求先看功能雏形，真机断言留 M7-10
未跑：浅色主题逐页复核、axe 对比度实测 —— 留 M7-10
```

2026-12-09 文档一致性审计（对照代码与文档）与合并：

```text
pnpm test:ui                 → 108 passed / 0 failed
cargo test -p mise-core 计数 → 168 可运行（源码 169 个 #[test]，1 个 #[ignore]）+ 10 夹具
invoke_handler 计数          → 28 条命令（含 plan_mise_download / install_mise_from_github）
node tools/check-docs.mjs    → ok（25 个 markdown，链接通过；清理后再跑一次仍 ok）
node tools/check-design.mjs  → ok（36 对令牌；颜色字面量 0；字号下限 12px）
冲突标记扫描                 → 0 处
pnpm check                   → docs / design / prototype / tsc + vite 全过（JS 331.23 kB / gzip 99.76）
PR #23 合并（squash）        → main @ f8fdc30；CI 六作业全绿
                               docs 7s / web 14s / rust core 16s / windows 1m40s / ubuntu 54s / macos 46s
```

2026-12-09 文案瘦身（M6-04）：

```text
pnpm --filter @mise-ui/desktop build → tsc --noEmit + vite build 通过
  dist/assets/index-*.js 331.23 kB / gzip 99.76 kB（瘦身前 332.05 / 99.79）
pnpm test:ui → 108 passed
node tools/check-design.mjs → ok
未跑 check-desktop：本轮只改文案与结构，新文案没有对应断言。
```

2026-12-09 首启重构与一键安装接入（M6-01 / M6-02 / M6-03）：

```text
cargo check -p mise-ui（src-tauri）→ 通过（新增 2 条命令）
pnpm --filter @mise-ui/desktop build → tsc --noEmit + vite build 通过
  dist/assets/index-*.js 332.05 kB / gzip 99.79 kB
pnpm test:ui → 108 passed（新增 formatBytes、首启引导句两条）
node tools/check-design.mjs → ok（颜色字面量 0；字号下限 12px；!important 0）
node docs/design/build.mjs → styleguide.html 57.7 KB（.hint 已纳入）
node tools/check-docs.mjs → ok
未跑：node tools/check-desktop.mjs —— 首启缺 mise 分支需要一台没有 mise 的机器。
```

2026-12-09 一键安装引擎（M6-03）：

```text
cargo fmt --all -- --check → 通过
cargo test -p mise-core → 168 passed（158 + mise_install 10）+ 10 夹具
cargo test -p mise-core --lib mise_install::tests::downloads -- --ignored
  → ok，15.7s：下载 mise-v2026.12.5-windows-x64.zip 91.8 MB
    → SHA-256 与 GitHub digest 一致（57e7f70b…b63d6e）
    → 解压出 mise.exe 270.9 MB（临时目录，未写 %LOCALAPPDATA%，未改 PATH）
该测试需能访问 github.com；本机需 HTTPS_PROXY=http://127.0.0.1:7897。
```

历史验证（M0–M5，已归档，逐次命令与输出见 `git log` 与对应 PR）：

| 日期 | 范围 | 结论 |
| --- | --- | --- |
| 2026-12-09 | 签名链路（M5-03 第一步） | 下载 → 验签通过；install/回滚未验 |
| 2026-12-08 | 六分支集成态（M3/M4/M5） | 158 单测 + 105 前端 + 真机 11 图全绿 |
| 2026-12-08 | 应用更新链路 | 版本不匹配被拒、正确载荷下载并验签 |
| 2026-12-08 | M2-01~M2-06 | 清单、预检、单项/批量安装、首启均在真机断言 |
| 2026-12-08 | 设计系统 D-01~D-03 | 负向注入 10px/`#ff0000` 被拦截 |
| 2026-12-08 | M1 收口 | 三页真实数据、CDP 控制台 0 错误 |

## Known gaps

- M11-06：真实升级写入尚未在隔离环境/安全工具上实际执行；真机只验证了启动检查、手动检查与只读计划，未点击确认（避免改写用户真实 `mise.toml`）。
- M11 评审列出的 P2/P3 小问题本轮按范围未处理（仅修 3 个阻塞 + 7 条 P1）；`state/upgrade-backups/` 备份文件目前无自动清理入口。
- 跨版本线目前只提示 `mise outdated --bump` 给出的最新总体版本线（本机 Maven `3.9.16 → 3.10.3`、Node `24 → 26`）；更早的中间版本线没有按需 `ls-remote` 分组展开。
- Go 暂不进入版本线规则表（`prefix:1.x` 语义尚未验证），保持精确锁定；表外工具同理。
- 项目配置、环境变量来源的工具不参与更新检查/升级；已安装版本的「设为默认」仍写精确版本（若当前是版本线，计划弹层会明确提醒会停止跟随版本线；不提供“保持版本线并选旧补丁”的替代动作）。
- `tools/check-desktop.mjs` 仍按旧诊断/导航结构断言，尚未更新 M11 的更新入口、目标版本与升级弹层断言；M7-10 一并收口。
- M10-03 的 NSIS 钩子只写了脚本与配置，**没有在打包产物上验证过**；`installerHooks` 的路径与宏名需要一次 `tauri build` 确认。
- M10-04 的「更改安装位置」只验证了后端计划链路，没有在未装 mise 的真机上看过展开/重算的实际交互。
- `dataDir` 只覆盖 `MISE_DATA_DIR`；`MISE_CACHE_DIR` / `MISE_CONFIG_DIR` / `MISE_STATE_DIR` 仍由 mise 自己决定（有意为之，避免一次改四个目录）。想全部收口需要用户自己设环境变量。
- 应用内没有「清空数据」入口：删除不可逆，只通过卸载器与文件管理器完成。
- 设置页同时存在「保存位置」与「保存」两个按钮：位置独立保存，文案已区分，但仍是两个动作。
- 卸载未写入操作历史（`history.rs` 只收安装与批量）；要补需要新的历史事件类型。
- 卸载是阻塞命令，没有实时日志与取消；输出只在结束后显示尾部。
- 只移除全局配置；项目配置里的请求只提示，不修改。
- 不支持批量卸载多个工具（只能在每张卡片上逐个操作）。
- M8-05 未做：没有干净 Windows，一键安装与「受限网络下装第一个工具」只在开发机上用坏代理模拟过；真实无代理环境未验。
- 设置页的「按工具覆盖」只覆盖精选能力表里的 6 个 id；`github:owner/repo`、`npm:`、`cargo:` 等后端没有独立行，统一落到「GitHub 资产」或「未单独配置」。这不是遗漏，是不猜后端。
- 探测是「能否拿到响应头」，不等于「能下完整个文件」；镜像返回 200 但限速/断流仍可能在安装时失败。
- 未实现「把镜像写入 mise 全局配置」的入口；终端用户需要自己抄配置（设置页只显示不写）。
界面

- 组合模板页仍是表格形态，与安装页 / 已安装页的卡片语言不一致；改名后语义清楚了，但视觉未统一（ADR-0040 明确不在该决策范围内）。

安装与执行

- 单项安装无流式日志；取消/失败可能留半个版本目录，无自动清理。
- 无并行安装；`ls-remote` 无界面取消（只有 30s 超时）。
- 清单无清空/撤销，损坏态无一键重置；草稿不监听外部变化。
- 预检只对快照成立；版本比较是启发式；复用只看 `install_path`。

未在真机验证

- macOS/Linux 只有 `cargo check`，无运行时验证；CSP 只在 Windows 打包产物上验过（macOS/Linux 的 `ipc://localhost` 未验）。
- BOM / 非 UTF-8 项目配置未验（非 UTF-8 会报 Io 错误，BOM 可能让首行 `[tools]` 识别失败）。
- 浅色主题未逐页重跑 CDP 断言；无屏幕阅读器实测。
- 「复制命令」只用 CDP 可信点击验过，未做真人操作验证。
- WinGet / Scoop / Homebrew 安装方式只有单测样本（本机是独立安装）。
- 应用内真实下载需要代理：本机访问 GitHub 必须走 7897，应用进程未配代理时 `mise install <新版本>` 会失败；这是环境限制，不是实现缺陷。

工程与流程

- 无组件级前端测试；UI 回归依赖 CDP 脚本与纯逻辑单测。
- 发布说明需人工维护 `docs/RELEASE-NOTES-<version>.md`；缺失时 release job 会失败（不会发出空说明）。
- `rusqlite` 的 `bundled` 需要 C 编译器（Windows = MSVC），空 target 冷跑 `cargo check` 约 3 分钟。
- CI 缓存按 ref 隔离：PR 缓存不能给 `main` 复用，合并后首次运行会重建一次。
- 文档改动会触发整轮 CI（含 Windows 约 105s），因为它们是 `main` 的必需检查；这是刻意取舍。

## Open decisions

| 问题 | 推荐 | 需要谁决定 |
| --- | --- | --- |
| 图标资产来源 | 当前为 `>_` 占位；公开发布前替换品牌资产 | 产品/设计 |
| 组件级前端测试 | 需要 DOM 断言时再评估 Vitest + Testing Library | 架构 |

已关闭：产品/仓库名（`mise-ui`）、仓库可见性（公开）、清单草稿持久化（ADR-0012）、项目页复制命令（ADR-0013）、发行版如何确定（ADR-0016）、预检如何分类（ADR-0017）、Windows 包格式（NSIS，M5-04）、代码签名（自签名发布、不申请证书，ADR-0033）、英文文档（`README.en.md` / `CONTRIBUTING.en.md` 已完成，M5-04）、发布工作流（`release.yml` 已建，按 tag 读取 `docs/RELEASE-NOTES-<version>.md`）。

## Session log

- **2026-12-25（升级提示修正与 v0.2.0 发布）** — 按反馈让单工具入口只显示对应升级指引，主提醒只统计当前范围、新版本线降为次要/折叠；新增按目标忽略与设置页恢复（`config/updates.json` schema 2，ADR-0056）。PR #35 并入 `main`；`release/0.2.0` 经 PR #36 合并（`f0328b8`），推送 `v0.2.0` tag 后 GitHub Release 发布 5 个资产（macOS Intel 首跑被取消，重跑失败作业成功）；Windows 安装包已下载核对 SHA256 与未签名状态。验证见本节 `Verification`。
- **2026-12-21（M11 评审修复）** — 修 3 个阻塞 + 7 条 P1：升级写配置前备份到 `state/upgrade-backups/`，失败/取消恢复并在结果逐项报告（不再虚假承诺原配置未改）；版本线请求也进入 `--bump` 跨线候选；Python cpython 去前缀、pypy 用 edition 作版本线；Exact 校验版本线且升级只接受数值更新；`mise ls --global` 20s 超时 + 取消透传 + 升级槽位 RAII 复位 + 规划可取消；`run_collect` 并行排空 stdout/stderr 并回收看门狗；latest 共享 60s 预算；启动检查失败仅在 manual 时展示；补可注入后端与 JSON 夹具离线测试。新增 ADR-0055、变更片段与 CHANGELOG/ARCHITECTURE/PRODUCT/设计 README 更新。补修取消与 spawn 登记竞态：`Runner::spawn` 持 pid 锁与取消 flag 握手，`run_collect` 看门狗与 `run_streaming` 等待循环每 20ms 检查取消并终止进程树，取消统一返回 `Error::Cancelled`；新增确定性取消测试。补修复审 A/C：浅于线粒度的请求不再产生假版本线候选（含候选防御），超时只终止进程不置位共享取消 flag、`Timeout` 不再被改写为「已取消」。
- **2026-12-17（DEV-01）** — 改用 PR 交接与独立变更片段，按范围选择本地与 CI 检查。

- **2026-12-17（版本号脚本与校验）** — 新增 `tools/check-version.mjs`：单一来源 `apps/desktop/src-tauri/tauri.conf.json` 的 `version`，校验/同步其余 8 组位置（根/桌面 `package.json`、两个 `Cargo.toml`、`appTypes.ts`、`mise_install.rs`、`network.rs` 的 User-Agent、`Cargo.lock` 的 mise-core/mise-ui 两个 `[[package]]` 块）；支持 `--check` / `--sync [<version>]`，结构缺失与源头非 SemVer 报错。已接入 `pnpm check` 与 CI `docs / prototype` 作业；`RELEASING.md` 版本策略与发布步骤同步，CHANGELOG 记入 Unreleased。验证：check-version 失败/同步自测、`pnpm check`、`test:ui` 150、`cargo test -p mise-core` 217 + 10、`cargo test -p mise-ui --lib` 1、`cargo fmt --check` 全过，版本号保持 0.1.0。
- **2026-12-17（Release 说明按 tag 读取）** — `.github/workflows/release.yml` 的 `releaseBody` 改为 `steps.release_notes.outputs.body`，新增 `Load release notes`（`shell: bash`，checkout 后、构建前）：按 `GITHUB_REF_NAME` 去掉 `v` 定位 `docs/RELEASE-NOTES-<version>.md`，缺文件或非 `v*` ref（含 `workflow_dispatch`）直接失败；`RELEASE-NOTES-0.1.0.md` 改为纯 Release 正文，内部发布前清单移到 `docs/notes/release-checklist-0.1.0.md`；`RELEASING.md` 补约定与检查项，CHANGELOG 记入 Unreleased。验证：`pnpm check`、`test:ui` 150、`cargo test -p mise-core` 217 + 10、`cargo test -p mise-ui --lib` 1、`cargo fmt --check`、读取步骤本地三例模拟全过。
- **2026-12-17（M11 交互优化）** — 针对“想指定版本的交互是否受困扰”调整：工具详情去掉全局「跟随版本线 / 精确锁定」开关，改为行级动作——具体版本（全部/稳定版）默认「锁定此版本」写精确版本，有规则时另给 ghost「跟随 X 线」（title 标当前目标）；LTS 视图主操作「跟随 X 线」、次操作「锁定此版本」。精确 pin 升级默认改为「保持锁定」（`mise use --global --pin`），「升级后跟随 X 线」需显式切换；版本线安装计划与预检说明写明“具体版本由 mise 在执行时按该线最新解析”；「设为默认」若把版本线改为精确版本，`InstallPlan.config_note` 在计划弹层提醒。预览实际验证行级按钮、默认计划命令与精确 pin 行为；`cargo test -p mise-core --lib` 232、`pnpm test:ui` 157、`tsc` 通过。
- **2026-12-17（M11 工具更新与一键升级）** — 按产品反馈解决「LTS/稳定版精确写死、一键升级不工作」。先核对 mise 机制：精确 pin 不进入 `outdated` 默认结果，`--bump` 会跨 LTS 且对 Java 丢构建后缀；Maven 3.9→3.10 需单独决策。落地：`updates.rs` 版本线规则表（Maven/Python/Rust/Bun/pnpm `major.minor`；Node/Java/.NET major + edition；表外锁定）、`update_settings.rs`（`config/updates.json` 默认开启）、`check_tool_updates`（outdated 范围内 + 精确 pin `mise latest` 同线 + `--bump` 新线候选）、`plan_upgrade` / `run_upgrade`（Request/Line/Exact + 跨线显式；不使用 `--bump`；执行前校验 expectedTarget）、`upgrade://batch` 事件与 `kind=upgrade` 历史；工具详情默认「跟随版本线」、全局线安装先 `mise install` 再 `use`；前端概览待办、已安装卡片目标版本/检查按钮、诊断工具版本面板、`UpgradeDialog`、设置开关。真实 Tauri 启动/手动检查/只读计划已验（未确认写入）；预览事件流到完成已验。新增 ADR-0052~0054，M11-01~05 Done、M11-06 待隔离环境真实写入验证。`cargo test -p mise-core` 231、`test:ui` 156、`tsc/build/check-design` 通过。
- **2026-12-10（M7-23 PATH 顺序提示）** — 反馈「PATH 顺序冲突为何会误报」。原因是分类错误：`mise doctor` 只比较**当前进程** PATH 里 shims 的位置，GUI 应用继承的是启动器的环境（本机 39 个目录里是 `target\debug`、`node_modules\.bin`、WorkBuddy 运行时，还有一个坏条目 `E`）；而用户真实终端第一个 `node` 命中 mise 的 shim，profile 里也已有 `mise activate`。doctor 原文是 "may cause"，不检查同名命令是否真的被遮蔽。改为：`isAdvisoryWarning("path-order")` 归为提示，概览与诊断页都不计入「需要处理」；`warningCounts` 分开计数，配置行写「1 条告警 · 1 条提示」；证据区保留原文并给 `which node` / `where node` 核对方法。不做「一键改 PATH / 写 profile」——Windows 用户 PATH 压不过机器 PATH，写坏会让 cmd / git / 终端一起失灵。`test:ui` 144 项、tsc、build、check-design、check-docs 全过；真机「需要处理」2 → 1。
- **2026-12-10（M7-22 诊断页）** — 按反馈「每块功能一堆描述，用户读完不知道有没有事；功能完整度与交互没达到该有的效果」重做。根因不是字数，是页面单位：一张卡 = 一个数据源（install method / app update / shell integration / doctor / outdated / history.sqlite3），七块同权重，同一结论在标题、正文首句、证据摘要各写一遍，用户必须自己拼出「我有没有事」。改成五段「需要处理 → 环境 → 更新 → 工具版本 → 操作历史」：问题只收 doctor 告警与 shell neither，动作直接打开证据；环境三行事实 + 折叠证据；两个更新并列两行（mise 本体 / 本应用）；工具版本给「去安装页升级」；历史默认 5 条。新增 `.fact-*` 与 `.todo-list.is-static`，`AppUpdateCard` 与 `LifecycleGuide` 加行内形态（首启仍用卡片）。中途三处：① `.fact-detail` 与 `.warning-details` 同权重，margin 被后写的 `.warning-details` 覆盖，改用双类名；② 历史「共 N 条，显示最近 M 条」与默认 5 条口径冲突，改为总数 + 「更早的 X 条未载入」，删掉 `historySummaryText`；③ 事实行标签列 96px 在窄窗太空，收到 80px。真实数据核出 `(unknown)` 占位符与 `mise WARN` 前缀，界面分别显示「未报告」与去前缀原文。`test:ui` 142 项、tsc、build、check-design、check-docs 全过；预览深浅色与真机浅色已核。
- **2026-12-10（M7-24~M7-27 目录选择 / 黑框 / 批量进度 / 安装位置）** — ① 三处路径输入加「浏览…」，抽 `DirectoryButton` + `directoryDialogOptions`，新增 `tauri-plugin-dialog` 并只开 `dialog:allow-open`；设置页位置字段两列压到 260px，改单列（856px）。② 11 处 `Command::new` 统一走 `process::hidden_command`（`CREATE_NO_WINDOW`），修「用着用着弹 cmd 黑框」。③ 批量安装把 mise 的 `\r` 进度帧识别为 `transient`、同帧主行+字节行合并，前端按任务替换，完成后清理；从进度行解析字节，新增细下载条；日志行分历史/进度两档并自动滚底。④ `resolve_install_root` 拒绝等于或位于应用安装目录的目标（大小写/斜杠归一化），错误说明升级/卸载会删除。验证：test:ui 148、cargo 216+1、预览 4 项批量（10 行、34%）、真机拒绝 app dir 与子目录。中途一处：`parseBatchProgress` 未取整导致浮点断言失败，改为 `Math.round`。
- **2026-12-10（M7-28/M7-29 清单收敛 / shims PATH）** — ① 批量 `finished` 按 `basketKey` 累积成功项，`done` 后 `basketAfterBatch` 移除并落盘；失败/取消/未执行保留供重试。② 概览「需要处理」加「shims 不在 PATH」；诊断页 shell 证据加「把 shims 加入用户 PATH」，二次确认后写 HKCU，只追加、不写 profile、不改系统 PATH。③ 文案写清 Windows 的用户 PATH 永远排在系统 PATH 之后：系统已装同名程序（如 java）时 cmd 仍命中旧版，需 PowerShell + activate 或移除旧版；安装完成页补「新开终端才生效」。验证：test:ui 150、cargo check、预览清单收敛。
- **2026-12-10（M7-30 环境同步）** — 用户在新机器上看到三个终端三个世界：应用里 java 已装，PowerShell `mise list` 两个工具 `(missing)`，cmd 连 `mise` 都没有。根因是位置设置只注入应用子进程（`location::apply_active`），终端的 mise 仍用默认数据目录与默认 PATH。修复分两处：① **首启一键安装成功后自动**写 HKCU 的 PATH（`<install_root>\mise\bin`）与 `MISE_DATA_DIR`，并把 `<data>\shims` 加入 PATH，统一广播；完成页写明写入内容。② 设置页保留「同步到用户环境」用于事后修改，未保存时禁用、二次确认。同时修了「shims 写入后重新检测仍 false」：子进程改为注入「当前 PATH ∪ 注册表用户 PATH」，不必重启应用。`cargo test` 217、`tsc` / `cargo check` 通过。
- **2026-12-10（v0.1.0 发布）** — 侧边栏「安装」改为「浏览」、页面标题「浏览工具」、页内「选择工具」；底部引导入口轻量化并推到底部。修复打包主题：CSP 拦内联脚本 + `theme: "Dark"` 强制深色，改为外部 `theme-init.js` 并移除窗口强制主题。新增三平台 release workflow，0.1.0 定版；README 重写并更新四张截图。`test:ui` 150、核心 217、桌面 1，`check` 全过。
- **2026-12-10（M7-31 三目录模型）** — 首启改为先显示默认的**本体 / 工具 / 配置**三行；打开自定义后选一个根目录，派生 `\mise`、`\mise-data`、`\mise-config`，工具与配置可单独改，手动改过的不随根重算。默认不接管 mise 原生位置；自定义才写 `MISE_DATA_DIR` / `MISE_CONFIG_DIR`。安装成功时若新配置目录没有 `config.toml`，从旧全局配置复制（不移动）。同时把代理入口放在首启主按钮下方的小字链接，可跳过。`cargo test` 217、`test:ui` 150、`tsc` / `check` 通过。

- **2026-12-10（M10 数据与位置）** — 按反馈「配置文件与数据库收口、升级不影响、卸载可选删除；工具安装位置要能提前配置；新用户没 mise 时也能装并配置」实现。先核实 mise 的目录变量：`MISE_DATA_DIR` / `MISE_CACHE_DIR` / `MISE_CONFIG_DIR` / `MISE_STATE_DIR` 都能改变 `mise doctor` 的 dirs，`MISE_INSTALL_PATH` 用于自更新位置。定下两条边界：① 本应用数据用 `AppPaths` 收口到 identifier 根目录，分 config/state，启动时迁移 0.1.x 的散落文件（只搬不删）；② mise 位置独立 `config/mise.json`，`installRoot` 空=平台默认、`dataDir` 空=完全不干预——开发机已有 `MISE_DATA_DIR=E:/workspace/Env/Mise/data`，默认填值会把它切走。检测优先级改为「调试覆盖 → 我们装的位置（文件存在才命中）→ PATH」。一键安装新增 `plan_in` 与向导里的「更改安装位置」，显式路径才落盘。卸载用 NSIS `NSIS_HOOK_PREUNINSTALL` 询问，不删 mise 本体与工具。中途修了两处：① 设置页提示里的 `\b` 被写成退格字符（`mise\bin` → `misein`），改用 `mise/bin`；② 位置保存后刷新会让数据目录提示闪回「跟随 mise 自身」，加了上一次检测值的缓存。`cargo test` 215 项、`test:ui` 136 项、tsc/build/check 全过；迁移与注入已真机核。
- **2026-12-10（M9-02 改版）** — 反馈「多版本放在版本管理里，卡片只放当前生效版本，管理里支持切换与删除，激活状态不支持删除」。卡片改成取 `默认 → 已安装 → 配置声明` 的第一个，多版本只在右上角写数量；`installedGroupNote` 去掉重复的「N 个默认」。抽屉「已安装版本」行加「设为默认 / 删除」，默认行删除 `disabled` + `title`，去掉可见安装路径（只留 title）。三个实现点：① 删除后不能立刻重读快照（整页 loading 会卸载抽屉与结果面板），改为本地列表更新、关闭抽屉时 `onChanged`；② 抽屉内点「设为默认」会叠一层计划弹层，两个 dialog 都在 `document` 捕获 Escape —— 把 `focus.ts` 改成面板栈，只有最上层响应键盘；③ 删除按钮的 muted 必须写成 `.btn.ghost.card-version-remove`，单类名优先级低于 `.btn.ghost`，会被覆盖成和「设为默认」一样。真机装 jq 两版本删一个走通全链路后清理；`test:ui` 136 项、tsc、`check-design` 全过。
- **2026-12-09（M9 卸载）** — 按反馈「能安装工具却不能删除工具」实现。先读 mise 帮助确认两个命令不能混：`uninstall` 只删文件不改配置，`unuse` 只删配置并清理不再被引用的安装。定下「版本级卸载默认不改配置、工具级默认连全局配置一起删」；版本级用 `requested_version`（配置里的原始请求）匹配 `unuse`，不能用解析后的安装版本。坑：① 卸载成功后立即 `load()` 会让已安装页（连同弹层）卸载，用户看不到结果——改为关闭弹层时再刷新；② `plan_uninstall` 首次要读 `mise doctor` + `mise ls`，约 1.5s，弹层先显示「正在生成计划」；③ 测试时用 `jq@1.8.2`（无配置来源）真实安装再卸载，避免动用户的工具。`cargo test` 卸载 11 项、`test:ui` 136 项、tsc、build、`check-design`、`check-docs` 全过；浅色/深色与勾选联动已核。
- **2026-12-09（M8 网络与下载源）** — 按反馈「mise 本体与工具下载受国内网络影响；提供全局代理与国内镜像；不同工具镜像不一样且不能增加负担」实现。先核 mise 能力：2026.12.4 支持 `MISE_NODE_MIRROR_URL`、`MISE_GO_DOWNLOAD_MIRROR`、`MISE_URL_REPLACEMENTS`、`RUSTUP_DIST_SERVER/UPDATE_ROOT`，且遵守 `HTTPS_PROXY`（冷缓存 + 坏代理实测失败）；java 没有任何镜像变量。定下三层模型：代理 → 下载源 → 按工具覆盖，只对有镜像机制的工具给选择器。**不写 mise 配置**，全部经 `binary::run` / `stream::spawn` 注入环境变量；mise 本体改走官方 CDN（`VERSION` + `SHASUMS256.txt`，真实网络验到 2026.12.5），GitHub 作回退。中途修了两个坑：① `reqwest::blocking` 在 Tauri async 命令里直接调用会卡死，改 `spawn_blocking`；② 探测串行 9×8s 太慢，改并发 + 6s。按用户追加要求「下载时能看到用的什么源」，在计划、批量计划、批量进度与一键安装进度都加了下载源标注，「复用」项不显示。`cargo test` 185 项、`test:ui` 136 项、tsc、build、`check-design`、`check-docs` 全过；浅色/深色/失败态真机已核。
- **2026-12-09（M7-21 发行版选择器）** — 反馈两轮：先是「文字描述跟下拉选择框还是老样式」，换成 styled `<select>` 后是「下拉框里面很丑」。第二个问题无法用 CSS 解决——原生 `select` 的展开列表由系统绘制。最终新增 `components/SelectMenu.tsx`：portal + `position: fixed` 的自绘 listbox，`↑↓` / `Enter` / `Esc` / 输入筛选齐全，选中项带勾，选项右侧标版本数。三个坑：① 弹层初始 `visibility: hidden` 时 `focus()` 无效，改为下一帧聚焦；② `scrollIntoView` 会连带滚动 `overflow: hidden` 的弹层本身，把搜索框顶出去，改为只调列表的 `scrollTop`；③ 抽屉的 Escape 监听在 `document` 捕获阶段，必须抢在 `window` 捕获阶段拦，否则按 Esc 会把整个抽屉关掉。文案侧删掉 `editionSummary()`（53 个发行版名铺成一堵墙）与它的两条测试，未选择时用虚线占位。`pnpm test:ui` 134 项、tsc、`check-design`、`check-docs` 全过；浅色/深色真机已核。
- **2026-12-09（概览页重做）** — 按反馈「脱离概览该有的吸引力、内容空泛、统计一般、布局一般」重排整页。先盘点真实数据：`MiseInfo` 有版本/平台/安装方式/shell/配置路径，`ToolInstall` 有每工具每版本的激活与来源，doctor 两条告警——原页只用了其中一半，且四张等宽卡把「安装方式」当成大数字展示。改成三段：①工具格（图标 + 名称 + 生效版本 + 状态点，末格固定为「＋ 安装工具」）成为主视觉，统计条只描述这批工具（工具 / 版本 / 未生效 / 配置声明）；②需要处理把清单与告警合并，`warningSummary()` 把 doctor 英文原文翻成「结论 + 后果」（PATH 那条数出 39 个前置目录），整行可点进诊断；③mise 运行时独立成卡（版本、平台、安装方式、shell/shims/配置文件、配置文件名与数据目录）。中途否掉了自己的第一版：四张统计卡换成「一张环境大卡 + 右侧指标」后，指标块仍与版本号抢注意力，且工具格被挤到下方。工具格名称与版本分两行，`java` 的 `temurin-25.0.4+101.0.LTS` 不再把名称挤成「j…」。`pnpm test:ui` 136 项、tsc、`check-design`、`check-docs` 全过；浅色/深色/860px 真机已核。
- **2026-12-09（已安装页分类）** — 按反馈「分类标准没意义，用户不关心」把筛选从 mise 内部状态（多版本 / 无配置引用 / 未安装）换成工具用途分类，复用安装页的 `ToolCategory`。先核了真实数据：本机 7 个工具里多版本 1、无配置引用 1、未安装 0——三个档位里两个等于空页。新分档 `全部 7 / 语言 4 / 工具链 2 / 其他 1`，0 项的分类不渲染（不做「数据 0」按钮）；`toolCategory()` 只查精选目录，`github:owner/repo` 这类来源名不猜用途，归「其他」。`ToolCategory` 与顺序/标签上移到已安装页之前，避免 `INSTALLED_FILTER_ORDER` 在模块初始化时引用未初始化的 const（tsc 报 TS2448）。`pnpm test:ui` 134 项、tsc、`check-design`、`check-docs` 全过；浅色/深色真机已核。
- **2026-12-09（侧栏重做）** — 按反馈「左侧样式奇怪 / 上面那个英文单词干嘛用的 / 菜单没层次」重做侧栏，参考 Magpie、WorkBuddy、JetBrains 侧栏的共同点：每行「图标 + 文字」、图标列对齐、行高 32px、分组标签只分区、选中用浅底不用色块。落地：品牌「名称 + 版本」两行（删掉 `UNOFFICIAL` 徽章，免责改成页脚中文句）；导航分「工具」「环境」两组、「概览」不挂标签；已安装计数改右侧徽标；选中态浅底 + 1px 内描边 + 强调色图标；面包屑改为分组路径「工具 / 安装」。分组只在 `appTypes.ts` 的 `NAV_GROUPS` 定义，侧栏与面包屑同源。`pnpm test:ui` 134 项、tsc、`check-design` 全过；浅色/深色 + 176px 窄窗真机已核。
- **2026-12-09（M7-19 版本通道筛选）** — 工具详情支持「全部 / 稳定版 / LTS」筛选。`mise ls-remote` 没有 LTS 字段，按各工具公开约定推断：node 偶数主版本、java 8/11/17/21/25…、dotnet 偶数主版本；没有约定的工具（python / go / rust）不硬造一档。**LTS 按主版本折叠**，每条线只列最新补丁（node 470 个补丁 → 12 条），按钮计数同步为线数。预发布（alpha / beta / rc / nightly / Python `a1` / Go `rc1`）可排除并带「预发布」标记。判定依据写在筛选条下方，明确「不是 mise 返回的字段」。`pnpm test:ui` 134 项、build、`check-design`、`check-docs` 全过；node / java / python 三种情形真机已核。
- **2026-12-09（M7-18 安装页分类入口）** — 安装页此前按字母序平铺前 24 条，首屏全是冷门项。新增 `TOOL_CATALOG`（80 个常用工具，分语言 / 工具链 / 实用工具 / 数据 / 基础设施，按决策顺序）与 `.catalog-card` 入口：首屏五张卡，点进去看该类清单；搜索始终跨全量 registry，「浏览全部」分页列出 1084 个。中途两种形态被否——等宽标签栏（照搬 Toolbox）与吸顶分组标题（滚动时像卡住），最终改为分类入口卡片。**「推荐组合」改名「组合模板」**，职责收窄为「一次配置多个工具」。新增 ADR-0040。`pnpm test:ui` 130 项、build、`check-design`、`check-docs` 全过；浅色/深色真机截图已核。
- **2026-12-09（M7-17 工具图标与描述）** — 卡片补上图标与描述。图标从 simple-icons v15 抽出 58 条路径内联（CC0，商标归各自所有者），**单色渲染**：品牌色会让整页变成调色盘，也破坏单一强调色；未收录的工具用首字母标记，两者共用 28px 方底，左轴不错位。描述取 `mise registry --json`，`useToolDescriptions` 会话内缓存一次，失败时退化为「没有描述」而不是报错。安装页 registry 行复用同一组件。包体 344 → 419 kB（gzip 103 → 138 kB）。`pnpm test:ui` 126 项、build、`check-design`、`check-docs` 全过；浅色/深色真机截图已核。README 补 simple-icons 来源声明。
- **2026-12-09（M7-16 已安装页工具管理）** — 按反馈把 JetBrains Toolbox 的信息设计用到「工具管理」而不是照搬卡片容器：工具名改为 15px semibold（此前与版本号同为等宽，扫不出主体）；按反馈改成工具卡片网格（卡头 / 卡身版本面板 / 卡脚「管理版本 ›」，两列自适应）；新增 `全部 / 多版本 / 无配置引用 / 未安装` 四档筛选（带工具数，筛选作用在工具上、命中后保留全部版本）。顺带修了深色下 `.seg` 选中项比轨道更暗的问题：新增成对令牌 `--raised`（浅色 = 白，深色 = 0.30），推荐组合的分类筛选一并生效。`pnpm test:ui` 123 项、build、`check-design`（37 对令牌）、`check-docs` 全过；浅色/深色真机截图已核。
- **2026-12-09（M7-15 安装清单收敛）** — 按反馈重做清单项：反馈是「2–3 个工具时，配置说明比要装什么还多」，本质只有「装完要不要设为默认」一个决策。改成一项三行（`工具@版本` + 预检徽标 / 一句后果 / 开关 + 更改版本），删掉逐项的配置目录说明、命令预览、来源与「安装此项」；范围从两段式选择器改成 `.switch`；新增同工具多版本争默认的提示（串行执行、最后一项生效，不自动取舍）。App 侧随之删除单项安装状态与 `startInstall`/`confirmInstall`（约 40 行），安装入口只剩底部一个。`pnpm test:ui` 121 项、build、`check-design`、`check-docs` 全过；真机验证开关与冲突提示联动。
- **2026-12-09（M7-14 已安装页行设计）** — 按试用反馈重做「已安装」页的行设计。先做数据盘点：这一页只有 `mise ls --json` 的七个字段，用户真正要看的是「装了什么 / 哪个在生效 / 还有哪些版本」，其余是解释性数据。据此把行压成「版本号 + 状态或动作」，去掉与版本号重复的发行版徽标、与页面语义重复的「已安装」标签、与「工具/版本」重复的安装路径；默认行按设计系统 §3.2 用 `--accent` 表面 + 字重 + 6px 状态点表达，且只在多版本组出现（单版本组每行都是默认，铺色等于没有重点）。分组去掉内层边框盒子，组间只留一条分隔线。**过程失误**：第一版用了绿色整行底色 + 左侧色条，等于引入第二个强调色并做成色块，违背 Magpie 的单一强调色与 shadcn 的克制表面——已回退。`pnpm test:ui` 120 项、build、`check-design`、`check-docs` 全过。
- **2026-12-09（M7-11~13 安装与已安装拆页）** — 按试用反馈把「装新工具」与「管已装版本」拆开：导航 6 项，新增「已安装」页（按工具分组、激活优先、切换全局默认）；已安装版本不再进清单；「装这一个」「设为全局默认」共用 `PlanDialog`（计划 → 确认 → 执行）。新增 ADR-0039，`installedGroups` 替换 `flattenTools`/`filterTools` 并补单测；`pnpm test:ui` 116 项、build、`check-design` 全过；真机 CDP 只读验证导航、分组、计划弹层（未执行写入）。`check-desktop` 因拆页失效，记入 Known gaps。
- **2026-12-09（M7 交互改版代码落地）** — 按 [notes/ui-ux-revamp-plan.md](notes/ui-ux-revamp-plan.md) 一次做完 M7-01~M7-09：新增 `RegistryPicker`（首启与工具页共用）、工具详情放宽到未安装工具并支持版本过滤/加载更多、清单抽屉收敛为单一主操作 + 风险条 + 撤销 + 改版本（`replaceItem`）、批量确认需确认分组、概览「下一步」、诊断三组、术语与徽章收敛、组合抽屉焦点陷阱。新增 ADR-0036/0037/0038；`pnpm test:ui` 114 项、build、`check-design` 全过。**按用户要求未跑 `check-desktop` 与浅色复核**，留 M7-10。
- **2026-12-09（M7 交互改版立项）** — 完成 UI/UX 认知负荷评审并立项 M7。评审基于代码通读 + 真实截图 + `ui-ux-pro-max` 85 条指南比对，结论是视觉层无问题、问题在信息架构与任务流：三项 P0（首启关闭后无「安装新工具」入口、清单项版本/发行版改不了、清单抽屉同屏 N+1 个主操作）、八项 P1、六项 P2。产出两份文档：[notes/ui-ux-review-2026-12-09.md](notes/ui-ux-review-2026-12-09.md)（证据与违反条款）与 [notes/ui-ux-revamp-plan.md](notes/ui-ux-revamp-plan.md)（新版交互规格 + M7-01~M7-10 任务拆解 + 三条待写 ADR + 明确不做的事）。范围限定为前端与文档：不新增 Tauri 命令、不改 `crates/mise-core`、不新增页面、不引入新依赖。
- **2026-12-09（文档对齐合并）** — PR #23 以 squash 合并，`main` 于 `f8fdc30`，六作业全绿；分支已删除。这次改动只动文档与 `check-docs` 的必需清单，没有业务代码变化。
- **2026-12-09（文档一致性审计与清理）** — 以代码为准修正过期陈述：测试计数 71/52 → 168/108、命令 26 → 28、`--ignored` 3 → 5、签名与「自动更新只有文档」两处已被 ADR-0033 / M5-03 推翻的结论、`check-docs` 已支持冲突标记却被记为缺口、安装包体积三个版本统一为 4,148,296 B。补齐 M6 三条能力与 M3–M5 的界面行为；PRODUCT 删掉与「用户流程」重复的首启小节，并修正「完成清空清单」「串行或受限并发」「托盘入口」「WinGet 优先」「一键安装属 M4-02」；ARCHITECTURE 补 `mise_install.rs`、一键安装边界、28 条命令、`node:test`/CDP 与 CSP 验证方式，网络出站表加入 GitHub；RELEASING 的 smoke test、签名实测块与「当前缺口」同步；design/README 的「正式实现」扩到 M1–M6；README / README.en / CONTRIBUTING / RELEASE-NOTES 的里程碑与状态同步。删除与 CONTRIBUTING 重复且含过期签名建议的 `OPEN_SOURCE.md`（同时从 `check-docs` 必需清单移除）。STATUS 的 Verification 由约 500 行收敛为「最近三轮 + 归档表」，Known gaps 去重为分组条目。
- **2026-12-09（M6-04 文案瘦身）** — 概览删掉「升级策略」卡片，收进「安装方式」的 `?` 提示；工具页与清单把解释收进提示，页尾免责段删除。诊断页刻意保留解释（它是解释页）。M6 四项全部 Done。
- **2026-12-09（M6-01 / M6-02 + M6-03 收尾）** — 新增 `Hint` 组件与 `.hint` 样式；首启未装 mise 改为三选一、已装收敛为一行状态；命令层新增 `plan_mise_download` / `install_mise_from_github`，一键安装真正可用。
- **2026-12-09（M6-03 引擎）** — 新增 `mise_install.rs`：查 release → 下载并校验 SHA-256 → 解压到 `%LOCALAPPDATA%` → 追加用户级 PATH；已存在则拒绝覆盖；传输失败回退 `curl.exe`。
- **2026-12-09（签名路线定案）** — 自签名发布，不申请 SignPath、不购买证书（ADR-0033）；发布说明补齐 SHA256 与证书指纹；修正安装包体积为 4,148,296 字节。
- **2026-12-09（修复 DECISIONS 冲突残留）** — 重建 ADR-0028/0029 被冲突标记吞掉的内容，顺序恢复；`check-docs` 增加冲突标记断言。
- **2026-12-09（工作区收尾）** — 清理 8 个工作树、11 个本地分支、10 个远程分支（38 GB → 4.1 GB），删前逐字节核对 `integration/m3-m4-m5` 与 `main` 一致，并为各分支头打了 `archive/*` 标签。
- **2026-12-08（第二波收口）** — 六条分支合并：M3-03/04/05、M4-02~M4-05、M5-02/03/04；集成态 158 单测 + 105 前端 + 真机 11 图全绿。
- **2026-12-08（并行开发）** — M3-01/02、M4-01、M5-01 三条工作树并行，独立端口与 identifier；合并 9 处冲突均为注册点。
- **2026-12-08（M2 收尾）** — M2-01 清单草稿、M2-02 版本/发行版、M2-03 预检、M2-04 单项安装、M2-05 批量与取消、M2-06 首启真实流程依次落地。
- **2026-12-08（设计系统）** — `ui/` 三层样式替换单文件样式，正文 12px 下限，`check-design` 进 CI（ADR-0015）。
- **2026-12-08（上线与 CI）** — 仓库公开、`main` 开分支保护（4 项必需检查 + enforce_admins）；CI 加缓存与取消，墙钟 130s → 105s。
- **2026-12-08（M0 签收）** — 确认工具优先、预设非套餐、统一清单；页面结构与导航冻结。
- **2026-12-07** — M1-01 脚手架、Magpie 原型改造、基于本机 mise 2026.12.4 验证 JSON 契约。

## Handoff

```text
Handoff:
- Last verified: 2026-12-25 升级提示修正（PR #35）+ v0.2.0 发布：pnpm check:all、test:ui 161、cargo test -p mise-core 274 + 7 ignored、check shell 全过；Release run 51771541600 attempt 2 四个作业全绿；5 个资产 published，Windows 安装包 SHA256 与未签名状态已核
- Next: M11-06 隔离环境升级写入；M5-03 真实端点更新/回滚；干净 Windows smoke test；M7-10
- Blocked by: M11-06 需要隔离配置；干净 Windows smoke test 需要干净环境
- Files to read: docs/STATUS.md、docs/ROADMAP.md、docs/RELEASING.md、docs/RELEASE-NOTES-0.2.0.md、docs/notes/release-checklist-0.2.0.md
```

### 新窗口接手清单（按顺序做，10 分钟能进入状态）

1. 读 [AGENTS.md](../AGENTS.md) → 本文件 → [ROADMAP.md](ROADMAP.md) → [DECISIONS.md](DECISIONS.md)（重点 ADR-0012/0017/0020/0033/0034/0035）。
2. 首次准备环境运行 `pnpm install`，日常先用 `pnpm check:plan` 预览，再运行 `pnpm check`。
3. 想动 UI 前先读 [design/README.md](design/README.md) 与 `DESIGN-SYSTEM.md`：**先令牌、再组件、再页面**，否则 `check-design.mjs` 会拦颜色字面量与 <12px 字号。
4. 直接在 `main` 上开发会被拒绝（分支保护 + `enforce_admins`）：**建分支 → 提交 → 开 PR → 必需检查通过或按范围跳过 → squash 合并**。

### 本机特殊事项（踩过的坑，别重踩）

- **`gh` 已装但不在 PATH**：`E:\workspace\Program Files\GitHub CLI\gh.exe`，用绝对路径调用；已登录 `emoyoung`（`repo`/`workflow`）。
- **`git push` 需要代理**：`git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push`；不加会超时。
- **真机验证必须用 `--config` 传调试参数**：`pnpm tauri dev --config "E:/workspace/Code/github/mise-ui/.mise-ui/tauri.cdp.conf.json"`（含 `--remote-debugging-port=9223 --no-sandbox --disable-gpu`），再跑 `node tools/check-desktop.mjs`。直接用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 会导致 WebView2 创建失败（0x80004005）。这些参数**不得提交**。
- **不要两个会话同时改同一工作区**：并发协议见 [notes/PARALLEL-WORK.md](notes/PARALLEL-WORK.md)；开工前先 `git status`。
- **改依赖要带 `Cargo.lock`**：CI 用 `--locked`，lock 与 `Cargo.toml` 不一致会直接失败。

### 下一步的起点（发布线）

- **CSP 已完成，不要再改**：`tauri.conf.json` 的 `security.csp` 已是最小可用策略，`connect-src` 只放行 `ipc: http://ipc.localhost`，`style-src-attr 'unsafe-inline'` 是唯一放宽项。改动前先读 ADR-0028。
- **发布线**：v0.2.0 已按 `docs/RELEASING.md` 准备并发布（2026-12-25）；干净 Windows smoke test 与 M5-03 真实端点 install/回滚仍待补做。
- **裸机复测**：本机已装 7 个工具，代表不了全新环境。找一台只装 mise（或不装）的 Windows：首启 → 一键安装或挑 node → 加入清单 → 统一安装 → `node -v`；重点看 `version: null`（最新版）在预检里判为 `new`，以及下载是否需要代理。
- **远端查询取消**：`ls-remote` 已有 30s 超时但界面没有「停止」；接 `Runner` 后复用 `taskkill /T /F`，并区分「用户取消」与「超时」文案。
- 验收写进本文件 Verification，并扩展 `tools/check-desktop.mjs`。

```text
Last verified: 2026-12-25 — 升级提示修正（PR #35，ADR-0056）+ v0.2.0 发布：pnpm check:all 通过（test:ui 161；cargo test -p mise-core 274 + 7 ignored；version 0.2.0 9 处；fmt / check shell）；
              Release run 51771541600 attempt 2 四个作业全绿，GitHub Release v0.2.0 已发布 5 个资产；Windows 安装包 SHA256 核对一致、NotSigned；
              预览浅色/深色与 Tauri dev 实际打开验证；未执行真实升级写入（M11-06 待隔离环境）
Next: M11-06 隔离环境升级写入；M5-03 真实端点更新/回滚；干净 Windows smoke test；M7-10 更新 `check-desktop` 断言
Blocked by: M11-06 需要隔离配置或可安全升级的工具；干净 Windows smoke test 需要干净环境
Read first: docs/STATUS.md（本节 + Verification）, docs/ROADMAP.md（M11）, docs/RELEASING.md, docs/RELEASE-NOTES-0.2.0.md, docs/DECISIONS.md（ADR-0052~0056）
```

### 结构与边界速查

- `crates/mise-core/` — 契约层：`raw`（mise 原样字段）→ `model`（camelCase 只读模型，含派生 `edition`）→ `parse`；`basket.rs` 清单草稿；`preflight.rs` 预检分类（纯函数）；`install.rs` 单项计划与执行；`stream.rs` 流式执行/取消/超时；`batch.rs` 串行队列与事件；`updates.rs` 版本线/更新检查/升级计划与执行；`update_settings.rs` 启动检查开关与忽略记录；`ui_state.rs` 首启标记；`presets.rs` + `presets.json` 推荐组合；`project.rs` 项目配置解析与四态；`install_method.rs` 安装方式证据链；`shell_integration.rs` shell 四态；`lifecycle.rs` mise 自身安装/更新；`mise_install.rs` 一键安装（官方 CDN 优先、GitHub 回退、SHA-256 + PATH）；`network.rs` 网络配置（代理/镜像/探测）；`uninstall.rs` 卸载计划与执行；`paths.rs` 应用数据目录；`location.rs` mise 本体与数据目录；`history.rs` 操作历史（SQLite）。
- `apps/desktop/src-tauri/src/lib.rs` — 命令层（47 条，含 `check_tool_updates` / `get_update_settings` / `save_update_settings` / `ignore_tool_updates` / `clear_ignored_tool_updates` / `plan_upgrade` / `start_upgrade` / `cancel_upgrade`）：`detect_mise` / `list_tools` / `list_remote_versions` / `check_outdated` / `list_registry` / `list_presets` / `load_basket` / `save_basket` / `load_ui_state` / `mark_onboarding_done` / `preflight_basket` / `plan_install` / `install_item` / `plan_batch` / `start_batch` / `cancel_batch` / `detect_install_method` / `detect_shell_integration` / `scan_project` / `list_history` / `clear_history` / `export_history` / `plan_mise_install` / `plan_mise_update` / `execute_lifecycle` / `cancel_lifecycle` / `plan_mise_download` / `install_mise_from_github` / `get_network_config` / `preview_network` / `save_network_config` / `probe_network` / `plan_uninstall` / `execute_uninstall` / `get_settings` / `save_mise_location` / `reveal_path`。
- `apps/desktop/preview.html` + `apps/desktop/src/preview/` — 仅开发用的 UI 预览（`pnpm preview:ui`，端口 1421）：mock `invoke` 提供示例数据，命令桩按名注册在 `handlers` 映射里；不进生产构建，不调用 mise、不写草稿。
- `apps/desktop/src/` — `App.tsx`（外壳：取数、跨页状态、导航）、`appTypes.ts`、`pages/`（概览/安装/已安装/组合模板/诊断/项目/设置）、`features/`（onboarding / tools / basket / install / presets / lifecycle / updater / updates）、`components/`（`Hint`、`SelectMenu`、`NetworkHelp`、状态卡片）、`viewModel.ts`（纯逻辑，node:test 直接跑）、`api.ts`、`ErrorBoundary.tsx`。`features/tools/RegistryPicker.tsx` 是首启与工具页共用的 registry 挑选列表（ADR-0036）。
- `apps/desktop/src/ui/` — 令牌与组件层，唯一样式来源；`styles.css` 只留页面级编排。
- `tools/` — `check-docs` / `check-design` / `check-prototype` / `check-desktop`（CDP 真机验收）。
- `docs/` — STATUS 放当前事实、ROADMAP 放计划、DECISIONS 放理由、CHANGELOG 放用户可见变化。**不要把同一句话抄三份。**
