//! 操作历史（M4-05）：**只**记录本应用自己发起的安装/升级动作，存本机 SQLite。
//!
//! 边界（ADR-0026 存储决策 + ADR-0030 表结构）：
//! - 只写应用发起的动作（单项安装、批量安装的每项结果、工具升级结果），不读取、不导入 mise 的其它使用；
//! - 不联网、不上报；库文件在应用数据目录，路径由调用方传入，核心层不猜目录；
//! - 打不开或表结构损坏 → 返回 [`Error`]，**不删库、不重建**（与 ADR-0012 的清单草稿同一纪律）；
//! - 导出的是人可读的 Markdown 文本，不是 sqlite 文件本身。
//!
//! 时间：不引入 chrono / time 依赖，用 `std::time::SystemTime` + 自写的 UTC 格式化
//! （ADR-0030 记录了这条取舍）。`at` 一律是 RFC3339 UTC，例如 `2026-12-08T08:30:00Z`。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::basket::{BasketItem, Scope};
use crate::install::{InstallOutcome, InstallResult, InstallStatus};
use crate::Error;

/// 表结构版本；`meta.schema_version` 记录的即此值。迁移入口留空，但版本不符会直接报错。
pub const SCHEMA_VERSION: i64 = 1;

/// 动作类型：一次单项安装、批量安装中的一项。刻意只有这两种。
pub const KIND_INSTALL: &str = "install";
pub const KIND_BATCH: &str = "batch";
pub const KIND_UPGRADE: &str = "upgrade";

/// 单条说明（失败原因等）保留的字符上限：历史是摘要，不是日志。
const MESSAGE_LIMIT: usize = 300;

const SCHEMA_SQL: &str = "\
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL,
    kind      TEXT NOT NULL,
    tool      TEXT,
    version   TEXT,
    edition   TEXT,
    scope     TEXT,
    outcome   TEXT,
    exit_code INTEGER,
    message   TEXT
);";

/// 一条历史记录。`at` 为 RFC3339 UTC；其余字段缺失时如实留空，不补零值。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEvent {
    pub at: String,
    pub kind: String,
    pub tool: Option<String>,
    pub version: Option<String>,
    pub edition: Option<String>,
    pub scope: Option<String>,
    pub outcome: Option<String>,
    pub exit_code: Option<i32>,
    pub message: Option<String>,
}

impl HistoryEvent {
    /// 新建一条记录并打上当前 UTC 时间；调用方只填事实字段。
    pub fn new(kind: impl Into<String>) -> Self {
        Self {
            at: now_rfc3339(),
            kind: kind.into(),
            tool: None,
            version: None,
            edition: None,
            scope: None,
            outcome: None,
            exit_code: None,
            message: None,
        }
    }
}

/// 历史库文件路径：应用数据目录下，与 `basket.json` 同级（ADR-0026）。
/// 调用方给目录，核心层不猜。
pub fn library_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("history.sqlite3")
}

/// 已打开的历史库。每次命令建一个连接即可：SQLite 打开成本极低，
/// 这样不必把非 `Sync` 的连接放进 Tauri 的全局状态。
pub struct History {
    conn: Connection,
    path: PathBuf,
}

/// 只暴露路径：连接对象带缓冲与句柄，打印它对排查没有帮助。
impl std::fmt::Debug for History {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("History")
            .field("path", &self.path)
            .finish()
    }
}

