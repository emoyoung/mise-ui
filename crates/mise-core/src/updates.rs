//! 工具更新检查与一键升级（M11）。
//!
//! 边界：
//! - **检查**只读：`mise ls --global --json`、`mise outdated --global [--bump] --json`、
//!   `mise latest <tool>@<request>`；不写配置，不执行升级；
//! - **升级计划**只读：执行前重新读快照并重新解析目标，不信任前端传来的旧版本；
//! - **执行**由调用方确认后才调用 [`run_upgrade`]，命令参数用数组，不拼 shell；
//! - 执行会写全局配置的项在命令运行前备份目标配置文件，失败或取消后恢复；
//! - 版本线策略是工具级显式规则表：Maven / Python / Rust / Bun 等按 `major.minor`，
//!   Node / Java / .NET 按 `major`（Java 带 edition），表外工具保持精确锁定，不猜测。
//!
//! 版本请求的精度就是 mise 的升级范围：`3.9` 只能升 3.9.x，`3.10` 才能进 3.10 线；
//! `--bump` 会跨过请求范围且不区分版本线，因此本模块默认不使用 `--bump` 执行升级。

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::binary;
use crate::edition;
use crate::install::{self, InstallOutcome, InstallStatus};
use crate::model::{OutdatedTool, ToolInstall, ToolSource, ToolVersion};
use crate::parse;
use crate::stream::{self, CancelFlag, Runner};
use crate::Error;

/// `mise ls` 是本地只读快照，但也不能无限等：卡住会占住升级入口。
pub(crate) const LS_TIMEOUT: Duration = Duration::from_secs(20);
/// `latest` 单次解析上限。
pub(crate) const UPDATE_TIMEOUT: Duration = Duration::from_secs(30);
/// `outdated` 一次会查询多个工具，给更宽的预算。
pub(crate) const OUTDATED_TIMEOUT: Duration = Duration::from_secs(45);
/// 一次检查里所有 `mise latest` 调用共享的总预算，避免 N 个精确 pin 最坏等 N×30s。
pub(crate) const LATEST_BUDGET: Duration = Duration::from_secs(60);

/// 版本请求策略。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdatePolicy {
    /// `latest`：跟随后端最新版本，可跨主版本。
    Latest,
    /// 版本线（如 `24`、`3.9`、`temurin-25`）：只在线内升级。
    Line,
    /// 显式通道（`stable` / `lts` / `nightly` 等）。
    Channel,
    /// 精确锁定版本：默认内容不动；升级时按同一版本线解析目标。
    Exact,
}

/// 一个默认升级项（当前请求允许的最新建，或精确 pin 同线最新）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolUpdate {
    pub tool: String,
    pub current: String,
    pub target: String,
    /// 配置里当前写的请求（例如 `20` / `24.21.0` / `latest`）。
    pub requested: String,
    pub policy: UpdatePolicy,
    /// 精确 pin 可迁移到的版本线（例如 `24` / `temurin-25` / `3.9`）。
    #[serde(default)]
    pub line_request: Option<String>,
    #[serde(default)]
    pub release_url: Option<String>,
    #[serde(default)]
    pub source: Option<ToolSource>,
}

/// 跨版本线的候选升级：默认不选中，必须由用户明确选择。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineCandidate {
    pub tool: String,
    pub current: String,
    pub target: String,
    pub requested: String,
    pub current_line: String,
    pub target_line: String,
    #[serde(default)]
    pub release_url: Option<String>,
    #[serde(default)]
    pub source: Option<ToolSource>,
}

/// 一次检查的全部结果：默认升级项 + 需要用户确认的跨线候选 + 非致命提示。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReport {
    pub items: Vec<ToolUpdate>,
    pub line_candidates: Vec<LineCandidate>,
    #[serde(default)]
    pub warnings: Vec<String>,
}

/// 升级请求的执行方式。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpgradeMode {
    /// 当前请求范围内升级：`mise upgrade --global <tool>`，不改配置。
    Request,
    /// 改为指定版本线并升级：`mise upgrade --global <tool>@<line>`（请求不同则改配置）。
    Line,
    /// 保持精确锁定并升级到同线最新：`mise use --global --pin <tool>@<target>`。
    Exact,
}

/// 前端选中的升级项；执行时会重新解析并校验 `current` / `expectedTarget`。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeSelection {
    pub tool: String,
    pub mode: UpgradeMode,
    #[serde(default)]
    pub line_request: Option<String>,
    #[serde(default)]
    pub current: Option<String>,
    #[serde(default)]
    pub expected_target: Option<String>,
}

/// 升级计划中的一项：命令、目标版本与配置请求变化都已算好，尚未执行。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradePlanItem {
    pub tool: String,
    pub current: String,
    pub target: String,
    pub requested: String,
    /// 执行后配置里会写的新请求；不改配置时为 `None`。
    pub next_request: Option<String>,
    pub policy: UpdatePolicy,
    pub mode: UpgradeMode,
    #[serde(default)]
    pub line_request: Option<String>,
    pub args: Vec<String>,
    pub display: String,
    pub writes_config: bool,
    #[serde(default)]
    pub target_config: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradePlan {
    pub items: Vec<UpgradePlanItem>,
    pub writes_config: usize,
}

/// 写配置项在失败/取消后的配置状态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConfigChangeState {
    /// 项成功，配置保持新写入的内容。
    Written,
    /// 项失败/取消，已恢复执行前的原配置。
    Restored,
    /// 项失败/取消，备份存在但恢复失败（或无法写回）。
    RestoreFailed,
    /// 项失败/取消，执行前无法备份（未报告路径或读取失败），配置状态未知。
    NotBackedUp,
}

/// 单个写配置项的备份/恢复报告，随结果与 `done` 事件返回界面。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigChangeReport {
    pub tool: String,
    pub target_config: Option<String>,
    /// 落盘的原配置备份路径（应用数据目录 `state/upgrade-backups/`）。
    pub backup_path: Option<String>,
    pub state: ConfigChangeState,
    #[serde(default)]
    pub message: Option<String>,
}

