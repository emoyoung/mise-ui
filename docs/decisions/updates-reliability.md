# ADR-0055 — 升级写配置先备份可恢复，更新检查可靠且可取消

2026-12-21 · Accepted · 补充 ADR-0052~0054，编号接续 `docs/DECISIONS.md` 的 ADR-0054。

## 背景

M11 代码评审发现：升级写配置失败后不恢复，界面却声称「原配置未被本次失败的操作改写」；版本线请求看不到跨版本线候选；`mise ls --global --json` 无超时可永久占住升级锁，规划不可取消，线程 panic 后锁不复位。另有启动检查失败污染概览/已安装页、`run_collect` 可能因 stderr 管道写满而死锁、Exact 模式未校验版本线、Python 带发行版前缀的版本线请求在 mise 上返回空、精确 pin 只判 `!=` 可能提供降级、`latest` 串行无总预算、核心更新逻辑缺离线测试等问题。

## 决策

1. **写配置项备份与恢复**：执行前对每个 `writes_config` 项把目标配置文件原文读入内存并落盘到应用数据 `state/upgrade-backups/`（文件不存在则记录「原为缺失」）。成功保留新配置；失败或取消时写回原文（原为缺失则删除本次新建的文件）。结果与 `done` 事件携带 `ConfigChangeReport`（`written` / `restored` / `restoreFailed` / `notBackedUp`），界面逐项列出配置变化、恢复状态与备份路径；无法备份或恢复时明确提示检查目标文件。
2. **版本线策略与比较**：`policy == Line` 的请求也参与 `outdated --global --bump` 的跨版本线候选（当前线由 `line_from_request` 求得，新线由 `line_request` 求得并用数值比较过滤）。Python 特判：cpython 版本线去掉发行版前缀（`3.12`），pypy 版本线就是 edition 本身（`pypy3.12`）。精确 pin 同线目标与 Line/Exact 计划必须数值上严格更新，降级或相同版本拒绝；跨版本线用版本线数值比较。
3. **超时、取消与锁**：`mise ls --global --json` 走 `stream::run_collect` 并设 20s 超时；`outdated` 45s；单次 `latest` 30s 且一次检查共享 60s 总预算，超预算给 warning。`plan_upgrade_with_runner` 接受 `Runner`，在远端调用前后与选择循环中检查取消；Tauri 规划与执行共用 `UpgradeRunner` 槽位，规划可取消。槽位由 `Arc<Mutex<..>>` + RAII `UpgradeLease` 持有，正常结束、spawn 失败或线程 panic 都自动清空。`run_collect` 并行排空 stdout/stderr，看门狗在 spawn 成功后才创建并由 `Drop` join，避免启动失败泄漏线程。
4. **启动失败静默**：`UpdateState.error` 保留 `trigger`；只有 `manual` 失败在概览/已安装页显示错误，`startup` 失败静默保留「尚未检查/无结果」；诊断页保留错误与上次结果（符合 ADR-0052）。
5. **离线测试**：`updates.rs` 抽出可注入 `UpdateBackend` 与 `UpgradeSink`；`tests/fixtures/updates-*` 提供 `ls` / `outdated` / `outdated --bump` / `latest` 夹具，离线覆盖检查、计划、过期校验、取消、部分失败、配置备份恢复与降级拒绝。

## 后果

- 升级失败不再无声改变全局 `mise.toml`；备份文件保留在 `state/upgrade-backups/` 供核对/手工恢复（可由用户清理）。
- 写配置项比之前多一次读文件与落盘备份，成本可忽略；备份目录不可写时不阻止执行，但报告标记为未备份并提示检查配置。
- 启动断网不再在首页刷出错误条；用户仍可在诊断页看到失败原因并重试。
- 版本线请求也有了跨线入口；Python pypy 的跨线比较按版本线而非实现版本号，避免误判降级。
- 升级槽位不会因 panic 永久占用；规划取消会终止当前子进程。
- 更新逻辑不再依赖真实 mise 才能回归；live 测试仍保留为只读真机补充。

## 备选

- 只在失败时提示「可能已写入」而不恢复：用户仍需手工回滚，风险未被解决。拒绝。
- 备份写到配置文件同目录：会污染用户的 mise 配置目录。拒绝，放应用数据 `state/upgrade-backups/`。
- `latest` 并发执行：需要线程池与额外取消编排；总预算 + 取消已覆盖最坏等待。拒绝本轮引入。
- 让 Exact 接受检查结果里任意版本线：仍可能被伪造跨主版本请求；要求等于当前请求求出的版本线。拒绝。
- 启动失败也在概览显示错误：与 ADR-0052 的静默降级冲突。拒绝。

## 证据

见 `docs/STATUS.md` 的 Verification：`pnpm check` 通过；`pnpm test:ui` 159 passed；`cargo test -p mise-core` 262 passed + 10 fixtures（7 ignored 为 live/lib 真机项）；`cargo test -p mise-ui --lib` 2 passed；`cargo fmt --all -- --check` 通过；新增 `tests/fixtures/updates-*` 离线夹具覆盖上述场景。UI 预览实际打开验证：规划阶段「取消」回到选择态，执行完成后结果面板列出 `configReports`。取消/spawn 登记竞态由 `Runner::spawn` 与取消 flag 的锁握手消除，`run_collect` / `run_streaming` 取消统一返回 `Error::Cancelled`，并有 spawn 前取消与仅置位 flag 的确定性测试。复审补修：`line_from_request` 要求请求段数达到线粒度并在 `push_line_candidate` 拦截段数变深的候选（`pnpm = "12"` 不再误报 12.29）；看门狗超时只终止进程不置位共享 flag，`run_collect` 先判 flag 再判超时，`Timeout` 原样返回或降级 warning、不再被改写为「已取消」。
