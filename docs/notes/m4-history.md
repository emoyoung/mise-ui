# M4-05 交接：操作历史与诊断导出

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

Date: 2026-12-08
Branch: `feat/m4-history`（基线 `integration/m3-m4-m5`，工作树 `../mise-ui-history`）

## 做了什么

- **依赖**：`crates/mise-core/Cargo.toml` 加 `rusqlite = { version = "0.32", features = ["bundled"] }`
  （实际解析到 `rusqlite 0.32.1` + `libsqlite3-sys 0.30.1`，`Cargo.lock` 一并更新）。
  `README.md` / `CONTRIBUTING.md` 写明本地需要 C 编译器（Windows = MSVC `cl.exe`），CI 的 windows runner 自带。
- **核心层** `crates/mise-core/src/history.rs`：`History::open / record / recent / total / clear / export_markdown`，
  以及 `event_for_install` / `event_for_batch` 两个折叠函数。新增 `Error::History { context, message }`。
- **命令层** `apps/desktop/src-tauri/src/lib.rs`：`list_history(limit)` / `clear_history` / `export_history`，
  只追加进 `generate_handler!`；`install_item` 与批量 `finished` 两处写历史。
- **界面** `pages/DiagnosticsPage.tsx` 新增「操作历史」卡片：最近 20 条（时间 / 动作 / 结果 / 退出码）、
  总条数、导出（显示路径 + `导出前提示：会包含本机工具名与路径，请自行检查`）、清空（二次确认）。
  历史不可用时显示「历史不可用：<原因>」、数据库位置与「不会删除或重建」说明，并停用导出/清空。
  只复用 `card` / `table-wrap` / `pill` / `actions` / `warning` / `note-line` / `mono`，**没有新增 CSS**。
- **纯逻辑**：`viewModel.ts` 增加 `HISTORY_*` 文案与 `historyKindLabel` / `historyOutcomeLabel` /
  `historyOutcomeTone` / `historyActionText` / `historyTimestamp` / `historySummaryText` /
  `historyUnavailableText` / `historyExportDone` / `historyClearLabel`，并在 `viewModel.test.ts` 补测试。
- **预览**：`src/preview/mock.ts` 加 `list_history` / `clear_history` / `export_history` 三个桩（示例数据，标注不写文件）。
- **文档**：`docs/DECISIONS.md` 末尾追加 ADR-0030（表结构、损坏语义、Markdown 导出、时间库取舍）。

## 表结构与写入点

```sql
meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)                 -- schema_version = 1
events(id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL,
       tool TEXT, version TEXT, edition TEXT, scope TEXT,
       outcome TEXT, exit_code INTEGER, message TEXT)
```

- `at`：RFC3339 UTC（`YYYY-MM-DDTHH:MM:SSZ`），自写格式化，不引入 chrono/time。
- `kind`：`install`（单项）| `batch`（批量中的一项）；`outcome` 与 `InstallStatus` 同值。
- 写入点**只有两个**：`install_item` 返回后；批量 `install://batch` 的 `finished` 事件（按下标取清单项）。
- 记录失败被吞掉，不影响安装结果；界面的历史卡片会显示库为什么不可用。

## 损坏语义（照 ADR-0012）

打开时先 `PRAGMA schema_version` 只读探查，再决定是否建表；非 sqlite 文件在探查阶段失败，
因此**不会被 `CREATE TABLE` 改写**。版本不符 / 缺表 / 缺列一律返回 `Error::History`，不删库、不重建，
单测用「写完垃圾字节后比对文件字节」与「把 meta 版本改成 999 / DROP TABLE events 后断言未重建」锁住。
界面没有「重置数据库」按钮，只给「重试」与原因。

## 验证

见本次提交前的命令输出（记录在最终回报里）。要点：

```text
cargo fmt --all -- --check
cargo test -p mise-core
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
pnpm --filter @mise-ui/desktop build
pnpm test:ui
node tools/check-design.mjs && node tools/check-docs.mjs
node tools/check-desktop.mjs --port 9331 --out .mise-ui/shots
```

## 未验证 / 存疑

- 真机一次安装后历史卡片是否有记录：依赖真实 `mise install`，本次只做了读路径与损坏路径的界面断言；
  写入路径由核心单测 + 命令层调用点覆盖。
- 导出内容含工具名与版本（不含完整路径：`tool` / `version` / `edition` / `scope`），
  但「本机工具名」本身仍可能暴露环境，界面固定提示「请自行检查」。
- 清空只 `DELETE FROM events`，不 `VACUUM`：文件不会缩小，删除的行在 sqlite 空闲页里可能残留——
  因此导出选择 Markdown 而不是 sqlite 文件（ADR-0030）。
- 历史没有保留期与容量上限；目前只有手动清空。

## 后续

- **M4-03 落地后要补第三个写入点**：按安装方式更新（self-update / winget / scoop / brew）完成后，
  在命令层写一条 `kind = update`（需要新增枚举值并同步 `viewModel.historyKindLabel` 与 ADR-0030 的表说明；
  表结构本身不用改）。
- 如果 M4-03 的更新入口也在诊断页，注意与历史卡片放在同一页时的按钮层级（导出/清空都是 `.btn.sm`，
  不要引入第二个 `.btn.primary`）。
