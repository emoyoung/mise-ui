//! mise 的只读适配层。
//!
//! 职责边界：定位并调用 `mise` CLI，把 JSON 解析成稳定的只读模型。
//! **不执行任何 mise 写操作**（install / use / upgrade / 修改 mise 配置）；
//! 唯一的写入是应用自身的数据（清单草稿、界面状态），位于应用数据目录，见 ADR-0012 / ADR-0020。
//!
//! 命名约定：mise 输出为 snake_case，交给前端的模型为 camelCase，
//! 两者在 `raw` / `model` 中分离，见 `docs/DECISIONS.md`。

mod binary;
mod model;
mod parse;
mod raw;

pub mod basket;
pub mod batch;
pub mod edition;
pub mod history;
pub mod install;
pub mod install_method;
pub mod lifecycle;
pub mod location;
pub mod mise_install;
pub mod network;
pub mod paths;
pub mod preflight;
pub mod presets;
pub mod process;
pub mod project;
pub mod shell_integration;
pub mod stream;
pub mod ui_state;
pub mod uninstall;
pub mod update_settings;
pub mod updates;

use std::fmt;

use serde_json::Value;

pub use basket::{Basket, BasketItem, Scope};
pub use batch::{BatchEvent, BatchItemResult, BatchPlan, BatchResult};
pub use history::{History, HistoryEvent};
pub use install::{InstallOutcome, InstallPlan, InstallResult, InstallStatus};
pub use install_method::{Evidence, EvidenceKind, InstallMethodKind, InstallMethodReport};
pub use lifecycle::{
    Elevation, LifecycleAction, LifecycleOutcome, LifecyclePlan, LifecycleResult, LifecycleStatus,
    LifecycleStrategy, Platform, Probe,
};
pub use location::MiseLocation;
pub use model::{
    InstallMethod, MiseInfo, OutdatedTool, RegistryTool, RemoteVersion, ToolInstall, ToolSource,
    ToolVersion,
};
pub use network::{
    NetworkConfig, OverrideMode, ProxyConfig, ProxyMode, SourceConfig, SourceMode, SourceRow,
    ToolOverride, ToolSpec,
};
pub use paths::{AppPaths, MigrationReport};
pub use preflight::{
    PreflightItem, PreflightKind, PreflightReason, PreflightReport, PreflightSummary,
};
pub use presets::{
    Preset, PresetCatalog, PresetCategory, PresetIssue, PresetIssueKind, PresetItem,
};
pub use project::{
    ProjectConfig, ProjectDiff, ProjectDiffReason, ProjectDiffState, ProjectFile, ProjectRequest,
    ProjectRequestState, ProjectScan, ProjectSourceKind, ProjectSummary,
};
pub use shell_integration::{ShellEvidence, ShellEvidenceKind, ShellIntegrationReport, ShellMode};
pub use stream::{CancelFlag, Runner, StreamOutcome};
pub use ui_state::UiState;
pub use uninstall::{UninstallOutcome, UninstallPlan, UninstallResult, UninstallStatus};
pub use update_settings::{
    IgnoredUpdate, IgnoredUpdateKind, Loaded as UpdateSettingsLoaded, UpdateSettings,
};
pub use updates::{
    check_tool_updates, plan_upgrade, plan_upgrade_with_runner, run_plan, run_upgrade,
    ConfigChangeReport, ConfigChangeState, LineCandidate, ToolUpdate, UpdatePolicy, UpdateReport,
    UpgradeEvent, UpgradeItemResult, UpgradeMode, UpgradePlan, UpgradePlanItem, UpgradeResult,
    UpgradeSelection,
};

/// 远端版本查询的上限： 会走网络，没有上限就会无限等。
const REMOTE_LIST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

/// 解析契约的公开入口，供夹具测试与调试工具复用。
pub mod contract {
    pub use crate::parse::{outdated, registry, remote_versions, tools};
    pub use crate::updates::{is_exact_request, is_line_request, line_request, policy_for_request};
}