impl History {
    /// 打开（必要时初始化）历史库。
    ///
    /// 顺序刻意是「先只读探查、再建表」：损坏文件在第一步就报错，
    /// 不会因为 `CREATE TABLE IF NOT EXISTS` 而留下任何写入痕迹（ADR-0012 / ADR-0030）。
    pub fn open(path: &Path) -> Result<Self, Error> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|source| Error::Io {
                    context: format!("could not create history directory: {}", parent.display()),
                    source,
                })?;
            }
        }

        let conn = Connection::open(path).map_err(|source| {
            sql_error(
                format!("could not open history database: {}", path.display()),
                source,
            )
        })?;

        match read_schema_version(&conn, path)? {
            None => {
                // 全新库：建表并写入版本。只有这一步会改文件。
                conn.execute_batch(SCHEMA_SQL).map_err(|source| {
                    sql_error(
                        format!("could not create history tables: {}", path.display()),
                        source,
                    )
                })?;
                conn.execute(
                    "INSERT INTO meta(key, value) VALUES ('schema_version', ?1)",
                    params![SCHEMA_VERSION.to_string()],
                )
                .map_err(|source| {
                    sql_error(
                        format!("could not write history schema version: {}", path.display()),
                        source,
                    )
                })?;
            }
            Some(version) if version == SCHEMA_VERSION => {
                // 版本对得上，但仍要确认表结构可读：缺表/缺列属于损坏，不重建。
                verify_events_table(&conn, path)?;
            }
            Some(version) => {
                return Err(Error::History {
                    context: format!("unsupported history schema: {}", path.display()),
                    message: format!(
                        "history schema version {version} is not supported (expected {SCHEMA_VERSION}); the file was left unchanged"
                    ),
                })
            }
        }

        Ok(Self {
            conn,
            path: path.to_path_buf(),
        })
    }

    /// 库文件路径（供界面说明记录位置）。
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// 追加一条记录，返回自增 id。`at` 为空时补当前时间。
    pub fn record(&self, event: &HistoryEvent) -> Result<i64, Error> {
        let at = if event.at.trim().is_empty() {
            now_rfc3339()
        } else {
            event.at.clone()
        };
        self.conn
            .execute(
                "INSERT INTO events(at, kind, tool, version, edition, scope, outcome, exit_code, message)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    at,
                    event.kind,
                    event.tool,
                    event.version,
                    event.edition,
                    event.scope,
                    event.outcome,
                    event.exit_code,
                    event.message,
                ],
            )
            .map_err(|source| {
                sql_error(
                    format!("could not record history event: {}", self.path.display()),
                    source,
                )
            })?;
        Ok(self.conn.last_insert_rowid())
    }

    /// 最近 `limit` 条，**新的在前**。`limit = 0` 返回空列表（不做「0 视为全部」的猜测）。
    pub fn recent(&self, limit: u32) -> Result<Vec<HistoryEvent>, Error> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT at, kind, tool, version, edition, scope, outcome, exit_code, message
                 FROM events ORDER BY id DESC LIMIT ?1",
            )
            .map_err(|source| {
                sql_error(
                    format!("could not read history: {}", self.path.display()),
                    source,
                )
            })?;

        let rows = statement
            .query_map(params![i64::from(limit)], |row| {
                Ok(HistoryEvent {
                    at: row.get(0)?,
                    kind: row.get(1)?,
                    tool: row.get(2)?,
                    version: row.get(3)?,
                    edition: row.get(4)?,
                    scope: row.get(5)?,
                    outcome: row.get(6)?,
                    exit_code: row.get(7)?,
                    message: row.get(8)?,
                })
            })
            .map_err(|source| {
                sql_error(
                    format!("could not read history: {}", self.path.display()),
                    source,
                )
            })?;

        let mut events = Vec::new();
        for row in rows {
            events.push(row.map_err(|source| {
                sql_error(
                    format!("could not read history row: {}", self.path.display()),
                    source,
                )
            })?);
        }
        Ok(events)
    }

    /// 总条数（界面显示「共 N 条」）。
    pub fn total(&self) -> Result<u64, Error> {
        let count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
            .map_err(|source| {
                sql_error(
                    format!("could not count history: {}", self.path.display()),
                    source,
                )
            })?;
        Ok(count.max(0) as u64)
    }

    /// 清空全部记录（用户显式动作，二次确认由界面负责）。返回删除条数。
    pub fn clear(&self) -> Result<usize, Error> {
        self.conn
            .execute("DELETE FROM events", [])
            .map_err(|source| {
                sql_error(
                    format!("could not clear history: {}", self.path.display()),
                    source,
                )
            })
    }

    /// 导出为人可读的 Markdown（**不**导出 sqlite 文件）。返回导出的条数。
    ///
    /// 内容含本机工具名与版本，因此界面必须在导出前提示「请自行检查」（ADR-0030）。
    pub fn export_markdown(&self, path: &Path) -> Result<usize, Error> {
        let events = self.exportable()?;
        let text = render_markdown(&events, &now_rfc3339());

        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|source| Error::Io {
                    context: format!("could not create export directory: {}", parent.display()),
                    source,
                })?;
            }
        }
        fs::write(path, text).map_err(|source| Error::Io {
            context: format!("could not write history export: {}", path.display()),
            source,
        })?;
        Ok(events.len())
    }

    /// 导出用：全部记录，按时间正序（id 正序），便于人从上往下读。
    fn exportable(&self) -> Result<Vec<HistoryEvent>, Error> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT at, kind, tool, version, edition, scope, outcome, exit_code, message
                 FROM events ORDER BY id ASC",
            )
            .map_err(|source| {
                sql_error(
                    format!("could not read history: {}", self.path.display()),
                    source,
                )
            })?;
        let rows = statement
            .query_map([], |row| {
                Ok(HistoryEvent {
                    at: row.get(0)?,
                    kind: row.get(1)?,
                    tool: row.get(2)?,
                    version: row.get(3)?,
                    edition: row.get(4)?,
                    scope: row.get(5)?,
                    outcome: row.get(6)?,
                    exit_code: row.get(7)?,
                    message: row.get(8)?,
                })
            })
            .map_err(|source| {
                sql_error(
                    format!("could not read history: {}", self.path.display()),
                    source,
                )
            })?;

        let mut events = Vec::new();
        for row in rows {
            events.push(row.map_err(|source| {
                sql_error(
                    format!("could not read history row: {}", self.path.display()),
                    source,
                )
            })?);
        }
        Ok(events)
    }
}