/// 升级推送事件（Tauri `upgrade://batch`）；顺序与批量安装一致。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UpgradeEvent {
    Started {
        index: usize,
        total: usize,
        tool: String,
        current: String,
        target: String,
        command: String,
    },
    Line {
        index: usize,
        stream: String,
        line: String,
        transient: bool,
    },
    Finished {
        index: usize,
        tool: String,
        current: String,
        target: String,
        status: InstallStatus,
        exit_code: Option<i32>,
        duration_ms: u64,
    },
    Failed {
        message: String,
    },
    Done {
        cancelled: bool,
        succeeded: usize,
        failed: usize,
        cancelled_items: usize,
        skipped: usize,
        #[serde(default)]
        config_reports: Vec<ConfigChangeReport>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpgradeItemResult {
    pub index: usize,
    pub tool: String,
    pub target: String,
    pub status: InstallStatus,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub stderr_tail: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpgradeResult {
    pub items: Vec<UpgradeItemResult>,
    pub total: usize,
    pub cancelled: bool,
    pub succeeded: usize,
    pub failed: usize,
    pub cancelled_items: usize,
    pub skipped: usize,
    pub config_reports: Vec<ConfigChangeReport>,
}

// ---------------------------------------------------------------------------
// 版本线策略
// ---------------------------------------------------------------------------

/// 版本线粒度：保留多少个数字段作为“同一条线”。
///
/// 这是显式工具规则表，不做通用 semver 推断：Maven 的 3.9 与 3.10 差异大，必须按
/// `major.minor` 拆线；Node / Java / .NET 的 LTS 约定按主版本；表外工具保持锁定。
fn line_depth(tool: &str) -> Option<usize> {
    match tool.trim().to_ascii_lowercase().as_str() {
        "node" | "nodejs" | "java" | "dotnet" => Some(1),
        "maven" | "gradle" | "python" | "rust" | "bun" | "pnpm" | "ruby" | "php" => Some(2),
        _ => None,
    }
}

/// Python 的 pypy 版本线就是 edition 本身（`pypy3.12`）。`edition::version_part`
/// 对没有 `-` 的字符串返回空，因此这里单独识别，供数值比较与请求校验复用。
fn python_pypy_line(text: &str) -> Option<String> {
    let lower = text.trim().to_ascii_lowercase();
    let rest = lower.strip_prefix("pypy")?;
    let parts: Vec<&str> = rest.split('.').collect();
    let valid = parts.len() >= 2
        && parts.iter().all(|part| {
            !part.is_empty() && part.chars().all(|character| character.is_ascii_digit())
        });
    valid.then(|| format!("pypy{rest}"))
}

fn parse_number_parts(text: &str) -> Option<Vec<u64>> {
    let core: String = text
        .chars()
        .take_while(|character| character.is_ascii_digit() || *character == '.')
        .collect();
    if core.is_empty() {
        return None;
    }
    let mut numbers = Vec::new();
    for piece in core.split('.') {
        if piece.is_empty() {
            return None;
        }
        numbers.push(piece.parse::<u64>().ok()?);
    }
    if numbers.is_empty() {
        None
    } else {
        Some(numbers)
    }
}

/// 版本字符串去掉发行版前缀后的数字核心（只取开头连续的 `数字(.数字)*`）。
fn version_core(version: &str) -> Option<Vec<u64>> {
    let version = version.trim();
    if let Some(pypy) = python_pypy_line(version) {
        let rest = pypy.strip_prefix("pypy")?;
        return parse_number_parts(rest);
    }
    let part = edition::version_part(version);
    let part = part
        .strip_prefix('v')
        .or_else(|| part.strip_prefix('V'))
        .unwrap_or(part);
    parse_number_parts(part)
}

fn version_key(version: &str) -> Option<Vec<u64>> {
    let mut key = version_core(version)?;
    while key.len() > 1 && key.last() == Some(&0) {
        key.pop();
    }
    Some(key)
}

fn compare_versions(left: &str, right: &str) -> Option<Ordering> {
    match (version_key(left), version_key(right)) {
        (Some(left), Some(right)) => Some(left.cmp(&right)),
        _ => None,
    }
}

fn version_is_newer(current: &str, target: &str) -> bool {
    compare_versions(current, target) == Some(Ordering::Less)
}

fn normalized_edition(version: &str, edition: Option<&str>) -> Option<String> {
    edition
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .or_else(|| edition::from_version(version))
}

/// 从版本字符串生成“版本线请求”（例如 `24.21.0` → `24`，`3.9.16` → `3.9`，
/// `temurin-25.0.4+101.0.LTS` → `temurin-25`）。
///
/// 只对规则表里的工具有结果；版本数字段不足以超过该工具的版本线粒度时也返回 `None`
/// （例如 Node 的 `24` 已经是版本线请求，不再有更窄的线）。
///
/// Python 特判（实测 mise 2026.12.4）：`mise latest python@cpython-3.12` 空输出，
/// 正确请求是不带发行版前缀的 `python@3.12`；pypy 的版本线就是 edition 本身
/// （`python@pypy3.12` → `pypy3.12-8.1.1`）。
pub fn line_request(tool: &str, version: &str, edition: Option<&str>) -> Option<String> {
    let depth = line_depth(tool)?;
    let core = version_core(version)?;
    if core.len() <= depth {
        return None;
    }
    let parts: Vec<String> = core.iter().take(depth).map(u64::to_string).collect();
    let joined = parts.join(".");
    let prefix = normalized_edition(version, edition);
    if tool.trim().eq_ignore_ascii_case("python") {
        if let Some(prefix) = prefix {
            if prefix.to_ascii_lowercase().starts_with("pypy") {
                return Some(prefix);
            }
        }
        return Some(joined);
    }
    match prefix {
        Some(prefix) => Some(format!("{prefix}-{joined}")),
        None => Some(joined),
    }
}

/// 从请求本身取“当前版本线”（用于版本线请求的跨版本线候选与校验）。
///
/// 请求的数字段数必须达到该工具的版本线粒度：例如 `pnpm = "12"`（粒度 `major.minor`）
/// 比线更浅，不能凑出 `12` 当作版本线，否则 `12.29.0` 会被误报成「新版本线 12.29」。
fn line_from_request(tool: &str, request: &str) -> Option<String> {
    let depth = line_depth(tool)?;
    let request = request.trim();
    if tool.trim().eq_ignore_ascii_case("python") {
        if let Some(pypy) = python_pypy_line(request) {
            return Some(pypy);
        }
        let core = version_core(request)?;
        if core.len() < depth {
            return None;
        }
        let parts: Vec<String> = core.iter().take(depth).map(u64::to_string).collect();
        return Some(parts.join("."));
    }
    let core = version_core(request)?;
    if core.len() < depth {
        return None;
    }
    let parts: Vec<String> = core.iter().take(depth).map(u64::to_string).collect();
    let joined = parts.join(".");
    match normalized_edition(request, None) {
        Some(prefix) => Some(format!("{prefix}-{joined}")),
        None => Some(joined),
    }
}

/// 从“当前请求”生成版本线时，要求它是精确 pin（至少三段数字且超过该工具的线粒度）。
pub fn is_exact_request(tool: &str, request: &str) -> bool {
    let Some(depth) = line_depth(tool) else {
        return false;
    };
    let Some(core) = version_core(request) else {
        return false;
    };
    core.len() >= 3 && core.len() > depth
}

/// 是否是版本线/范围请求（例如 Node 的 `24`、Maven 的 `3.9`、Python 的 `pypy3.12`）。
pub fn is_line_request(tool: &str, request: &str) -> bool {
    let Some(depth) = line_depth(tool) else {
        return false;
    };
    let Some(core) = version_core(request) else {
        return false;
    };
    !(core.len() >= 3 && core.len() > depth) && core.len() <= depth + 1
}

/// 判断当前请求属于哪种升级策略。
pub fn policy_for_request(tool: &str, request: &str) -> UpdatePolicy {
    let request = request.trim();
    let lower = request.to_ascii_lowercase();
    if lower.is_empty() || lower == "latest" {
        return UpdatePolicy::Latest;
    }
    if is_exact_request(tool, request) {
        return UpdatePolicy::Exact;
    }
    if is_line_request(tool, request)
        || (version_core(request).is_some() && line_depth(tool).is_some())
    {
        return UpdatePolicy::Line;
    }
    if lower == "lts"
        || lower == "stable"
        || lower == "beta"
        || lower == "nightly"
        || lower == "canary"
        || lower == "current"
        || lower.contains("prefix:")
        || lower.contains("ref:")
        || lower.contains("path:")
    {
        return UpdatePolicy::Channel;
    }
    UpdatePolicy::Channel
}

fn line_is_newer(current: &str, target: &str) -> bool {
    version_is_newer(current, target)
}

// ---------------------------------------------------------------------------
// 命令层后端（可注入，用于离线单测）
// ---------------------------------------------------------------------------

pub(crate) trait UpdateBackend {
    fn list_global_tools(&self) -> Result<Vec<ToolInstall>, Error>;
    fn outdated_global(&self, bump: bool) -> Result<Vec<OutdatedTool>, Error>;
    fn latest(&self, tool: &str, request: &str, timeout: Duration) -> Result<String, Error>;
    fn is_cancelled(&self) -> bool {
        false
    }
}

struct ProcessBackend<'a> {
    binary: &'a Path,
    runner: &'a Runner,
}

impl UpdateBackend for ProcessBackend<'_> {
    fn list_global_tools(&self) -> Result<Vec<ToolInstall>, Error> {
        let args = vec![
            "ls".to_string(),
            "--global".to_string(),
            "--json".to_string(),
        ];
        let text = stream::run_collect(self.binary, &args, LS_TIMEOUT, self.runner)?;
        parse::tools(&text)
    }

    fn outdated_global(&self, bump: bool) -> Result<Vec<OutdatedTool>, Error> {
        let mut args = vec![
            "outdated".to_string(),
            "--global".to_string(),
            "--json".to_string(),
        ];
        if bump {
            args.push("--bump".to_string());
        }
        let text = stream::run_collect(self.binary, &args, OUTDATED_TIMEOUT, self.runner)?;
        parse::outdated(&text)
    }

    fn latest(&self, tool: &str, request: &str, timeout: Duration) -> Result<String, Error> {
        let spec = format!("{tool}@{request}");
        let args = vec!["latest".to_string(), spec];
        let text = stream::run_collect(self.binary, &args, timeout, self.runner)?;
        text.lines()
            .rev()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(str::to_string)
            .ok_or(Error::EmptyOutput {
                command: format!("mise latest {tool}@{request}"),
            })
    }

    fn is_cancelled(&self) -> bool {
        self.runner.flag().is_cancelled()
    }
}

fn cancelled_error(context: &str) -> Error {
    Error::Cancelled {
        context: context.to_string(),
    }
}

fn map_backend_error(backend: &dyn UpdateBackend, error: Error) -> Error {
    // 超时不是用户取消：看门狗即使终止了进程，也不能把 Timeout 改写成 Cancelled。
    if matches!(error, Error::Timeout { .. }) {
        return error;
    }
    if backend.is_cancelled() && !matches!(error, Error::Cancelled { .. }) {
        cancelled_error("升级规划")
    } else {
        error
    }
}

// ---------------------------------------------------------------------------
// 检查
// ---------------------------------------------------------------------------

fn has_installed(tools: &[ToolInstall], tool: &str, current: &str) -> bool {
    tools
        .iter()
        .find(|entry| entry.name.eq_ignore_ascii_case(tool))
        .is_some_and(|entry| {
            entry
                .versions
                .iter()
                .any(|version| version.installed && version.version == current)
        })
}

fn request_row<'a>(tools: &'a [ToolInstall], tool: &str) -> Option<&'a ToolVersion> {
    let entry = tools
        .iter()
        .find(|entry| entry.name.eq_ignore_ascii_case(tool))?;
    entry
        .versions
        .iter()
        .find(|version| version.active && version.requested_version.is_some())
        .or_else(|| {
            entry
                .versions
                .iter()
                .find(|version| version.installed && version.requested_version.is_some())
        })
        .or_else(|| {
            entry
                .versions
                .iter()
                .find(|version| version.requested_version.is_some())
        })
}

fn non_empty(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|text| !text.is_empty())
}

fn push_line_candidate(
    candidates: &mut Vec<LineCandidate>,
    tool: &str,
    current: &str,
    requested: &str,
    current_line: &str,
    row: &ToolVersion,
    bump: Option<&OutdatedTool>,
) {
    let Some(entry) = bump else {
        return;
    };
    let Some(latest) = non_empty(entry.latest.as_deref()) else {
        return;
    };
    if latest == current {
        return;
    }
    let Some(target_line) = line_request(tool, latest, edition::from_version(latest).as_deref())
    else {
        return;
    };
    // 防御：目标线的数字段数不能多于当前线（例如当前 `12`、目标 `12.29`），
    // 否则会把浅请求误报成更窄的新版本线。
    if let (Some(current_core), Some(target_core)) =
        (version_core(current_line), version_core(&target_line))
    {
        if current_core.len() < target_core.len() {
            return;
        }
    }
    if target_line.eq_ignore_ascii_case(current_line) || !line_is_newer(current_line, &target_line)
    {
        return;
    }
    candidates.push(LineCandidate {
        tool: tool.to_string(),
        current: current.to_string(),
        target: latest.to_string(),
        requested: requested.to_string(),
        current_line: current_line.to_string(),
        target_line,
        release_url: entry.release_url.clone(),
        source: row.source.clone(),
    });
}

/// 检查全局配置中的工具更新。
///
/// 返回三类结果：
/// - `items`：当前请求范围内可升级，或精确 pin 的同一版本线有更新；
/// - `line_candidates`：更新的版本线可用（例如 Maven 3.9 → 3.10），默认不选中；
/// - `warnings`：某个工具的版本线解析失败等非致命提示。
pub fn check_tool_updates() -> Result<UpdateReport, Error> {
    let binary = binary::resolve_binary()?;
    let runner = Runner::new();
    let backend = ProcessBackend {
        binary: &binary,
        runner: &runner,
    };
    check_tool_updates_with(&backend, LATEST_BUDGET)
}

