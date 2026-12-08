//! mise 的只读适配层。
//!
//! 职责边界：定位并调用 `mise` CLI，把 JSON 解析成稳定的只读模型。
//! **不执行任何写操作**（install / use / upgrade / 修改配置文件），
//! 写入能力属于后续里程碑，且必须经过预检与范围确认。
//!
//! 命名约定：mise 输出为 snake_case，交给前端的模型为 camelCase，
//! 两者在 `raw` / `model` 中分离，见 `docs/DECISIONS.md`。

mod binary;
mod model;
mod parse;
mod raw;

pub mod basket;
pub mod edition;
pub mod install;
pub mod preflight;

use std::fmt;

use serde_json::Value;

pub use basket::{Basket, BasketItem, Scope};
pub use install::{InstallOutcome, InstallPlan, InstallResult, InstallStatus};
pub use model::{
    InstallMethod, MiseInfo, OutdatedTool, RegistryTool, RemoteVersion, ToolInstall, ToolSource,
    ToolVersion,
};
pub use preflight::{
    PreflightItem, PreflightKind, PreflightReason, PreflightReport, PreflightSummary,
};

/// 解析契约的公开入口，供夹具测试与调试工具复用。
pub mod contract {
    pub use crate::parse::{outdated, registry, remote_versions, tools};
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
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::MiseNotFound => write!(
                formatter,
                "mise was not found on PATH (set MISE_UI_MISE_BIN for development)"
            ),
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
    Ok(parse::info(&binary, version, &doctor))
}

/// 读取已安装/已配置的工具清单（`mise ls --json`）。
pub fn list_tools() -> Result<Vec<ToolInstall>, Error> {
    let binary = binary::resolve_binary()?;
    let text = binary::run_json(&binary, &["ls", "--json"])?;
    parse::tools(&text)
}

/// 读取某个工具可安装的版本列表（`mise ls-remote --json <tool>`）。
pub fn list_remote_versions(tool: &str) -> Result<Vec<RemoteVersion>, Error> {
    let tool = tool.trim();
    if tool.is_empty() {
        return Err(Error::InvalidArgument {
            message: "tool name must not be empty".to_string(),
        });
    }
    let binary = binary::resolve_binary()?;
    let text = binary::run_json(&binary, &["ls-remote", "--json", tool])?;
    parse::remote_versions(&text)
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