#[derive(Debug)]
pub enum Error {
    MiseNotFound,
    Io {
        context: String,
        source: std::io::Error,
    },
    Command {
        command: String,
        code: Option<i32>,
        stderr: String,
    },
    EmptyOutput {
        command: String,
    },
    Json {
        context: String,
        message: String,
    },
    InvalidArgument {
        message: String,
    },
    Timeout {
        command: String,
        timeout_ms: u64,
    },
    /// 调用方主动取消（例如规划阶段取消或关闭升级弹层）。
    Cancelled {
        context: String,
    },
    /// 操作历史库（SQLite）打不开、版本不符或表结构损坏。
    /// 出现该错误时**不删库、不重建**（ADR-0012 / ADR-0030），界面显示「历史不可用」。
    History {
        context: String,
        message: String,
    },
    /// 一键安装 mise（M6-03）：查询 release、下载、校验或解压失败。
    /// 校验失败时下载文件已被删除，不会留下未校验的产物。
    Download {
        context: String,
        message: String,
    },
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            // 用户可见文案：不把调试用的环境变量名写进界面（AGENTS：调试变量避免误导）。
            Error::MiseNotFound => write!(formatter, "mise was not found on PATH"),
            Error::Io { context, source } => write!(formatter, "{context}: {source}"),
            Error::Command {
                command,
                code,
                stderr,
            } => {
                write!(formatter, "command failed: {command}")?;
                if let Some(code) = code {
                    write!(formatter, " (exit {code})")?;
                }
                if !stderr.is_empty() {
                    write!(formatter, ": {stderr}")?;
                }
                Ok(())
            }
            Error::EmptyOutput { command } => {
                write!(formatter, "command produced no output: {command}")
            }
            Error::Json { context, message } => {
                write!(formatter, "could not parse {context}: {message}")
            }
            Error::InvalidArgument { message } => write!(formatter, "invalid argument: {message}"),
            Error::Timeout {
                command,
                timeout_ms,
            } => {
                write!(formatter, "timed out after {timeout_ms}ms: {command}")
            }
            Error::Cancelled { context } => write!(formatter, "已取消：{context}"),
            Error::History { context, message } => write!(formatter, "{context}: {message}"),
            Error::Download { context, message } => write!(formatter, "{context}: {message}"),
        }
    }
}

impl std::error::Error for Error {}

/// 读取 mise 自身信息：路径、版本、安装方式、目录、shell 状态与诊断告警。
pub fn detect_mise() -> Result<MiseInfo, Error> {
    let binary = binary::resolve_binary()?;
    let version = binary::run_text(&binary, &["--version"])?
        .lines()
        .next()
        .unwrap_or_default()
        .trim()
        .to_string();
    if version.is_empty() {
        return Err(Error::EmptyOutput {
            command: format!("{} --version", binary.display()),
        });
    }
    let doctor_text = binary::run_json(&binary, &["doctor", "--json"])?;
    let doctor: Value = parse_json(&doctor_text, "mise doctor --json")?;
    // 安装方式按符号链接解析后的真实路径判定：Intel 版 Homebrew 的
    // `/usr/local/bin/mise` 本身不含 Homebrew 标记，链到 Cellar 后才认得出。
    let resolved = std::path::PathBuf::from(install_method::resolved_binary_path(&binary));
    Ok(parse::info(&resolved, version, &doctor))
}

/// 检测 mise 的安装方式，并给出证据链（M4-01）。
///
/// 只读：读一次可执行文件路径与 `mise doctor --json`，**不**调用 winget/scoop/brew，
/// 不联网，不写文件。证据不足或冲突时返回 `unknown`，不猜更新命令（ADR-0006 / ADR-0022）。
pub fn detect_install_method() -> Result<InstallMethodReport, Error> {
    install_method::detect_current()
}

/// 诊断 shell 集成，并给出证据链（M4-04）。
///
/// 只读：读一次 `mise doctor --json`，**不**调用 `mise activate`、不写任何 shell profile、
/// 不联网。结论只解释「命令为什么找得到 / 找不到」，修复说明由界面以纯文本给出。
pub fn detect_shell_integration() -> Result<ShellIntegrationReport, Error> {
    shell_integration::detect_current()
}