fn check_tool_updates_with(
    backend: &dyn UpdateBackend,
    latest_budget: Duration,
) -> Result<UpdateReport, Error> {
    let tools = backend.list_global_tools()?;
    let outdated = backend.outdated_global(false)?;

    let mut warnings = Vec::new();
    let mut items: Vec<ToolUpdate> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    // 1) 当前请求范围内可升级项：mise 已经按请求精度解析过目标。
    for entry in &outdated {
        let Some(current) = non_empty(entry.current.as_deref()) else {
            continue;
        };
        let Some(latest) = non_empty(entry.latest.as_deref()) else {
            continue;
        };
        if current == latest || !has_installed(&tools, &entry.name, current) {
            continue;
        }
        let requested = non_empty(entry.requested.as_deref()).unwrap_or(current);
        let policy = policy_for_request(&entry.name, requested);
        if policy == UpdatePolicy::Exact {
            // 精确 pin 由下面的同线解析处理，避免与 --bump 的语义混淆。
            continue;
        }
        let key = entry.name.to_ascii_lowercase();
        if !seen.insert(key) {
            continue;
        }
        items.push(ToolUpdate {
            tool: entry.name.clone(),
            current: current.to_string(),
            target: latest.to_string(),
            requested: requested.to_string(),
            policy,
            line_request: None,
            release_url: entry.release_url.clone(),
            source: entry.source.clone(),
        });
    }

    // 2) 精确 pin 与版本线请求：精确 pin 解析同线目标；两类都检查更新的版本线。
    let mut exact_rows: Vec<(String, String, String, ToolVersion)> = Vec::new();
    let mut line_rows: Vec<(String, String, String, ToolVersion)> = Vec::new();
    for entry in &tools {
        let Some(row) = request_row(&tools, &entry.name) else {
            continue;
        };
        let Some(requested) = non_empty(row.requested_version.as_deref()) else {
            continue;
        };
        if !row.installed {
            continue;
        }
        match policy_for_request(&entry.name, requested) {
            UpdatePolicy::Exact => {
                if let Some(line) = line_request(&entry.name, requested, row.edition.as_deref()) {
                    exact_rows.push((entry.name.clone(), requested.to_string(), line, row.clone()));
                }
            }
            UpdatePolicy::Line => {
                if let Some(line) = line_from_request(&entry.name, requested) {
                    line_rows.push((entry.name.clone(), requested.to_string(), line, row.clone()));
                }
            }
            _ => {}
        }
    }

    let bump_by_tool: BTreeMap<String, OutdatedTool> =
        if exact_rows.is_empty() && line_rows.is_empty() {
            BTreeMap::new()
        } else {
            match backend.outdated_global(true) {
                Ok(entries) => entries
                    .into_iter()
                    .map(|entry| (entry.name.to_ascii_lowercase(), entry))
                    .collect(),
                Err(error) => {
                    warnings.push(format!("无法检查新版本线：{error}"));
                    BTreeMap::new()
                }
            }
        };

    let mut line_candidates: Vec<LineCandidate> = Vec::new();
    let latest_deadline = Instant::now() + latest_budget;

    for (tool, requested, line, row) in exact_rows {
        let current = row.version.clone();
        let key = tool.to_ascii_lowercase();
        let bump = bump_by_tool.get(&key).map(|entry| (key.clone(), entry));
        let bump_entry = bump.as_ref().map(|(_, entry)| *entry);

        // 同线最新：用 mise latest 解析（不依赖 outdated --bump 的粗粒度 bump 请求）。
        let remaining = latest_deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            warnings.push(format!(
                "{tool}: 跳过 {line} 版本线解析（总耗时超出 {}s 预算）",
                latest_budget.as_secs()
            ));
        } else {
            match backend.latest(&tool, &line, UPDATE_TIMEOUT.min(remaining)) {
                Ok(target) => {
                    if version_is_newer(&current, &target) && seen.insert(key.clone()) {
                        let release_url = bump_entry
                            .filter(|entry| entry.latest.as_deref() == Some(target.as_str()))
                            .and_then(|entry| entry.release_url.clone());
                        items.push(ToolUpdate {
                            tool: tool.clone(),
                            current: current.clone(),
                            target,
                            requested: requested.clone(),
                            policy: UpdatePolicy::Exact,
                            line_request: Some(line.clone()),
                            release_url,
                            source: row.source.clone(),
                        });
                    }
                }
                Err(error) => {
                    // 超时只记录 warning；旧版看门狗可能置位共享 flag，不能据此误判取消。
                    if !matches!(error, Error::Timeout { .. }) && backend.is_cancelled() {
                        return Err(cancelled_error("检查更新"));
                    }
                    warnings.push(format!("{tool}: 无法解析 {line} 版本线：{error}"));
                }
            }
        }

        push_line_candidate(
            &mut line_candidates,
            &tool,
            &current,
            &requested,
            &line,
            &row,
            bump_entry,
        );
    }

    for (tool, requested, line, row) in line_rows {
        let current = row.version.clone();
        let key = tool.to_ascii_lowercase();
        let bump_entry = bump_by_tool.get(&key);
        push_line_candidate(
            &mut line_candidates,
            &tool,
            &current,
            &requested,
            &line,
            &row,
            bump_entry,
        );
    }

    items.sort_by(|left, right| left.tool.cmp(&right.tool));
    line_candidates.sort_by(|left, right| left.tool.cmp(&right.tool));
    Ok(UpdateReport {
        items,
        line_candidates,
        warnings,
    })
}

// ---------------------------------------------------------------------------
// 升级计划
// ---------------------------------------------------------------------------

fn stale_error(tool: &str, detail: &str) -> Error {
    Error::InvalidArgument {
        message: format!("{tool} {detail}；请重新检查更新后再确认"),
    }
}

fn not_newer_error(tool: &str, current: &str, target: &str) -> Error {
    let detail = match compare_versions(current, target) {
        Some(Ordering::Equal) => "已是最新版本",
        Some(Ordering::Greater) => "目标版本低于当前版本",
        _ => "无法比较目标版本与当前版本",
    };
    stale_error(tool, detail)
}

fn target_config_for(row: &ToolVersion) -> Option<String> {
    row.source.as_ref().map(|source| source.path.clone())
}

/// 生成升级计划：只读，重新读取本机快照并重新解析目标。
///
/// `selections` 中的 `current` / `expectedTarget` 来自上一次检查；任何一项变化都返回
/// 明确错误而不是按旧计划执行（避免界面显示 A、实际装 B）。
pub fn plan_upgrade(selections: Vec<UpgradeSelection>) -> Result<UpgradePlan, Error> {
    let runner = Runner::new();
    plan_upgrade_with_runner(selections, &runner)
}

/// 带可取消执行器的升级计划。取消检查点覆盖每一步远端调用前后与选择循环，
/// 也透传给 `run_collect` 终止正在运行的子进程树。
pub fn plan_upgrade_with_runner(
    selections: Vec<UpgradeSelection>,
    runner: &Runner,
) -> Result<UpgradePlan, Error> {
    let binary = binary::resolve_binary()?;
    let backend = ProcessBackend {
        binary: &binary,
        runner,
    };
    plan_upgrade_with(&backend, selections)
}