/// 把一个单项安装结果折成历史记录。命令层在 `install_item` 返回后调用。
pub fn event_for_install(result: &InstallResult) -> HistoryEvent {
    let mut event = HistoryEvent::new(KIND_INSTALL);
    event.tool = Some(result.plan.tool.clone());
    event.version = result.plan.version.clone();
    event.edition = result.plan.edition.clone();
    event.scope = Some(scope_label(result.plan.scope).to_string());
    event.outcome = Some(outcome_label(result.outcome.status).to_string());
    event.exit_code = result.outcome.exit_code;
    event.message = failure_message(&result.outcome);
    event
}

/// 把一次工具升级结果折成历史记录（M11）。`version` 记录升级后的目标版本。
pub fn event_for_upgrade(
    tool: &str,
    target: &str,
    status: InstallStatus,
    exit_code: Option<i32>,
) -> HistoryEvent {
    let mut event = HistoryEvent::new(KIND_UPGRADE);
    event.tool = Some(tool.trim().to_string());
    event.version = Some(target.trim().to_string());
    event.scope = Some("global".to_string());
    event.outcome = Some(outcome_label(status).to_string());
    event.exit_code = exit_code;
    event
}

/// 把批量安装中的「某项结束」折成历史记录。`item` 是批次里对应下标的清单项。
pub fn event_for_batch(
    item: &BasketItem,
    status: InstallStatus,
    exit_code: Option<i32>,
) -> HistoryEvent {
    let mut event = HistoryEvent::new(KIND_BATCH);
    event.tool = Some(item.tool.trim().to_string());
    event.version = item.version.clone();
    event.edition = item.edition.clone();
    event.scope = Some(scope_label(item.scope).to_string());
    event.outcome = Some(outcome_label(status).to_string());
    event.exit_code = exit_code;
    event
}

/// 与 `Scope` 的 JSON 取值一致（`global` / `installOnly`），方便界面直接复用标签。
fn scope_label(scope: Scope) -> &'static str {
    match scope {
        Scope::Global => "global",
        Scope::InstallOnly => "installOnly",
    }
}

/// 与 `InstallStatus` 的 JSON 取值一致（ADR-0019：取消不是失败）。
fn outcome_label(status: InstallStatus) -> &'static str {
    match status {
        InstallStatus::Succeeded => "succeeded",
        InstallStatus::Failed => "failed",
        InstallStatus::Cancelled => "cancelled",
    }
}

/// 失败时保留一行原因（优先 stderr 的第一条非空行），便于事后判断是网络、权限还是版本不存在。
/// 成功与取消不写说明：历史是摘要，不是日志。
fn failure_message(outcome: &InstallOutcome) -> Option<String> {
    if outcome.status != InstallStatus::Failed {
        return None;
    }
    let line = outcome
        .stderr
        .lines()
        .chain(outcome.stdout.lines())
        .map(str::trim)
        .find(|line| !line.is_empty())?;
    Some(truncate(line, MESSAGE_LIMIT))
}

