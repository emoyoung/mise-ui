//! 工具更新检查与一键升级（M11）。
//!
//! 边界：
//! - **检查**只读：`mise ls --global --json`、`mise outdated --global [--bump] --json`、
//!   `mise latest <tool>@<request>`；不写配置，不执行升级；
//! - **升级计划**只读：执行前重新读快照并重新解析目标，不信任前端传来的旧版本；
//! - **执行**由调用方确认后才调用 [`run_upgrade`]，命令参数用数组，不拼 shell；
//! - 版本线策略是工具级显式规则表：Maven / Python / Rust / Bun 等按 `major.minor`，
//!   Node / Java / .NET 按 `major`（Java 带 edition），表外工具保持精确锁定，不猜测。
//!
//! 版本请求的精度就是 mise 的升级范围：`3.9` 只能升 3.9.x，`3.10` 才能进 3.10 线；
//! `--bump` 会跨过请求范围且不区分版本线，因此本模块默认不使用 `--bump` 执行升级。

use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::binary;
use crate::edition;
use crate::install::{self, InstallOutcome, InstallStatus};
use crate::model::{OutdatedTool, ToolInstall, ToolSource, ToolVersion};
use crate::parse;
use crate::stream::{self, CancelFlag, Runner};
use crate::Error;

/// 远端检查上限：检查会走网络，必须给有限时间，避免启动或手动检查无限等待。
pub(crate) const UPDATE_TIMEOUT: Duration = Duration::from_secs(30);
/// `outdated` 一次会查询多个工具，给更宽的预算。
pub(crate) const OUTDATED_TIMEOUT: Duration = Duration::from_secs(45);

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