fn plan_upgrade_with(
    backend: &dyn UpdateBackend,
    selections: Vec<UpgradeSelection>,
) -> Result<UpgradePlan, Error> {
    if selections.is_empty() {
        return Err(Error::InvalidArgument {
            message: "没有选择要升级的工具".to_string(),
        });
    }
    if backend.is_cancelled() {
        return Err(cancelled_error("升级规划"));
    }

    let tools = backend
        .list_global_tools()
        .map_err(|error| map_backend_error(backend, error))?;
    let needs_outdated = selections
        .iter()
        .any(|selection| selection.mode == UpgradeMode::Request);
    let outdated_by_tool: BTreeMap<String, OutdatedTool> = if needs_outdated {
        backend
            .outdated_global(false)
            .map_err(|error| map_backend_error(backend, error))?
            .into_iter()
            .map(|entry| (entry.name.to_ascii_lowercase(), entry))
            .collect()
    } else {
        BTreeMap::new()
    };

    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for selection in selections {
        if backend.is_cancelled() {
            return Err(cancelled_error("升级规划"));
        }
        let tool = selection.tool.trim().to_string();
        if tool.is_empty() {
            return Err(Error::InvalidArgument {
                message: "工具名不能为空".to_string(),
            });
        }
        if !seen.insert(tool.to_ascii_lowercase()) {
            return Err(Error::InvalidArgument {
                message: format!("重复选择了 {tool}"),
            });
        }
        let row = request_row(&tools, &tool).ok_or_else(|| stale_error(&tool, "不在全局配置中"))?;
        let current = row.version.clone();
        let requested = non_empty(row.requested_version.as_deref())
            .unwrap_or(current.as_str())
            .to_string();
        if let Some(expected_current) = non_empty(selection.current.as_deref()) {
            if expected_current != current {
                return Err(stale_error(&tool, "当前版本已变化"));
            }
        }
        let expected_target = non_empty(selection.expected_target.as_deref());
        if !row.installed && selection.mode == UpgradeMode::Request {
            return Err(stale_error(&tool, "当前版本未安装"));
        }

        let (target, args, next_request, writes_config, line_request) = match selection.mode {
            UpgradeMode::Request => {
                let entry = outdated_by_tool
                    .get(&tool.to_ascii_lowercase())
                    .ok_or_else(|| stale_error(&tool, "没有可用的范围内更新"))?;
                let target = non_empty(entry.latest.as_deref())
                    .ok_or_else(|| stale_error(&tool, "没有可用的范围内更新"))?
                    .to_string();
                if target == current {
                    return Err(stale_error(&tool, "已是最新版本"));
                }
                (
                    target,
                    vec!["upgrade".to_string(), "--global".to_string(), tool.clone()],
                    None,
                    false,
                    None,
                )
            }
            UpgradeMode::Line => {
                let line = non_empty(selection.line_request.as_deref())
                    .ok_or_else(|| Error::InvalidArgument {
                        message: format!("{tool} 缺少版本线请求"),
                    })?
                    .to_string();
                if line.chars().any(char::is_whitespace) {
                    return Err(Error::InvalidArgument {
                        message: format!("{tool} 的版本线请求不能包含空白字符"),
                    });
                }
                if line_from_request(&tool, &line).as_deref() != Some(line.as_str()) {
                    return Err(Error::InvalidArgument {
                        message: format!("{tool} 的版本线请求无效：{line}"),
                    });
                }
                let target = backend
                    .latest(&tool, &line, UPDATE_TIMEOUT)
                    .map_err(|error| map_backend_error(backend, error))?;
                if backend.is_cancelled() {
                    return Err(cancelled_error("升级规划"));
                }
                let current_line = match policy_for_request(&tool, &requested) {
                    UpdatePolicy::Exact => line_request(&tool, &requested, row.edition.as_deref()),
                    UpdatePolicy::Line => line_from_request(&tool, &requested),
                    _ => None,
                };
                let line_changes = current_line
                    .as_deref()
                    .is_some_and(|current_line| !current_line.eq_ignore_ascii_case(&line));
                if line_changes {
                    if !line_is_newer(current_line.as_deref().unwrap_or_default(), &line) {
                        return Err(stale_error(&tool, "目标版本线不高于当前版本线"));
                    }
                } else if !version_is_newer(&current, &target) {
                    return Err(not_newer_error(&tool, &current, &target));
                }
                let config_changes = requested != line;
                let (args, next_request, writes_config) = if config_changes {
                    let spec = format!("{tool}@{line}");
                    (
                        vec!["upgrade".to_string(), "--global".to_string(), spec],
                        Some(line.clone()),
                        true,
                    )
                } else {
                    (
                        vec!["upgrade".to_string(), "--global".to_string(), tool.clone()],
                        None,
                        false,
                    )
                };
                (target, args, next_request, writes_config, Some(line))
            }
            UpgradeMode::Exact => {
                let line = non_empty(selection.line_request.as_deref())
                    .ok_or_else(|| Error::InvalidArgument {
                        message: format!("{tool} 缺少用于解析的版本线请求"),
                    })?
                    .to_string();
                if line.chars().any(char::is_whitespace) {
                    return Err(Error::InvalidArgument {
                        message: format!("{tool} 的版本线请求不能包含空白字符"),
                    });
                }
                let expected_line = line_request(&tool, &requested, row.edition.as_deref())
                    .ok_or_else(|| Error::InvalidArgument {
                        message: format!("{tool} 的当前请求 {requested} 不是精确锁定版本"),
                    })?;
                if line != expected_line {
                    return Err(Error::InvalidArgument {
                        message: format!(
                            "{tool} 的精确锁定只能沿当前版本线 {expected_line} 升级，不能改为 {line}"
                        ),
                    });
                }
                let target = backend
                    .latest(&tool, &line, UPDATE_TIMEOUT)
                    .map_err(|error| map_backend_error(backend, error))?;
                if backend.is_cancelled() {
                    return Err(cancelled_error("升级规划"));
                }
                if !version_is_newer(&current, &target) {
                    return Err(not_newer_error(&tool, &current, &target));
                }
                let spec = format!("{tool}@{target}");
                (
                    target.clone(),
                    vec![
                        "use".to_string(),
                        "--global".to_string(),
                        "--pin".to_string(),
                        spec,
                    ],
                    Some(target),
                    true,
                    Some(line),
                )
            }
        };

        if let Some(expected) = expected_target {
            if expected != target {
                return Err(stale_error(&tool, "目标版本已变化"));
            }
        }
        if backend.is_cancelled() {
            return Err(cancelled_error("升级规划"));
        }

        let display = format!("mise {}", args.join(" "));
        let policy = policy_for_request(&tool, &requested);
        items.push(UpgradePlanItem {
            tool,
            current,
            target,
            requested,
            next_request,
            policy,
            mode: selection.mode,
            line_request,
            args,
            display,
            writes_config,
            target_config: if writes_config {
                target_config_for(row)
            } else {
                None
            },
        });
    }

    let writes_config = items.iter().filter(|item| item.writes_config).count();
    Ok(UpgradePlan {
        items,
        writes_config,
    })
}

// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------

/// 升级执行出口：事件与单项执行分开，便于离线单测编排、备份恢复与取消语义。
pub(crate) trait UpgradeSink {
    fn event(&mut self, event: UpgradeEvent);
    fn execute(&mut self, index: usize, item: &UpgradePlanItem) -> InstallOutcome;
}

struct UpgradeStreamSink<'a> {
    binary: &'a Path,
    runner: &'a Runner,
    emit: &'a mut dyn FnMut(UpgradeEvent),
}

impl UpgradeSink for UpgradeStreamSink<'_> {
    fn event(&mut self, event: UpgradeEvent) {
        (self.emit)(event);
    }

    fn execute(&mut self, index: usize, item: &UpgradePlanItem) -> InstallOutcome {
        let emit = &mut *self.emit;
        match stream::run_streaming(
            self.runner,
            self.binary,
            &item.args,
            &mut |kind, line, transient| {
                emit(UpgradeEvent::Line {
                    index,
                    stream: kind.as_str().to_string(),
                    line,
                    transient,
                })
            },
        ) {
            Ok(outcome) => install::outcome_from_stream(outcome),
            Err(Error::Cancelled { .. }) => InstallOutcome {
                status: InstallStatus::Cancelled,
                exit_code: None,
                stdout: String::new(),
                stderr: String::new(),
                duration_ms: 0,
            },
            Err(error) => InstallOutcome {
                status: InstallStatus::Failed,
                exit_code: None,
                stdout: String::new(),
                stderr: error.to_string(),
                duration_ms: 0,
            },
        }
    }
}

enum ConfigSnapshot {
    Existing(Vec<u8>),
    Missing,
    Unavailable(String),
}

struct ConfigBackup {
    path: Option<PathBuf>,
    snapshot: ConfigSnapshot,
    backup_path: Option<PathBuf>,
    note: Option<String>,
}

impl ConfigBackup {
    fn prepare(index: usize, item: &UpgradePlanItem, backup_dir: Option<&Path>) -> Self {
        let raw = item
            .target_config
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty());
        let Some(raw) = raw else {
            return Self {
                path: None,
                snapshot: ConfigSnapshot::Unavailable("未报告目标配置文件路径".to_string()),
                backup_path: None,
                note: None,
            };
        };
        let path = PathBuf::from(raw);
        let snapshot = match fs::read(&path) {
            Ok(bytes) => ConfigSnapshot::Existing(bytes),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => ConfigSnapshot::Missing,
            Err(error) => ConfigSnapshot::Unavailable(format!("执行前无法读取原配置：{error}")),
        };
        let mut backup_path = None;
        let mut note = None;
        if let (ConfigSnapshot::Existing(bytes), Some(dir)) = (&snapshot, backup_dir) {
            match persist_backup(dir, index, &item.tool, &path, bytes) {
                Ok(saved) => backup_path = Some(saved),
                Err(error) => note = Some(format!("原配置备份文件写入失败：{error}")),
            }
        }
        Self {
            path: Some(path),
            snapshot,
            backup_path,
            note,
        }
    }

    fn settle(
        mut self,
        index: usize,
        item: &UpgradePlanItem,
        status: InstallStatus,
        backup_dir: Option<&Path>,
    ) -> ConfigChangeReport {
        let target_config = item.target_config.clone();
        if status == InstallStatus::Succeeded {
            return ConfigChangeReport {
                tool: item.tool.clone(),
                target_config,
                backup_path: self.backup_path.map(|path| path.display().to_string()),
                state: ConfigChangeState::Written,
                message: self.note,
            };
        }

        let Some(path) = self.path.as_deref() else {
            let reason = match &self.snapshot {
                ConfigSnapshot::Unavailable(reason) => reason.clone(),
                _ => "未报告目标配置文件路径".to_string(),
            };
            return ConfigChangeReport {
                tool: item.tool.clone(),
                target_config,
                backup_path: None,
                state: ConfigChangeState::NotBackedUp,
                message: Some(format!(
                    "{reason}；涉及配置的项可能已写入，请检查目标配置文件"
                )),
            };
        };

        let restore_result = restore_config(path, &self.snapshot);
        match restore_result {
            Ok(()) => {
                let message = match &self.snapshot {
                    ConfigSnapshot::Missing => {
                        Some("原配置在执行前不存在，已清理本次失败执行创建的文件".to_string())
                    }
                    _ => self.note.take(),
                };
                ConfigChangeReport {
                    tool: item.tool.clone(),
                    target_config,
                    backup_path: self.backup_path.map(|path| path.display().to_string()),
                    state: ConfigChangeState::Restored,
                    message,
                }
            }
            Err(error) => {
                // 恢复失败时尽量落盘一份原文件，界面把路径交给用户手工恢复。
                if self.backup_path.is_none() {
                    if let ConfigSnapshot::Existing(bytes) = &self.snapshot {
                        let dir = backup_dir
                            .map(Path::to_path_buf)
                            .unwrap_or_else(std::env::temp_dir);
                        if let Ok(saved) = persist_backup(&dir, index, &item.tool, path, bytes) {
                            self.backup_path = Some(saved);
                        }
                    }
                }
                let mut message = format!("恢复原配置失败：{error}");
                if let Some(note) = self.note.take() {
                    message.push_str(&format!("（{note}）"));
                }
                ConfigChangeReport {
                    tool: item.tool.clone(),
                    target_config,
                    backup_path: self.backup_path.map(|path| path.display().to_string()),
                    state: ConfigChangeState::RestoreFailed,
                    message: Some(message),
                }
            }
        }
    }
}

fn persist_backup(
    dir: &Path,
    index: usize,
    tool: &str,
    config_path: &Path,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let safe_tool: String = tool
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_') {
                character
            } else {
                '_'
            }
        })
        .collect();
    let file_name = config_path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "config".to_string());
    let safe_file: String = file_name
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | '_') {
                character
            } else {
                '_'
            }
        })
        .collect();
    let target = dir.join(format!("{stamp}-{index}-{safe_tool}-{safe_file}.bak"));
    fs::write(&target, bytes).map_err(|error| error.to_string())?;
    Ok(target)
}

