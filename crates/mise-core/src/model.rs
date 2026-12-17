//! 输出模型：序列化给前端的只读视图。
//!
//! 这里的类型统一按 camelCase 序列化，字段语义与 `docs/PRODUCT.md` 的术语保持一致。
//! mise 原始 JSON 的解析放在 `raw` 模块，避免同一结构体同时承担两种命名约定。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallMethod {
    Winget,
    Scoop,
    Homebrew,
    Standalone,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiseInfo {
    pub binary_path: String,
    pub version: String,
    pub platform: Option<String>,
    pub install_method: InstallMethod,
    pub self_update_available: bool,
    pub data_dir: Option<String>,
    pub config_dir: Option<String>,
    pub cache_dir: Option<String>,
    pub shims_dir: Option<String>,
    /// doctor 报告的 shell 名称；未激活时通常为 `(unknown)`。
    pub shell: Option<String>,
    pub shims_on_path: bool,
    pub activated: bool,
    pub config_files: Vec<String>,
    pub ignored_config_files: Vec<String>,
    /// doctor 的诊断告警原文，仅用于展示，不自动修复。
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSource {
    #[serde(rename = "type")]
    pub source_type: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolVersion {
    pub version: String,
    /// 与 `RemoteVersion::edition` 同一规则派生（ADR-0016）；`mise ls` 同样没有该字段。
    #[serde(default)]
    pub edition: Option<String>,
    pub requested_version: Option<String>,
    pub install_path: Option<String>,
    pub source: Option<ToolSource>,
    pub installed: bool,
    pub active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInstall {
    pub name: String,
    pub versions: Vec<ToolVersion>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteVersion {
    pub version: String,
    /// 从版本字符串前缀解析出的发行版（ADR-0016）。mise 的 JSON 没有这个字段，
    /// `None` 表示该版本没有发行版前缀，按工具的默认发行版理解。
    #[serde(default)]
    pub edition: Option<String>,
    /// 该版本对应的版本线请求（M11）；`None` 表示工具没有版本线规则或无法解析。
    #[serde(default)]
    pub line_request: Option<String>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryTool {
    pub short: String,
    pub description: Option<String>,
    pub backends: Vec<String>,
    pub bins: Vec<String>,
    pub aliases: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutdatedTool {
    pub name: String,
    pub requested: Option<String>,
    pub current: Option<String>,
    pub latest: Option<String>,
    pub bump: Option<String>,
    pub release_url: Option<String>,
    pub source: Option<ToolSource>,
}