fn truncate(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_string();
    }
    let mut clipped: String = text.chars().take(limit).collect();
    clipped.push('…');
    clipped
}

fn render_markdown(events: &[HistoryEvent], exported_at: &str) -> String {
    let mut text = String::new();
    text.push_str("# mise-ui 操作历史\n\n");
    text.push_str(&format!("- 导出时间（UTC）：{exported_at}\n"));
    text.push_str(&format!("- 记录条数：{}\n", events.len()));
    text.push_str(
        "- 来源：本机 history.sqlite3；只记录 mise-ui 自己发起的安装与工具升级动作，不包含 mise 的其它使用。\n",
    );
    text.push_str("- 注意：内容含本机工具名与版本，分享前请自行检查。\n\n");
    text.push_str("| 时间 (UTC) | 动作 | 工具 | 版本 | 发行版 | 范围 | 结果 | 退出码 | 说明 |\n");
    text.push_str("| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n");
    for event in events {
        let exit_code = event
            .exit_code
            .map(|code| code.to_string())
            .unwrap_or_else(|| "—".to_string());
        text.push_str(&format!(
            "| {} | {} | {} | {} | {} | {} | {} | {} | {} |\n",
            escape_cell(&event.at),
            escape_cell(&event.kind),
            escape_cell(event.tool.as_deref().unwrap_or("—")),
            escape_cell(event.version.as_deref().unwrap_or("—")),
            escape_cell(event.edition.as_deref().unwrap_or("—")),
            escape_cell(event.scope.as_deref().unwrap_or("—")),
            escape_cell(event.outcome.as_deref().unwrap_or("—")),
            exit_code,
            escape_cell(event.message.as_deref().unwrap_or("—")),
        ));
    }
    text
}

/// Markdown 表格里的 `|` 与换行会破坏表格，直接替换为空格。
fn escape_cell(value: &str) -> String {
    value.replace('|', "\\|").replace(['\r', '\n'], " ")
}

fn sql_error(context: String, source: rusqlite::Error) -> Error {
    Error::History {
        context,
        message: source.to_string(),
    }
}

/// 读 `meta.schema_version`；返回 `None` 表示「还没初始化」（没有 meta 表）。
///
/// 先读 `PRAGMA schema_version`：对非 sqlite 文件会直接失败，且**不会写入**任何字节。
fn read_schema_version(conn: &Connection, path: &Path) -> Result<Option<i64>, Error> {
    conn.query_row("PRAGMA schema_version", [], |row| row.get::<_, i64>(0))
        .map_err(|source| {
            sql_error(
                format!("history database is not readable: {}", path.display()),
                source,
            )
        })?;

    let meta_exists: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
            [],
            |row| row.get(0),
        )
        .map_err(|source| {
            sql_error(
                format!("could not inspect history schema: {}", path.display()),
                source,
            )
        })?;
    if meta_exists == 0 {
        return Ok(None);
    }

    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'schema_version'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|source| {
            sql_error(
                format!("could not read history schema version: {}", path.display()),
                source,
            )
        })?;

    match raw {
        None => Err(Error::History {
            context: format!("history schema is incomplete: {}", path.display()),
            message: "meta table exists but schema_version is missing; the file was left unchanged"
                .to_string(),
        }),
        Some(value) => value.parse::<i64>().map(Some).map_err(|_| Error::History {
            context: format!("history schema is unreadable: {}", path.display()),
            message: format!("schema_version value {value:?} is not a number"),
        }),
    }
}

/// 版本对得上也要确认表结构可读：缺表 / 缺列属于损坏，**不重建**。
fn verify_events_table(conn: &Connection, path: &Path) -> Result<(), Error> {
    conn.query_row(
        "SELECT id, at, kind, tool, version, edition, scope, outcome, exit_code, message
         FROM events LIMIT 0",
        [],
        |row| row.get::<_, i64>(0),
    )
    .optional()
    .map_err(|source| {
        sql_error(
            format!("history tables are damaged: {}", path.display()),
            source,
        )
    })?;
    Ok(())
}

/// 当前 UTC 时间的 RFC3339 字符串（秒级精度）。
pub fn now_rfc3339() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0);
    format_unix_rfc3339(seconds)
}