fn restore_config(path: &Path, snapshot: &ConfigSnapshot) -> Result<(), String> {
    match snapshot {
        ConfigSnapshot::Existing(bytes) => {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            fs::write(path, bytes).map_err(|error| error.to_string())
        }
        ConfigSnapshot::Missing => {
            if path.exists() {
                fs::remove_file(path).map_err(|error| error.to_string())?;
            }
            Ok(())
        }
        ConfigSnapshot::Unavailable(reason) => Err(reason.clone()),
    }
}

/// 串行执行一份计划。写配置项执行前备份目标文件；失败/取消时恢复并记录报告。
pub(crate) fn run_plan_with<S: UpgradeSink>(
    plan: &UpgradePlan,
    cancel: &CancelFlag,
    backup_dir: Option<&Path>,
    sink: &mut S,
) -> UpgradeResult {
    let total = plan.items.len();
    let mut results = Vec::new();
    let mut config_reports = Vec::new();
    let mut succeeded = 0;
    let mut failed = 0;
    let mut cancelled_items = 0;
    let mut cancelled = false;

    for (index, item) in plan.items.iter().enumerate() {
        if cancel.is_cancelled() {
            cancelled = true;
            break;
        }
        let backup = item
            .writes_config
            .then(|| ConfigBackup::prepare(index, item, backup_dir));
        sink.event(UpgradeEvent::Started {
            index,
            total,
            tool: item.tool.clone(),
            current: item.current.clone(),
            target: item.target.clone(),
            command: item.display.clone(),
        });
        let outcome = sink.execute(index, item);
        let status = outcome.status;
        if let Some(backup) = backup {
            config_reports.push(backup.settle(index, item, status, backup_dir));
        }
        match status {
            InstallStatus::Succeeded => succeeded += 1,
            InstallStatus::Failed => failed += 1,
            InstallStatus::Cancelled => cancelled_items += 1,
        }
        sink.event(UpgradeEvent::Finished {
            index,
            tool: item.tool.clone(),
            current: item.current.clone(),
            target: item.target.clone(),
            status,
            exit_code: outcome.exit_code,
            duration_ms: outcome.duration_ms,
        });
        results.push(UpgradeItemResult {
            index,
            tool: item.tool.clone(),
            target: item.target.clone(),
            status,
            exit_code: outcome.exit_code,
            duration_ms: outcome.duration_ms,
            stderr_tail: outcome.stderr,
        });
        if status == InstallStatus::Cancelled {
            cancelled = true;
            break;
        }
    }

    let skipped = total - results.len();
    sink.event(UpgradeEvent::Done {
        cancelled,
        succeeded,
        failed,
        cancelled_items,
        skipped,
        config_reports: config_reports.clone(),
    });
    UpgradeResult {
        items: results,
        total,
        cancelled,
        succeeded,
        failed,
        cancelled_items,
        skipped,
        config_reports,
    }
}

/// 串行执行一份已生成的升级计划。取消语义与批量安装一致：当前项取消，剩余项跳过。
pub fn run_plan(
    plan: &UpgradePlan,
    binary: &Path,
    cancel: &CancelFlag,
    runner: &Runner,
    emit: &mut dyn FnMut(UpgradeEvent),
) -> UpgradeResult {
    let mut sink = UpgradeStreamSink {
        binary,
        runner,
        emit,
    };
    run_plan_with(plan, cancel, None, &mut sink)
}