/// mise 安装指引的计划（M4-02）：**只读**，不执行任何命令。
///
/// 探测 `winget` 是否在 PATH，按平台给出可执行的一键安装计划或手动说明。
/// 已装 mise 时不应调用本命令——安装入口只在「检测不到 mise」时出现（ADR-0020）。
pub fn plan_mise_install(platform: &str) -> LifecyclePlan {
    let platform = Platform::parse(platform);
    let probe = Probe::current();
    lifecycle::plan_install(platform, &probe, binary::override_active())
}

/// mise 更新计划（M4-03）：按安装方式分派，探测包管理器是否在 PATH。
///
/// 只读：读一次 doctor（拿安装方式与 `self_update_available`）+ 版本，再探测 PATH；
/// 不执行更新。安装方式为 `unknown` 时只给手动说明，不给命令（ADR-0006）。
pub fn plan_mise_update() -> Result<LifecyclePlan, Error> {
    let info = detect_mise()?;
    let kind = lifecycle::kind_of(info.install_method);
    let probe = Probe::current();
    Ok(lifecycle::plan_update(
        kind,
        info.self_update_available,
        Some(info.version.as_str()),
        &probe,
        binary::override_active(),
    ))
}

/// 执行安装/更新计划：先按当前环境重新出计划，再执行（不信任前端传来的命令）。
///
/// 计划与执行共用同一份分派规则，因此界面拿到的命令与实际执行的命令不会分叉。
/// 失败不是 `Err`：非零退出码属于结果，要原样回传（ADR-0018 / ADR-0029）。
pub fn run_lifecycle(
    action: LifecycleAction,
    platform: &str,
    confirmed: bool,
    runner: &stream::Runner,
) -> Result<LifecycleResult, Error> {
    let plan = match action {
        LifecycleAction::Install => plan_mise_install(platform),
        LifecycleAction::Update => plan_mise_update()?,
    };
    let outcome = lifecycle::execute(&plan, confirmed, runner)?;
    Ok(LifecycleResult { plan, outcome })
}

/// 读取已安装/已配置的工具清单（`mise ls --json`）。
pub fn list_tools() -> Result<Vec<ToolInstall>, Error> {
    let binary = binary::resolve_binary()?;
    let text = binary::run_json(&binary, &["ls", "--json"])?;
    parse::tools(&text)
}

/// 读取某个工具可安装的版本列表（`mise ls-remote --json <tool>`）。
/// 每个条目附带由 Rust 侧规则派生的版本线请求（例如 node `24.21.0` → `24`）。
pub fn list_remote_versions(tool: &str) -> Result<Vec<RemoteVersion>, Error> {
    let tool = tool.trim();
    if tool.is_empty() {
        return Err(Error::InvalidArgument {
            message: "tool name must not be empty".to_string(),
        });
    }
    let binary = binary::resolve_binary()?;
    // 远端查询会走网络：给 30s 上限，超时就终止进程树，避免界面无限等（M2-05）。
    let args = vec![
        "ls-remote".to_string(),
        "--json".to_string(),
        tool.to_string(),
    ];
    let runner = stream::Runner::new();
    let text = stream::run_collect(&binary, &args, REMOTE_LIST_TIMEOUT, &runner)?;
    let mut versions = parse::remote_versions(&text)?;
    for entry in &mut versions {
        entry.line_request = updates::line_request(tool, &entry.version, entry.edition.as_deref());
    }
    Ok(versions)
}

/// 检查全局配置工具的可升级项（M11）：默认升级项、跨版本线候选与非致命提示。
///
/// 会访问网络（`mise outdated` / `mise latest`），由启动后台检查或用户手动触发。
/// 只读：不写配置、不安装任何工具。
pub fn check_tool_updates_report() -> Result<updates::UpdateReport, Error> {
    updates::check_tool_updates()
}

/// 读取工具更新设置（启动检查开关）。
pub fn get_update_settings(path: &std::path::Path) -> Result<update_settings::Loaded, Error> {
    update_settings::load(path)
}