/// 把 Unix 秒格式化成 RFC3339 UTC（`YYYY-MM-DDTHH:MM:SSZ`）。
///
/// 自写而不是引入时间库：只需要一种固定格式，见 ADR-0030 的取舍说明。
fn format_unix_rfc3339(seconds: i64) -> String {
    let days = seconds.div_euclid(86_400);
    let seconds_of_day = seconds.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = seconds_of_day / 3_600;
    let minute = (seconds_of_day % 3_600) / 60;
    let second = seconds_of_day % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

/// Howard Hinnant 的 civil_from_days：把「自 1970-01-01 起的天数」换成公历日期。
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if month <= 2 { year + 1 } else { year };
    (year, month, day)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::basket::BasketItem;
    use crate::install::{InstallOutcome, InstallPlan, InstallStatus};
    use crate::preflight::{PreflightItem, PreflightKind, PreflightReason};
    use std::env;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    fn temp_dir(tag: &str) -> PathBuf {
        let id = COUNTER.fetch_add(1, Ordering::SeqCst);
        let dir =
            env::temp_dir().join(format!("mise-ui-history-{tag}-{}-{id}", std::process::id()));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn upgrade_event_records_target_version_and_status() {
        let ok = event_for_upgrade("node", "24.24.0", InstallStatus::Succeeded, Some(0));
        assert_eq!(ok.kind, KIND_UPGRADE);
        assert_eq!(ok.tool.as_deref(), Some("node"));
        assert_eq!(ok.version.as_deref(), Some("24.24.0"));
        assert_eq!(ok.scope.as_deref(), Some("global"));
        assert_eq!(ok.outcome.as_deref(), Some("succeeded"));
        assert_eq!(ok.exit_code, Some(0));

        let cancelled = event_for_upgrade(
            "java",
            "temurin-25.0.5.1+2.0.LTS",
            InstallStatus::Cancelled,
            None,
        );
        assert_eq!(cancelled.outcome.as_deref(), Some("cancelled"));
    }

    fn event(kind: &str, tool: &str, version: &str, outcome: &str) -> HistoryEvent {
        let mut event = HistoryEvent::new(kind);
        event.at = "2026-12-08T08:00:00Z".to_string();
        event.tool = Some(tool.to_string());
        event.version = Some(version.to_string());
        event.edition = None;
        event.scope = Some("global".to_string());
        event.outcome = Some(outcome.to_string());
        event.exit_code = Some(0);
        event.message = None;
        event
    }

    #[test]
    fn fresh_database_initializes_schema_and_reports_version() {
        let dir = temp_dir("fresh");
        let path = library_path(&dir);
        let history = History::open(&path).expect("open fresh database");

        assert!(path.is_file());
        assert_eq!(history.total().expect("count"), 0);

        let version: String = history
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key = 'schema_version'",
                [],
                |row| row.get(0),
            )
            .expect("schema version");
        assert_eq!(version, SCHEMA_VERSION.to_string());

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn record_then_recent_roundtrips_fields_newest_first() {
        let dir = temp_dir("roundtrip");
        let path = library_path(&dir);
        let history = History::open(&path).expect("open");

        history
            .record(&event(KIND_INSTALL, "maven", "3.9.16", "succeeded"))
            .expect("record 1");
        let mut failed = event(KIND_BATCH, "gradle", "8.10.2", "failed");
        failed.exit_code = Some(1);
        failed.edition = Some("temurin".to_string());
        failed.message = Some("ERROR download failed".to_string());
        history.record(&failed).expect("record 2");

        let recent = history.recent(10).expect("recent");
        assert_eq!(recent.len(), 2);
        assert_eq!(recent[0].tool.as_deref(), Some("gradle"));
        assert_eq!(recent[0].kind, KIND_BATCH);
        assert_eq!(recent[0].edition.as_deref(), Some("temurin"));
        assert_eq!(recent[0].exit_code, Some(1));
        assert_eq!(recent[0].message.as_deref(), Some("ERROR download failed"));
        assert_eq!(recent[1].tool.as_deref(), Some("maven"));
        assert_eq!(recent[1].scope.as_deref(), Some("global"));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn recent_respects_limit_boundaries() {
        let dir = temp_dir("limit");
        let history = History::open(&library_path(&dir)).expect("open");
        for index in 0..3 {
            history
                .record(&event(
                    KIND_INSTALL,
                    "node",
                    &format!("24.{index}.0"),
                    "succeeded",
                ))
                .expect("record");
        }

        assert_eq!(history.recent(0).expect("limit 0").len(), 0);
        assert_eq!(history.recent(2).expect("limit 2").len(), 2);
        assert_eq!(
            history.recent(2).expect("limit 2")[0].version.as_deref(),
            Some("24.2.0")
        );
        assert_eq!(history.recent(99).expect("limit over total").len(), 3);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn clear_removes_every_event_but_keeps_the_file() {
        let dir = temp_dir("clear");
        let path = library_path(&dir);
        let history = History::open(&path).expect("open");
        history
            .record(&event(KIND_INSTALL, "node", "24.21.0", "succeeded"))
            .expect("record");

        assert_eq!(history.clear().expect("clear"), 1);
        assert_eq!(history.total().expect("count"), 0);
        assert_eq!(history.recent(20).expect("recent").len(), 0);
        assert!(path.is_file(), "清空不应删除库文件");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn export_markdown_contains_the_key_fields() {
        let dir = temp_dir("export");
        let history = History::open(&library_path(&dir)).expect("open");
        let mut failed = event(KIND_BATCH, "gradle", "8.10.2", "failed");
        failed.exit_code = Some(1);
        failed.message = Some("ERROR | download failed".to_string());
        history
            .record(&event(KIND_INSTALL, "maven", "3.9.16", "succeeded"))
            .expect("record ok");
        history.record(&failed).expect("record failed");

        let export_path = dir.join("history-export.md");
        let count = history.export_markdown(&export_path).expect("export");
        assert_eq!(count, 2);

        let text = fs::read_to_string(&export_path).expect("read export");
        assert!(text.contains("# mise-ui 操作历史"), "{text}");
        assert!(text.contains("记录条数：2"), "{text}");
        assert!(text.contains("maven"), "{text}");
        assert!(text.contains("3.9.16"), "{text}");
        assert!(text.contains("gradle"), "{text}");
        assert!(text.contains("failed"), "{text}");
        assert!(text.contains("2026-12-08T08:00:00Z"), "{text}");
        assert!(
            text.contains("ERROR \\| download failed"),
            "竖线必须转义：{text}"
        );
        assert!(!text.contains("SQLite format"), "导出的是文本，不是数据库");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn corrupt_file_is_reported_and_left_byte_for_byte_untouched() {
        let dir = temp_dir("corrupt");
        let path = library_path(&dir);
        let garbage = b"this is definitely not a sqlite database".to_vec();
        fs::write(&path, &garbage).expect("write garbage");

        let error = History::open(&path).expect_err("corrupt database must fail");
        assert!(matches!(error, Error::History { .. }), "{error:?}");
        assert_eq!(
            fs::read(&path).expect("read back"),
            garbage,
            "损坏文件不得被改写"
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn schema_version_mismatch_is_reported_without_rebuilding() {
        let dir = temp_dir("version");
        let path = library_path(&dir);
        {
            let history = History::open(&path).expect("open");
            history
                .record(&event(KIND_INSTALL, "node", "24.21.0", "succeeded"))
                .expect("record");
            history
                .conn
                .execute(
                    "UPDATE meta SET value = '999' WHERE key = 'schema_version'",
                    [],
                )
                .expect("bump version");
        }

        let error = History::open(&path).expect_err("unknown schema must fail");
        assert!(matches!(error, Error::History { .. }), "{error:?}");

        // 记录仍在、版本仍是 999：没有迁移也没有重建。
        let conn = Connection::open(&path).expect("raw open");
        let version: String = conn
            .query_row(
                "SELECT value FROM meta WHERE key = 'schema_version'",
                [],
                |row| row.get(0),
            )
            .expect("version");
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
            .expect("events");
        assert_eq!(version, "999");
        assert_eq!(count, 1);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn missing_events_table_is_reported_not_recreated() {
        let dir = temp_dir("missing-table");
        let path = library_path(&dir);
        {
            let history = History::open(&path).expect("open");
            history
                .conn
                .execute_batch("DROP TABLE events")
                .expect("drop events");
        }

        let error = History::open(&path).expect_err("missing events table must fail");
        assert!(matches!(error, Error::History { .. }), "{error:?}");

        let conn = Connection::open(&path).expect("raw open");
        let exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'events'",
                [],
                |row| row.get(0),
            )
            .expect("inspect");
        assert_eq!(exists, 0, "缺表不应被静默重建");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rfc3339_formats_known_epochs() {
        assert_eq!(format_unix_rfc3339(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_unix_rfc3339(1_700_000_000), "2023-11-14T22:13:20Z");
        assert_eq!(format_unix_rfc3339(1_797_000_000), "2026-12-11T14:40:00Z");
        let now = now_rfc3339();
        assert_eq!(now.len(), 20, "{now}");
        assert!(now.ends_with('Z'), "{now}");
        assert_eq!(&now[4..5], "-");
        assert_eq!(&now[10..11], "T");
    }

    fn plan(tool: &str, version: &str, scope: Scope) -> InstallPlan {
        InstallPlan {
            prepare_args: Vec::new(),
            tool: tool.to_string(),
            version: Some(version.to_string()),
            edition: Some("temurin".to_string()),
            scope,
            spec: format!("{tool}@{version}"),
            args: vec!["install".to_string(), format!("{tool}@{version}")],
            display: format!("mise install {tool}@{version}"),
            writes_config: false,
            target_config: None,
            preflight: PreflightItem {
                tool: tool.to_string(),
                version: Some(version.to_string()),
                edition: None,
                scope,
                kind: PreflightKind::New,
                reason: PreflightReason::ToolNotInstalled,
                installed_versions: Vec::new(),
                related_version: None,
                command: format!("mise install {tool}@{version}"),
            },
            requires_confirmation: false,
            config_note: None,
        }
    }

    #[test]
    fn install_event_carries_plan_and_outcome_facts() {
        let result = InstallResult {
            plan: plan("maven", "3.9.16", Scope::Global),
            outcome: InstallOutcome {
                status: InstallStatus::Failed,
                exit_code: Some(2),
                stdout: String::new(),
                stderr: "  \nERROR unable to download\nsecond line".to_string(),
                duration_ms: 120,
            },
        };

        let event = event_for_install(&result);
        assert_eq!(event.kind, KIND_INSTALL);
        assert_eq!(event.tool.as_deref(), Some("maven"));
        assert_eq!(event.version.as_deref(), Some("3.9.16"));
        assert_eq!(event.edition.as_deref(), Some("temurin"));
        assert_eq!(event.scope.as_deref(), Some("global"));
        assert_eq!(event.outcome.as_deref(), Some("failed"));
        assert_eq!(event.exit_code, Some(2));
        assert_eq!(event.message.as_deref(), Some("ERROR unable to download"));
        assert!(event.at.ends_with('Z'));
    }

    #[test]
    fn successful_and_cancelled_events_keep_no_failure_message() {
        let item = BasketItem {
            tool: "bun".to_string(),
            version: None,
            edition: None,
            scope: Scope::InstallOnly,
            sources: vec!["tools".to_string()],
        };
        let ok = event_for_batch(&item, InstallStatus::Succeeded, Some(0));
        assert_eq!(ok.kind, KIND_BATCH);
        assert_eq!(ok.outcome.as_deref(), Some("succeeded"));
        assert_eq!(ok.scope.as_deref(), Some("installOnly"));
        assert_eq!(ok.message, None);

        let cancelled = event_for_batch(&item, InstallStatus::Cancelled, None);
        assert_eq!(cancelled.outcome.as_deref(), Some("cancelled"));
        assert_eq!(cancelled.exit_code, None);

        // 未指定版本时如实留空，不填 latest 之类的猜测。
        assert_eq!(cancelled.version, None);
    }

    #[test]
    fn failure_message_is_truncated_to_keep_history_readable() {
        let result = InstallResult {
            plan: plan("node", "24.21.0", Scope::InstallOnly),
            outcome: InstallOutcome {
                status: InstallStatus::Failed,
                exit_code: None,
                stdout: String::new(),
                stderr: "x".repeat(500),
                duration_ms: 1,
            },
        };

        let message = event_for_install(&result).message.expect("message");
        assert_eq!(
            message.chars().count(),
            MESSAGE_LIMIT + 1,
            "截断后应带省略号"
        );
        assert!(message.ends_with('…'));
    }
}