/// 执行升级：先重新生成计划（校验前端传来的选择未过期），再串行执行。
///
/// 必须 `confirmed = true`；调用方是界面上的明确确认按钮。
/// `backup_dir` 是原配置备份落盘目录（应用数据 `state/upgrade-backups/`）；缺省则只在内存备份。
pub fn run_upgrade(
    selections: Vec<UpgradeSelection>,
    confirmed: bool,
    runner: &Runner,
    backup_dir: Option<&Path>,
    emit: &mut dyn FnMut(UpgradeEvent),
) -> Result<UpgradeResult, Error> {
    if !confirmed {
        return Err(Error::InvalidArgument {
            message: "升级需要显式确认".to_string(),
        });
    }
    let plan = plan_upgrade_with_runner(selections, runner)?;
    let binary = binary::resolve_binary()?;
    let cancel = runner.flag();
    let mut sink = UpgradeStreamSink {
        binary: &binary,
        runner,
        emit,
    };
    Ok(run_plan_with(&plan, &cancel, backup_dir, &mut sink))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ToolVersion;
    use std::sync::Mutex;

    fn tool_row(tool: &str, version: &str, requested: Option<&str>, active: bool) -> ToolInstall {
        ToolInstall {
            name: tool.to_string(),
            versions: vec![ToolVersion {
                version: version.to_string(),
                edition: edition::from_version(version),
                requested_version: requested.map(str::to_string),
                install_path: Some(format!(r"C:\mise\installs\{tool}\{version}")),
                source: Some(ToolSource {
                    source_type: "mise.toml".to_string(),
                    path: r"C:\Users\dev\AppData\Local\mise\config\config.toml".to_string(),
                }),
                installed: true,
                active,
            }],
        }
    }

    #[derive(Default)]
    struct FakeCalls {
        bumps: usize,
        latest: Vec<(String, String, Duration)>,
    }

    struct FakeBackend {
        tools: Vec<ToolInstall>,
        outdated: Vec<OutdatedTool>,
        bump: Result<Vec<OutdatedTool>, String>,
        latest_map: BTreeMap<String, String>,
        latest_timeout: BTreeMap<String, bool>,
        calls: Mutex<FakeCalls>,
        cancel: Option<CancelFlag>,
        cancel_after_latest: Option<usize>,
    }

    impl FakeBackend {
        fn from_fixtures() -> Self {
            let tools = parse::tools(include_str!("../tests/fixtures/updates-ls.json"))
                .expect("updates-ls fixture");
            let outdated = parse::outdated(include_str!("../tests/fixtures/updates-outdated.json"))
                .expect("updates-outdated fixture");
            let bump =
                parse::outdated(include_str!("../tests/fixtures/updates-outdated-bump.json"))
                    .expect("updates-outdated-bump fixture");
            let latest_map: BTreeMap<String, String> =
                serde_json::from_str(include_str!("../tests/fixtures/updates-latest.json"))
                    .expect("updates-latest fixture");
            Self {
                tools,
                outdated,
                bump: Ok(bump),
                latest_map,
                latest_timeout: BTreeMap::new(),
                calls: Mutex::new(FakeCalls::default()),
                cancel: None,
                cancel_after_latest: None,
            }
        }

        fn with_tools(mut self, tools: Vec<ToolInstall>) -> Self {
            self.tools = tools;
            self
        }

        fn with_latest(mut self, key: &str, value: &str) -> Self {
            self.latest_map.insert(key.to_string(), value.to_string());
            self
        }

        /// 让指定 `tool@request` 的 latest 返回 Timeout；`cancel_flag` 为真时先置位共享
        /// 取消 flag，模拟旧版看门狗把超时写成取消的链路。
        fn with_latest_timeout(mut self, key: &str, cancel_flag: bool) -> Self {
            self.latest_timeout.insert(key.to_string(), cancel_flag);
            self
        }

        fn with_cancel(mut self, flag: CancelFlag) -> Self {
            self.cancel = Some(flag);
            self
        }

        fn with_cancel_after_latest(mut self, count: usize) -> Self {
            self.cancel_after_latest = Some(count);
            self
        }
    }

    impl UpdateBackend for FakeBackend {
        fn list_global_tools(&self) -> Result<Vec<ToolInstall>, Error> {
            Ok(self.tools.clone())
        }

        fn outdated_global(&self, bump: bool) -> Result<Vec<OutdatedTool>, Error> {
            if bump {
                self.calls.lock().unwrap().bumps += 1;
                return self
                    .bump
                    .clone()
                    .map_err(|message| Error::InvalidArgument { message });
            }
            Ok(self.outdated.clone())
        }

        fn latest(&self, tool: &str, request: &str, timeout: Duration) -> Result<String, Error> {
            let mut calls = self.calls.lock().unwrap();
            calls
                .latest
                .push((tool.to_string(), request.to_string(), timeout));
            let count = calls.latest.len();
            drop(calls);
            if let Some(flag) = &self.cancel {
                if self.cancel_after_latest == Some(count) {
                    flag.cancel();
                }
            }
            let key = format!("{tool}@{request}");
            if let Some(cancel_flag) = self.latest_timeout.get(&key).copied() {
                if cancel_flag {
                    if let Some(flag) = &self.cancel {
                        flag.cancel();
                    }
                }
                return Err(Error::Timeout {
                    command: format!("mise latest {key}"),
                    timeout_ms: 30_000,
                });
            }
            self.latest_map
                .get(&key)
                .cloned()
                .ok_or_else(|| Error::Command {
                    command: format!("mise latest {key}"),
                    code: Some(1),
                    stderr: "not configured in fixture".to_string(),
                })
        }

        fn is_cancelled(&self) -> bool {
            self.cancel.as_ref().is_some_and(CancelFlag::is_cancelled)
        }
    }

    fn selection(
        tool: &str,
        mode: UpgradeMode,
        line_request: Option<&str>,
        current: Option<&str>,
        expected_target: Option<&str>,
    ) -> UpgradeSelection {
        UpgradeSelection {
            tool: tool.to_string(),
            mode,
            line_request: line_request.map(str::to_string),
            current: current.map(str::to_string),
            expected_target: expected_target.map(str::to_string),
        }
    }

    #[test]
    fn maven_uses_major_minor_lines() {
        assert_eq!(
            line_request("maven", "3.9.16", None).as_deref(),
            Some("3.9")
        );
        assert_eq!(
            line_request("maven", "3.10.3", None).as_deref(),
            Some("3.10")
        );
        assert_eq!(line_from_request("maven", "3.9").as_deref(), Some("3.9"));
        assert!(is_exact_request("maven", "3.9.16"));
        assert!(!is_exact_request("maven", "3.9"));
        assert!(is_line_request("maven", "3.9"));
        assert_eq!(policy_for_request("maven", "3.9.16"), UpdatePolicy::Exact);
        assert_eq!(policy_for_request("maven", "3.9"), UpdatePolicy::Line);
    }

    #[test]
    fn lts_tools_use_major_lines_and_keep_edition() {
        assert_eq!(line_request("node", "24.21.0", None).as_deref(), Some("24"));
        assert_eq!(
            line_request("java", "temurin-25.0.4+101.0.LTS", Some("temurin")).as_deref(),
            Some("temurin-25")
        );
        assert_eq!(
            line_request("java", "temurin-25.0.5.1+2.0.LTS", None).as_deref(),
            Some("temurin-25")
        );
        assert_eq!(
            line_request("dotnet", "8.0.428", None).as_deref(),
            Some("8")
        );
        assert_eq!(
            line_from_request("java", "temurin-25").as_deref(),
            Some("temurin-25")
        );
        assert!(is_exact_request("java", "temurin-25.0.4+101.0.LTS"));
        assert!(is_line_request("java", "temurin-25"));
    }

    #[test]
    fn non_lts_tools_use_major_minor_and_unknown_tools_lock() {
        assert_eq!(
            line_request("python", "cpython-3.12.16", Some("cpython")).as_deref(),
            Some("3.12")
        );
        assert_eq!(
            line_request("rust", "1.85.1", None).as_deref(),
            Some("1.85")
        );
        assert_eq!(
            line_request("github:can1357/oh-my-pi", "19.7.0", None),
            None
        );
        assert!(!is_exact_request("github:can1357/oh-my-pi", "19.7.0"));
        assert!(!is_line_request("github:can1357/oh-my-pi", "19"));
        for (tool, request) in [
            ("pnpm", "12"),
            ("rust", "1"),
            ("bun", "1"),
            ("ruby", "3"),
            ("php", "8"),
            ("python", "3"),
        ] {
            assert_eq!(
                line_from_request(tool, request),
                None,
                "{tool}@{request} is shallower than its line depth"
            );
        }
    }

    #[test]
    fn python_lines_drop_cpython_prefix_and_use_pypy_edition() {
        assert_eq!(
            line_request("python", "cpython-3.12.16", Some("cpython")).as_deref(),
            Some("3.12")
        );
        assert_eq!(
            line_from_request("python", "cpython-3.12").as_deref(),
            Some("3.12")
        );
        assert_eq!(line_from_request("python", "3.12").as_deref(), Some("3.12"));
        assert_eq!(
            line_request("python", "pypy3.12-8.1.1", None).as_deref(),
            Some("pypy3.12")
        );
        assert_eq!(
            line_request("python", "pypy3.12-8.1.1", Some("pypy3.12")).as_deref(),
            Some("pypy3.12")
        );
        assert_eq!(
            line_from_request("python", "pypy3.12").as_deref(),
            Some("pypy3.12")
        );
        assert!(is_exact_request("python", "pypy3.12-8.1.1"));
        assert!(!is_exact_request("python", "pypy3.12"));
        assert!(is_line_request("python", "pypy3.12"));
        assert_eq!(policy_for_request("python", "pypy3.12"), UpdatePolicy::Line);
        assert_eq!(
            policy_for_request("python", "pypy3.12-8.1.1"),
            UpdatePolicy::Exact
        );
    }

    #[test]
    fn latest_and_channels_are_not_exact() {
        assert_eq!(policy_for_request("node", "latest"), UpdatePolicy::Latest);
        assert_eq!(policy_for_request("rust", "stable"), UpdatePolicy::Channel);
        assert_eq!(policy_for_request("node", "lts"), UpdatePolicy::Channel);
        assert!(!is_exact_request("node", "latest"));
    }

    #[test]
    fn line_comparison_handles_multi_digit_components_numerically() {
        assert!(line_is_newer("3.9", "3.10"));
        assert!(line_is_newer("24", "26"));
        assert!(!line_is_newer("3.10", "3.9"));
        assert!(!line_is_newer("24", "24"));
        assert!(line_is_newer("pypy3.12", "pypy3.13"));
        assert!(!line_is_newer("pypy3.13", "pypy3.12"));
        assert!(version_is_newer("24.21.0", "24.24.0"));
        assert!(!version_is_newer("24.24.0", "24.21.0"));
        assert!(!version_is_newer("24.21.0", "24.21.0"));
        assert!(!version_is_newer("24.22.0-beta.1", "24.22.0"));
    }

    #[test]
    fn check_tool_updates_uses_fixtures_for_all_modes() {
        let backend = FakeBackend::from_fixtures();
        let report = check_tool_updates_with(&backend, LATEST_BUDGET).expect("check");

        let tool_of = |name: &str| {
            report
                .items
                .iter()
                .find(|item| item.tool == name)
                .unwrap_or_else(|| panic!("missing item {name}: {:?}", report.items))
        };
        assert_eq!(
            tool_of("github:can1357/oh-my-pi").policy,
            UpdatePolicy::Latest
        );
        assert_eq!(tool_of("github:can1357/oh-my-pi").target, "19.4.7");
        assert_eq!(tool_of("pnpm").policy, UpdatePolicy::Line);
        assert_eq!(tool_of("pnpm").target, "12.29.0");
        let node = tool_of("node");
        assert_eq!(node.policy, UpdatePolicy::Exact);
        assert_eq!(node.line_request.as_deref(), Some("24"));
        assert_eq!(node.target, "24.24.0");
        let python = tool_of("python");
        assert_eq!(python.policy, UpdatePolicy::Exact);
        assert_eq!(python.line_request.as_deref(), Some("3.12"));
        assert_eq!(python.target, "3.12.17");

        let candidate_of = |name: &str| {
            report
                .line_candidates
                .iter()
                .find(|candidate| candidate.tool == name)
                .unwrap_or_else(|| {
                    panic!(
                        "missing line candidate {name}: {:?}",
                        report.line_candidates
                    )
                })
        };
        let maven = candidate_of("maven");
        assert_eq!(maven.current_line, "3.9");
        assert_eq!(maven.target_line, "3.10");
        assert_eq!(maven.target, "3.10.3");
        assert_eq!(maven.requested, "3.9");
        let node_line = candidate_of("node");
        assert_eq!(node_line.current_line, "24");
        assert_eq!(node_line.target_line, "26");
        let python_line = candidate_of("python");
        assert_eq!(python_line.current_line, "3.12");
        assert_eq!(python_line.target_line, "3.13");
        assert!(report.warnings.is_empty(), "{:?}", report.warnings);

        let calls = backend.calls.lock().unwrap();
        assert_eq!(calls.bumps, 1);
        let latest_specs: Vec<(&str, &str)> = calls
            .latest
            .iter()
            .map(|(tool, request, _)| (tool.as_str(), request.as_str()))
            .collect();
        assert!(
            latest_specs.contains(&("python", "3.12")),
            "{latest_specs:?}"
        );
        assert!(
            !latest_specs
                .iter()
                .any(|(tool, request)| *tool == "python" && request.starts_with("cpython-")),
            "python latest must not use cpython- prefix: {latest_specs:?}"
        );
        assert!(calls
            .latest
            .iter()
            .all(|(_, _, timeout)| *timeout <= UPDATE_TIMEOUT));
    }

    #[test]
    fn line_request_rows_also_get_cross_line_candidates() {
        let mut backend = FakeBackend::from_fixtures();
        backend.tools = parse::tools(include_str!("../tests/fixtures/updates-ls.json"))
            .expect("ls")
            .into_iter()
            .filter(|tool| tool.name == "maven")
            .collect();
        backend.outdated = Vec::new();
        let report = check_tool_updates_with(&backend, LATEST_BUDGET).expect("check");
        assert!(report.items.is_empty());
        assert_eq!(report.line_candidates.len(), 1);
        assert_eq!(report.line_candidates[0].tool, "maven");
        assert_eq!(report.line_candidates[0].target_line, "3.10");
        assert_eq!(backend.calls.lock().unwrap().bumps, 1);
    }

    #[test]
    fn shallow_line_request_does_not_produce_false_line_candidate() {
        let mut backend = FakeBackend::from_fixtures();
        backend.tools = parse::tools(include_str!("../tests/fixtures/updates-ls.json"))
            .expect("ls")
            .into_iter()
            .filter(|tool| tool.name == "pnpm")
            .collect();
        backend.outdated = Vec::new();
        // bump 仍是 updates-outdated-bump.json：pnpm latest = 12.29.0。
        let report = check_tool_updates_with(&backend, LATEST_BUDGET).expect("check");
        assert!(report.items.is_empty(), "{:?}", report.items);
        assert!(
            report.line_candidates.is_empty(),
            "pnpm requested \"12\" must not report a false line candidate: {:?}",
            report.line_candidates
        );
    }

    #[test]
    fn push_line_candidate_rejects_shallower_current_line() {
        let row = tool_row("pnpm", "12.7.0", Some("12"), true);
        let bump = OutdatedTool {
            name: "pnpm".to_string(),
            requested: Some("12".to_string()),
            current: Some("12.7.0".to_string()),
            latest: Some("12.29.0".to_string()),
            bump: Some("12.29.0".to_string()),
            release_url: None,
            source: None,
        };
        let mut candidates = Vec::new();
        push_line_candidate(
            &mut candidates,
            "pnpm",
            "12.7.0",
            "12",
            "12",
            &row.versions[0],
            Some(&bump),
        );
        assert!(candidates.is_empty(), "{candidates:?}");
    }

    #[test]
    fn pypy_exact_pin_uses_pypy_line_and_edition_for_latest() {
        let tools =
            parse::tools(include_str!("../tests/fixtures/updates-ls-pypy.json")).expect("pypy ls");
        let bump = parse::outdated(include_str!(
            "../tests/fixtures/updates-outdated-bump-pypy.json"
        ))
        .expect("pypy bump");
        let mut backend = FakeBackend::from_fixtures()
            .with_tools(tools)
            .with_latest("python@pypy3.12", "pypy3.12-8.1.2");
        backend.outdated = Vec::new();
        backend.bump = Ok(bump);
        let report = check_tool_updates_with(&backend, LATEST_BUDGET).expect("check");
        let item = report
            .items
            .iter()
            .find(|item| item.tool == "python")
            .expect("pypy item");
        assert_eq!(item.line_request.as_deref(), Some("pypy3.12"));
        assert_eq!(item.target, "pypy3.12-8.1.2");
        let candidate = report
            .line_candidates
            .iter()
            .find(|candidate| candidate.tool == "python")
            .expect("pypy cross-line candidate");
        assert_eq!(candidate.current_line, "pypy3.12");
        assert_eq!(candidate.target_line, "pypy3.13");
        let calls = backend.calls.lock().unwrap();
        assert_eq!(calls.latest[0].0, "python",);
        assert_eq!(calls.latest[0].1, "pypy3.12");
    }

    #[test]
    fn latest_budget_skips_remaining_exact_pins_with_warning() {
        let backend = FakeBackend::from_fixtures();
        let report = check_tool_updates_with(&backend, Duration::ZERO).expect("check");
        assert!(!report
            .items
            .iter()
            .any(|item| item.policy == UpdatePolicy::Exact));
        assert!(
            report
                .warnings
                .iter()
                .any(|warning| warning.contains("预算")),
            "{:?}",
            report.warnings
        );
        assert!(backend.calls.lock().unwrap().latest.is_empty());
        // 范围请求项不依赖 latest，仍然返回。
        assert!(report.items.iter().any(|item| item.tool == "pnpm"));
    }

    #[test]
    fn exact_and_line_plans_use_expected_commands() {
        let backend = FakeBackend::from_fixtures();
        let plan = plan_upgrade_with(
            &backend,
            vec![
                selection(
                    "github:can1357/oh-my-pi",
                    UpgradeMode::Request,
                    None,
                    Some("19.4.5"),
                    Some("19.4.7"),
                ),
                selection(
                    "maven",
                    UpgradeMode::Line,
                    Some("3.10"),
                    Some("3.9.16"),
                    Some("3.10.3"),
                ),
                selection(
                    "node",
                    UpgradeMode::Exact,
                    Some("24"),
                    Some("24.21.0"),
                    Some("24.24.0"),
                ),
            ],
        )
        .expect("plan");

        let item = |tool: &str| {
            plan.items
                .iter()
                .find(|item| item.tool == tool)
                .unwrap_or_else(|| panic!("missing {tool}"))
        };
        let request = item("github:can1357/oh-my-pi");
        assert_eq!(
            request.args,
            vec!["upgrade", "--global", "github:can1357/oh-my-pi"]
        );
        assert!(!request.writes_config);
        assert_eq!(request.next_request, None);

        let line = item("maven");
        assert_eq!(line.args, vec!["upgrade", "--global", "maven@3.10"]);
        assert_eq!(line.next_request.as_deref(), Some("3.10"));
        assert!(line.writes_config);
        assert_eq!(
            line.target_config.as_deref(),
            Some(r"C:\Users\dev\AppData\Local\mise\config\config.toml")
        );

        let exact = item("node");
        assert_eq!(exact.args, vec!["use", "--global", "--pin", "node@24.24.0"]);
        assert_eq!(exact.next_request.as_deref(), Some("24.24.0"));
        assert!(exact.writes_config);
        assert_eq!(plan.writes_config, 2);
        assert!(plan
            .items
            .iter()
            .all(|item| !item.args.iter().any(|arg| arg == "--bump")));
    }

    #[test]
    fn line_plan_for_same_line_does_not_write_config() {
        let backend = FakeBackend::from_fixtures().with_latest("maven@3.9", "3.9.17");
        let plan = plan_upgrade_with(
            &backend,
            vec![selection(
                "maven",
                UpgradeMode::Line,
                Some("3.9"),
                Some("3.9.16"),
                Some("3.9.17"),
            )],
        )
        .expect("plan");
        assert_eq!(plan.items[0].args, vec!["upgrade", "--global", "maven"]);
        assert!(!plan.items[0].writes_config);
        assert_eq!(plan.items[0].next_request, None);
    }

    #[test]
    fn exact_plan_rejects_foreign_or_invalid_line_requests() {
        let backend = FakeBackend::from_fixtures();
        for line in ["latest", "26", "cpython-3.12", "24 1"] {
            let result = plan_upgrade_with(
                &backend,
                vec![selection(
                    "node",
                    UpgradeMode::Exact,
                    Some(line),
                    Some("24.21.0"),
                    None,
                )],
            );
            assert!(
                matches!(result, Err(Error::InvalidArgument { .. })),
                "line {line} must be rejected, got {result:?}"
            );
        }
        let result = plan_upgrade_with(
            &backend,
            vec![selection(
                "maven",
                UpgradeMode::Line,
                Some("latest"),
                Some("3.9.16"),
                None,
            )],
        );
        assert!(matches!(result, Err(Error::InvalidArgument { .. })));
    }

    #[test]
    fn plan_rejects_stale_snapshots_and_missing_tools() {
        let backend = FakeBackend::from_fixtures();
        let stale_current = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                Some("24.20.0"),
                None,
            )],
        )
        .expect_err("stale current");
        assert!(stale_current.to_string().contains("当前版本已变化"));

        let stale_target = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                Some("24.21.0"),
                Some("24.23.0"),
            )],
        )
        .expect_err("stale target");
        assert!(stale_target.to_string().contains("目标版本已变化"));

        let missing = plan_upgrade_with(
            &backend,
            vec![selection("ruby", UpgradeMode::Request, None, None, None)],
        )
        .expect_err("missing tool");
        assert!(missing.to_string().contains("不在全局配置中"));

        let duplicate = plan_upgrade_with(
            &backend,
            vec![
                selection("node", UpgradeMode::Exact, Some("24"), None, None),
                selection("node", UpgradeMode::Exact, Some("24"), None, None),
            ],
        )
        .expect_err("duplicate");
        assert!(duplicate.to_string().contains("重复选择了"));
    }

    #[test]
    fn plans_reject_downgrades_instead_of_offering_them() {
        let mut backend = FakeBackend::from_fixtures();
        backend.tools = vec![tool_row("node", "24.21.0", Some("24.21.0"), true)];
        backend.outdated = Vec::new();
        backend
            .latest_map
            .insert("node@24".to_string(), "24.20.9".to_string());
        let report = check_tool_updates_with(&backend, LATEST_BUDGET).expect("check");
        assert!(
            !report
                .items
                .iter()
                .any(|item| item.tool == "node" && item.policy == UpdatePolicy::Exact),
            "{:?}",
            report.items
        );

        let exact = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                Some("24.21.0"),
                None,
            )],
        )
        .expect_err("exact downgrade");
        assert!(exact.to_string().contains("低于当前版本"), "{exact}");

        let line = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Line,
                Some("24"),
                Some("24.21.0"),
                None,
            )],
        )
        .expect_err("line downgrade");
        assert!(line.to_string().contains("低于当前版本"), "{line}");

        let equal = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                Some("24.21.0"),
                None,
            )],
        );
        assert!(equal.is_err());

        // 相同目标版本也拒绝（避免无意义的重复写入）。
        backend
            .latest_map
            .insert("node@24".to_string(), "24.21.0".to_string());
        let same = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                Some("24.21.0"),
                None,
            )],
        )
        .expect_err("same version");
        assert!(same.to_string().contains("已是最新版本"), "{same}");
    }

    #[test]
    fn check_latest_timeout_warns_instead_of_cancelling_report() {
        let flag = CancelFlag::new();
        let backend = FakeBackend::from_fixtures()
            .with_cancel(flag)
            .with_latest_timeout("node@24", true);
        let report = check_tool_updates_with(&backend, LATEST_BUDGET)
            .expect("timeout must not fail the whole update check");
        assert!(
            report
                .warnings
                .iter()
                .any(|warning| warning.contains("node") && warning.contains("24")),
            "expected timeout warning for node@24: {:?}",
            report.warnings
        );
        assert!(
            report
                .warnings
                .iter()
                .all(|warning| !warning.contains("已取消")),
            "{:?}",
            report.warnings
        );
        assert!(report
            .items
            .iter()
            .any(|item| item.tool == "pnpm" && item.target == "12.29.0"));
        let python = report
            .items
            .iter()
            .find(|item| item.tool == "python")
            .expect("python item");
        assert_eq!(python.target, "3.12.17");
    }

    #[test]
    fn check_external_cancel_returns_cancelled_with_check_context() {
        let flag = CancelFlag::new();
        flag.cancel();
        let mut backend = FakeBackend::from_fixtures().with_cancel(flag);
        backend.latest_map.remove("python@3.12");
        let result = check_tool_updates_with(&backend, LATEST_BUDGET);
        match &result {
            Err(Error::Cancelled { context }) => assert_eq!(context, "检查更新"),
            other => panic!("expected Cancelled(检查更新), got {other:?}"),
        }
    }

    #[test]
    fn plan_latest_timeout_is_not_reported_as_cancelled() {
        let flag = CancelFlag::new();
        let backend = FakeBackend::from_fixtures()
            .with_cancel(flag)
            .with_latest_timeout("node@24", true);
        let result = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                Some("24.21.0"),
                Some("24.24.0"),
            )],
        );
        assert!(
            matches!(result, Err(Error::Timeout { .. })),
            "timeout must stay Timeout, got {result:?}"
        );
    }

    #[test]
    fn plan_cancel_is_checked_between_selections() {
        let flag = CancelFlag::new();
        let backend = FakeBackend::from_fixtures()
            .with_cancel(flag.clone())
            .with_cancel_after_latest(1);
        let result = plan_upgrade_with(
            &backend,
            vec![
                selection("node", UpgradeMode::Exact, Some("24"), None, None),
                selection("python", UpgradeMode::Exact, Some("3.12"), None, None),
            ],
        );
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        assert_eq!(backend.calls.lock().unwrap().latest.len(), 1);

        let pre_cancelled = CancelFlag::new();
        pre_cancelled.cancel();
        let backend = FakeBackend::from_fixtures().with_cancel(pre_cancelled);
        let result = plan_upgrade_with(
            &backend,
            vec![selection(
                "node",
                UpgradeMode::Exact,
                Some("24"),
                None,
                None,
            )],
        );
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        assert!(backend.calls.lock().unwrap().latest.is_empty());
    }

    struct FakeSink {
        events: Vec<UpgradeEvent>,
        statuses: Vec<InstallStatus>,
        exec_fn: Box<dyn FnMut(usize, &UpgradePlanItem) -> InstallOutcome>,
        cancel: Option<(usize, CancelFlag)>,
    }

    impl FakeSink {
        fn new(statuses: Vec<InstallStatus>) -> Self {
            Self {
                events: Vec::new(),
                statuses,
                exec_fn: Box::new(|_, _| InstallOutcome {
                    status: InstallStatus::Succeeded,
                    exit_code: Some(0),
                    stdout: String::new(),
                    stderr: String::new(),
                    duration_ms: 10,
                }),
                cancel: None,
            }
        }
    }

    impl UpgradeSink for FakeSink {
        fn event(&mut self, event: UpgradeEvent) {
            self.events.push(event);
        }

        fn execute(&mut self, index: usize, item: &UpgradePlanItem) -> InstallOutcome {
            let status = self
                .statuses
                .get(index)
                .copied()
                .unwrap_or(InstallStatus::Failed);
            let mut outcome = (self.exec_fn)(index, item);
            outcome.status = status;
            if let Some((at, flag)) = &self.cancel {
                if *at == index {
                    flag.cancel();
                }
            }
            outcome
        }
    }

    fn test_plan(items: Vec<UpgradePlanItem>) -> UpgradePlan {
        UpgradePlan {
            writes_config: items.iter().filter(|item| item.writes_config).count(),
            items,
        }
    }

    fn plan_item(
        tool: &str,
        target: &str,
        writes_config: bool,
        target_config: Option<&str>,
    ) -> UpgradePlanItem {
        UpgradePlanItem {
            tool: tool.to_string(),
            current: "1.0.0".to_string(),
            target: target.to_string(),
            requested: "1.0.0".to_string(),
            next_request: Some(target.to_string()),
            policy: UpdatePolicy::Exact,
            mode: UpgradeMode::Exact,
            line_request: Some("1".to_string()),
            args: vec![
                "use".to_string(),
                "--global".to_string(),
                format!("{tool}@{target}"),
            ],
            display: format!("mise use --global {tool}@{target}"),
            writes_config,
            target_config: target_config.map(str::to_string),
        }
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "mise-ui-updates-{tag}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn run_plan_restores_config_and_reports_backup_on_partial_failure() {
        let dir = temp_dir("partial");
        let config = dir.join("config.toml");
        let backups = dir.join("backups");
        fs::write(&config, "node = \"24.21.0\"\n").unwrap();

        let plan = test_plan(vec![
            plan_item("node", "24.24.0", true, Some(config.to_str().unwrap())),
            plan_item("maven", "3.10.3", true, Some(config.to_str().unwrap())),
            plan_item("pnpm", "12.29.0", false, None),
        ]);
        let cancel = CancelFlag::new();
        let mut sink = FakeSink::new(vec![
            InstallStatus::Succeeded,
            InstallStatus::Failed,
            InstallStatus::Succeeded,
        ]);
        let config_path = config.clone();
        sink.exec_fn = Box::new(move |index, item| {
            if item.writes_config {
                let current = fs::read_to_string(&config_path).unwrap();
                let next = if index == 0 {
                    format!("{current}node = \"{}\"\n", item.target)
                } else {
                    format!("{current}maven = \"{}\"\n", item.target)
                };
                fs::write(&config_path, next).unwrap();
            }
            InstallOutcome {
                status: InstallStatus::Succeeded,
                exit_code: Some(0),
                stdout: String::new(),
                stderr: String::new(),
                duration_ms: 10,
            }
        });

        let result = run_plan_with(&plan, &cancel, Some(&backups), &mut sink);
        assert_eq!(result.total, 3);
        assert_eq!(result.succeeded, 2);
        assert_eq!(result.failed, 1);
        assert_eq!(result.skipped, 0);
        assert_eq!(
            fs::read_to_string(&config).unwrap(),
            "node = \"24.21.0\"\nnode = \"24.24.0\"\n"
        );
        assert_eq!(result.config_reports.len(), 2);
        let node = &result.config_reports[0];
        assert_eq!(node.tool, "node");
        assert_eq!(node.state, ConfigChangeState::Written);
        let node_backup = node.backup_path.as_ref().expect("node backup path");
        assert_eq!(
            fs::read_to_string(node_backup).unwrap(),
            "node = \"24.21.0\"\n"
        );
        let maven = &result.config_reports[1];
        assert_eq!(maven.tool, "maven");
        assert_eq!(maven.state, ConfigChangeState::Restored);
        let maven_backup = maven.backup_path.as_ref().expect("maven backup path");
        assert_eq!(
            fs::read_to_string(maven_backup).unwrap(),
            "node = \"24.21.0\"\nnode = \"24.24.0\"\n"
        );
        match sink.events.last() {
            Some(UpgradeEvent::Done { config_reports, .. }) => {
                assert_eq!(config_reports.len(), 2);
            }
            other => panic!("expected Done, got {other:?}"),
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn run_plan_restores_config_on_cancel_and_skips_the_rest() {
        let dir = temp_dir("cancel");
        let config = dir.join("config.toml");
        fs::write(&config, "original = true\n").unwrap();
        let plan = test_plan(vec![
            plan_item("node", "24.24.0", true, Some(config.to_str().unwrap())),
            plan_item("maven", "3.10.3", true, Some(config.to_str().unwrap())),
        ]);
        let cancel = CancelFlag::new();
        let mut sink = FakeSink::new(vec![InstallStatus::Cancelled, InstallStatus::Succeeded]);
        let config_path = config.clone();
        sink.exec_fn = Box::new(move |_, _| {
            fs::write(&config_path, "broken = true\n").unwrap();
            InstallOutcome {
                status: InstallStatus::Succeeded,
                exit_code: Some(0),
                stdout: String::new(),
                stderr: String::new(),
                duration_ms: 10,
            }
        });
        let result = run_plan_with(&plan, &cancel, None, &mut sink);
        assert!(result.cancelled);
        assert_eq!(result.cancelled_items, 1);
        assert_eq!(result.skipped, 1);
        assert_eq!(result.items.len(), 1);
        assert_eq!(fs::read_to_string(&config).unwrap(), "original = true\n");
        assert_eq!(result.config_reports[0].state, ConfigChangeState::Restored);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn run_plan_removes_new_config_file_when_it_did_not_exist_before() {
        let dir = temp_dir("missing-config");
        let config = dir.join("config.toml");
        let plan = test_plan(vec![plan_item(
            "node",
            "24.24.0",
            true,
            Some(config.to_str().unwrap()),
        )]);
        let cancel = CancelFlag::new();
        let mut sink = FakeSink::new(vec![InstallStatus::Failed]);
        let config_path = config.clone();
        sink.exec_fn = Box::new(move |_, _| {
            fs::write(&config_path, "created by failed upgrade\n").unwrap();
            InstallOutcome {
                status: InstallStatus::Failed,
                exit_code: Some(1),
                stdout: String::new(),
                stderr: String::new(),
                duration_ms: 10,
            }
        });
        let result = run_plan_with(&plan, &cancel, None, &mut sink);
        assert!(!config.exists());
        assert_eq!(result.config_reports[0].state, ConfigChangeState::Restored);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn run_plan_reports_not_backed_up_when_path_is_missing() {
        let plan = test_plan(vec![plan_item("node", "24.24.0", true, None)]);
        let cancel = CancelFlag::new();
        let mut sink = FakeSink::new(vec![InstallStatus::Failed]);
        let result = run_plan_with(&plan, &cancel, None, &mut sink);
        assert_eq!(
            result.config_reports[0].state,
            ConfigChangeState::NotBackedUp
        );
        assert!(result.config_reports[0]
            .message
            .as_deref()
            .unwrap_or_default()
            .contains("可能已写入"));
    }

    #[test]
    fn run_plan_pre_cancelled_never_executes() {
        let plan = test_plan(vec![
            plan_item("node", "24.24.0", false, None),
            plan_item("maven", "3.10.3", false, None),
        ]);
        let cancel = CancelFlag::new();
        cancel.cancel();
        let mut sink = FakeSink::new(vec![InstallStatus::Succeeded; 2]);
        let result = run_plan_with(&plan, &cancel, None, &mut sink);
        assert!(result.items.is_empty());
        assert!(result.cancelled);
        assert_eq!(result.skipped, 2);
        assert!(!sink
            .events
            .iter()
            .any(|event| matches!(event, UpgradeEvent::Started { .. })));
    }

    #[test]
    fn upgrade_event_serializes_camel_case_fields() {
        let value = serde_json::to_value(UpgradeEvent::Finished {
            index: 0,
            tool: "node".to_string(),
            current: "24.21.0".to_string(),
            target: "24.24.0".to_string(),
            status: InstallStatus::Succeeded,
            exit_code: Some(0),
            duration_ms: 1200,
        })
        .expect("serialize");
        assert_eq!(value["kind"], "finished");
        assert_eq!(value["exitCode"], 0);
        assert_eq!(value["durationMs"], 1200);
        assert_eq!(value["target"], "24.24.0");

        let done = serde_json::to_value(UpgradeEvent::Done {
            cancelled: false,
            succeeded: 1,
            failed: 0,
            cancelled_items: 0,
            skipped: 0,
            config_reports: vec![ConfigChangeReport {
                tool: "node".to_string(),
                target_config: Some(r"C:\mise\config.toml".to_string()),
                backup_path: Some(r"C:\backup.toml".to_string()),
                state: ConfigChangeState::Restored,
                message: None,
            }],
        })
        .expect("serialize done");
        assert_eq!(done["configReports"][0]["state"], "restored");
        assert_eq!(done["configReports"][0]["backupPath"], r"C:\backup.toml");
    }

    #[test]
    fn run_upgrade_requires_explicit_confirmation() {
        let runner = Runner::new();
        let mut events = Vec::new();
        let result = run_upgrade(Vec::new(), false, &runner, None, &mut |event| {
            events.push(event);
        });
        assert!(matches!(result, Err(Error::InvalidArgument { .. })));
        assert!(events.is_empty());
    }
}