/// 保存工具更新设置；只写应用自己的 `config/updates.json`。
pub fn save_update_settings(
    path: &std::path::Path,
    settings: &update_settings::UpdateSettings,
) -> Result<(), Error> {
    update_settings::save(path, settings)
}

/// 忽略一组升级提示；目标版本变化后匹配失效。
pub fn ignore_tool_updates(
    path: &std::path::Path,
    entries: &[update_settings::IgnoredUpdate],
) -> Result<update_settings::Loaded, Error> {
    update_settings::ignore_updates(path, entries)
}

/// 清除所有已忽略的升级提示。
pub fn clear_ignored_tool_updates(
    path: &std::path::Path,
) -> Result<update_settings::Loaded, Error> {
    update_settings::clear_ignored_updates(path)
}

/// 读取 registry 快照（`mise registry --json`），用于工具搜索。
pub fn list_registry() -> Result<Vec<RegistryTool>, Error> {
    let binary = binary::resolve_binary()?;
    let text = binary::run_json(&binary, &["registry", "--json"])?;
    parse::registry(&text)
}

/// 检查可升级项（`mise outdated --json`）。只读，不执行升级。
///
/// 该命令会访问 registry 网络端点；必须由用户明确触发，不在启动时自动执行。
pub fn list_outdated() -> Result<Vec<OutdatedTool>, Error> {
    let binary = binary::resolve_binary()?;
    let text = binary::run_json(&binary, &["outdated", "--json"])?;
    parse::outdated(&text)
}

fn parse_json<T: serde::de::DeserializeOwned>(text: &str, context: &str) -> Result<T, Error> {
    serde_json::from_str(text).map_err(|error| Error::Json {
        context: context.to_string(),
        message: error.to_string(),
    })
}

/// 生成安装计划：读一次 doctor + `ls` 快照，算出命令、范围、目标配置文件与预检结论。
///
/// **不执行任何写入**，只用于把计划展示给用户（M2-04 / ADR-0018）。
pub fn plan_install(item: BasketItem) -> Result<InstallPlan, Error> {
    let info = detect_mise()?;
    let tools = list_tools()?;
    Ok(install::plan(&item, &tools, &info))
}

/// 批量预检 + 逐项计划：只读，供界面在确认前展示「几项、几项需确认、几次写配置」。
pub fn plan_batch(items: Vec<BasketItem>) -> Result<BatchPlan, Error> {
    let info = detect_mise()?;
    let tools = list_tools()?;
    Ok(batch::plan(&items, &tools, &info))
}

/// 执行一批计划：串行、逐项事件、可取消。
///
/// 只要有一项需要确认，整批就必须带 `confirmed = true`——不做「执行一半再问」的事。
pub fn install_batch(
    items: Vec<BasketItem>,
    confirmed: bool,
    runner: &stream::Runner,
    emit: &mut dyn FnMut(BatchEvent),
) -> Result<BatchResult, Error> {
    let info = detect_mise()?;
    let tools = list_tools()?;
    let planned = batch::plan(&items, &tools, &info);

    if !confirmed && planned.requires_confirmation > 0 {
        return Err(Error::InvalidArgument {
            message: format!(
                "有 {} 项预检结论是「需确认」，必须显式确认后才执行",
                planned.requires_confirmation
            ),
        });
    }

    let binary = binary::resolve_binary()?;
    let cancel = runner.flag();
    let mut sink = batch::StreamSink {
        runner,
        binary: &binary,
        emit,
    };
    Ok(batch::run(&planned.plans, &cancel, &mut sink))
}

/// 执行单个清单项。执行前**重新**读 `mise ls` 快照并重算预检，不沿用界面上的旧结论。
///
/// `confirmed = false` 时，「需确认」的项会在核心层被拒绝（不能只靠界面禁用按钮）。
pub fn install_item(item: BasketItem, confirmed: bool) -> Result<InstallResult, Error> {
    let info = detect_mise()?;
    let tools = list_tools()?;
    let plan = install::plan(&item, &tools, &info);
    let outcome = install::execute(&plan, confirmed)?;
    Ok(InstallResult { plan, outcome })
}