/// 版本字符串去掉发行版前缀后的数字核心（只取开头连续的 `数字(.数字)*`）。
fn version_core(version: &str) -> Option<Vec<u64>> {
    let part = edition::version_part(version.trim());
    let part = part
        .strip_prefix('v')
        .or_else(|| part.strip_prefix('V'))
        .unwrap_or(part);
    let core: String = part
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
pub fn line_request(tool: &str, version: &str, edition: Option<&str>) -> Option<String> {
    let depth = line_depth(tool)?;
    let core = version_core(version)?;
    if core.len() <= depth {
        return None;
    }
    let parts: Vec<String> = core.iter().take(depth).map(u64::to_string).collect();
    let joined = parts.join(".");
    match normalized_edition(version, edition) {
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

/// 是否是版本线/范围请求（例如 Node 的 `24`、Maven 的 `3.9`），用于预检与展示。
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
    match (version_core(current), version_core(target)) {
        (Some(left), Some(right)) => right > left,
        _ => target != current,
    }
}

// ---------------------------------------------------------------------------
// 检查
// ---------------------------------------------------------------------------

fn list_global_tools(binary: &Path) -> Result<Vec<ToolInstall>, Error> {
    let text = binary::run_json(binary, &["ls", "--global", "--json"])?;
    parse::tools(&text)
}

fn outdated_global(binary: &Path, bump: bool) -> Result<Vec<OutdatedTool>, Error> {
    let mut args = vec![
        "outdated".to_string(),
        "--global".to_string(),
        "--json".to_string(),
    ];
    if bump {
        args.push("--bump".to_string());
    }
    let runner = Runner::new();
    let text = stream::run_collect(binary, &args, OUTDATED_TIMEOUT, &runner)?;
    parse::outdated(&text)
}

fn latest_for(binary: &Path, tool: &str, request: &str) -> Result<String, Error> {
    let spec = format!("{tool}@{request}");
    let args = vec!["latest".to_string(), spec];
    let runner = Runner::new();
    let text = stream::run_collect(binary, &args, UPDATE_TIMEOUT, &runner)?;
    text.lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(str::to_string)
        .ok_or(Error::EmptyOutput {
            command: format!("mise latest {tool}@{request}"),
        })
}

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

/// 检查全局配置中的工具更新。
///
/// 返回三类结果：
/// - `items`：当前请求范围内可升级，或精确 pin 的同一版本线有更新；
/// - `line_candidates`：更新的版本线可用（例如 Maven 3.9 → 3.10），默认不选中；
/// - `warnings`：某个工具的版本线解析失败等非致命提示。
pub fn check_tool_updates() -> Result<UpdateReport, Error> {
    let binary = binary::resolve_binary()?;
    let tools = list_global_tools(&binary)?;
    let outdated = outdated_global(&binary, false)?;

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

    // 2) 精确 pin：解析同版本线目标，并检查是否有更新的版本线。
    let exact_rows: Vec<(String, String, String, ToolVersion)> = tools
        .iter()
        .filter_map(|entry| {
            let row = request_row(&tools, &entry.name)?;
            let requested = non_empty(row.requested_version.as_deref())?.to_string();
            if !row.installed || !is_exact_request(&entry.name, &requested) {
                return None;
            }
            line_request(&entry.name, &requested, row.edition.as_deref())
                .map(|line| (entry.name.clone(), requested, line, row.clone()))
        })
        .collect();

    let bump_by_tool: BTreeMap<String, OutdatedTool> = if exact_rows.is_empty() {
        BTreeMap::new()
    } else {
        match outdated_global(&binary, true) {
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
    for (tool, requested, line, row) in exact_rows {
        let current = row.version.clone();
        let key = tool.to_ascii_lowercase();
        let bump = bump_by_tool.get(&key);

        // 同线最新：用 mise latest 解析（不依赖 outdated --bump 的粗粒度 bump 请求）。
        match latest_for(&binary, &tool, &line) {
            Ok(target) => {
                if target != current && seen.insert(key.clone()) {
                    let release_url = bump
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
            Err(error) => warnings.push(format!("{tool}: 无法解析 {line} 版本线：{error}")),
        }

        // 更新的版本线：outdated --bump 给出最新总体版本；按工具规则取它的版本线。
        if let Some(entry) = bump {
            if let Some(latest) = non_empty(entry.latest.as_deref()) {
                if latest != current {
                    if let Some(target_line) =
                        line_request(&tool, latest, edition::from_version(latest).as_deref())
                    {
                        if target_line != line && line_is_newer(&line, &target_line) {
                            line_candidates.push(LineCandidate {
                                tool: tool.clone(),
                                current: current.clone(),
                                target: latest.to_string(),
                                requested: requested.clone(),
                                current_line: line.clone(),
                                target_line,
                                release_url: entry.release_url.clone(),
                                source: row.source.clone(),
                            });
                        }
                    }
                }
            }
        }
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

fn target_config_for(row: &ToolVersion) -> Option<String> {
    row.source.as_ref().map(|source| source.path.clone())
}

/// 生成升级计划：只读，重新读取本机快照并重新解析目标。
///
/// `selections` 中的 `current` / `expectedTarget` 来自上一次检查；任何一项变化都返回
/// 明确错误而不是按旧计划执行（避免界面显示 A、实际装 B）。
pub fn plan_upgrade(selections: Vec<UpgradeSelection>) -> Result<UpgradePlan, Error> {
    if selections.is_empty() {
        return Err(Error::InvalidArgument {
            message: "没有选择要升级的工具".to_string(),
        });
    }

    let binary = binary::resolve_binary()?;
    let tools = list_global_tools(&binary)?;
    let needs_outdated = selections
        .iter()
        .any(|selection| selection.mode == UpgradeMode::Request);
    let outdated_by_tool: BTreeMap<String, OutdatedTool> = if needs_outdated {
        outdated_global(&binary, false)?
            .into_iter()
            .map(|entry| (entry.name.to_ascii_lowercase(), entry))
            .collect()
    } else {
        BTreeMap::new()
    };

    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for selection in selections {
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
                let target = latest_for(&binary, &tool, &line)?;
                let config_changes = requested != line;
                if target == current && !config_changes {
                    return Err(stale_error(&tool, "已是最新版本"));
                }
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
                let target = latest_for(&binary, &tool, &line)?;
                if target == current {
                    return Err(stale_error(&tool, "已是最新版本"));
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

/// 串行执行一份已生成的升级计划。取消语义与批量安装一致：当前项取消，剩余项跳过。
pub fn run_plan(
    plan: &UpgradePlan,
    binary: &Path,
    cancel: &CancelFlag,
    runner: &Runner,
    emit: &mut dyn FnMut(UpgradeEvent),
) -> UpgradeResult {
    let total = plan.items.len();
    let mut results = Vec::new();
    let mut succeeded = 0;
    let mut failed = 0;
    let mut cancelled_items = 0;
    let mut cancelled = false;

    for (index, item) in plan.items.iter().enumerate() {
        if cancel.is_cancelled() {
            cancelled = true;
            break;
        }
        emit(UpgradeEvent::Started {
            index,
            total,
            tool: item.tool.clone(),
            current: item.current.clone(),
            target: item.target.clone(),
            command: item.display.clone(),
        });
        let outcome =
            match stream::run_streaming(runner, binary, &item.args, &mut |kind, line, transient| {
                emit(UpgradeEvent::Line {
                    index,
                    stream: kind.as_str().to_string(),
                    line,
                    transient,
                })
            }) {
                Ok(outcome) => install::outcome_from_stream(outcome),
                Err(error) => InstallOutcome {
                    status: InstallStatus::Failed,
                    exit_code: None,
                    stdout: String::new(),
                    stderr: error.to_string(),
                    duration_ms: 0,
                },
            };
        let status = outcome.status;
        match status {
            InstallStatus::Succeeded => succeeded += 1,
            InstallStatus::Failed => failed += 1,
            InstallStatus::Cancelled => cancelled_items += 1,
        }
        emit(UpgradeEvent::Finished {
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
    emit(UpgradeEvent::Done {
        cancelled,
        succeeded,
        failed,
        cancelled_items,
        skipped,
    });
    UpgradeResult {
        items: results,
        total,
        cancelled,
        succeeded,
        failed,
        cancelled_items,
        skipped,
    }
}

/// 执行升级：先重新生成计划（校验前端传来的选择未过期），再串行执行。
///
/// 必须 `confirmed = true`；调用方是界面上的明确确认按钮。
pub fn run_upgrade(
    selections: Vec<UpgradeSelection>,
    confirmed: bool,
    runner: &Runner,
    emit: &mut dyn FnMut(UpgradeEvent),
) -> Result<UpgradeResult, Error> {
    if !confirmed {
        return Err(Error::InvalidArgument {
            message: "升级需要显式确认".to_string(),
        });
    }
    let plan = plan_upgrade(selections)?;
    let binary = binary::resolve_binary()?;
    let cancel = runner.flag();
    Ok(run_plan(&plan, &binary, &cancel, runner, emit))
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(is_exact_request("java", "temurin-25.0.4+101.0.LTS"));
        assert!(is_line_request("java", "temurin-25"));
    }

    #[test]
    fn non_lts_tools_use_major_minor_and_unknown_tools_lock() {
        assert_eq!(
            line_request("python", "cpython-3.12.16", Some("cpython")).as_deref(),
            Some("cpython-3.12")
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
    }

    #[test]
    fn latest_and_channels_are_not_exact() {
        assert_eq!(policy_for_request("node", "latest"), UpdatePolicy::Latest);
        assert_eq!(policy_for_request("rust", "stable"), UpdatePolicy::Channel);
        assert_eq!(policy_for_request("node", "lts"), UpdatePolicy::Channel);
        assert!(!is_exact_request("node", "latest"));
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
    }

    #[test]
    fn line_comparison_handles_multi_digit_components_numerically() {
        assert!(line_is_newer("3.9", "3.10"));
        assert!(line_is_newer("24", "26"));
        assert!(!line_is_newer("3.10", "3.9"));
        assert!(!line_is_newer("24", "24"));
    }
}
