//! mise 原始 JSON 的反序列化结构。
//!
//! mise CLI 输出使用 snake_case（例如 `requested_version`），前端模型使用 camelCase。
//! 两套命名必须分开：把 `rename_all = "camelCase"` 直接挂在反序列化结构上会导致字段
//! 静默变成 `None`，这正是 M1-03 修复的缺陷。

use serde::Deserialize;

use crate::model::{OutdatedTool, RegistryTool, RemoteVersion, ToolSource, ToolVersion};

#[derive(Debug, Deserialize)]
pub(crate) struct RawToolVersion {
    pub version: String,
    #[serde(default)]
    pub requested_version: Option<String>,
    #[serde(default)]
    pub install_path: Option<String>,
    #[serde(default)]
    pub source: Option<RawToolSource>,
    #[serde(default)]
    pub installed: bool,
    #[serde(default)]
    pub active: bool,
}

#[derive(Debug, Deserialize)]
pub(crate) struct RawToolSource {
    #[serde(rename = "type")]
    pub source_type: String,
    #[serde(default)]
    pub path: String,
}

impl From<RawToolSource> for ToolSource {
    fn from(raw: RawToolSource) -> Self {
        Self {
            source_type: raw.source_type,
            path: raw.path,
        }
    }
}

impl From<RawToolVersion> for ToolVersion {
    fn from(raw: RawToolVersion) -> Self {
        Self {
            edition: crate::edition::from_version(&raw.version),
            version: raw.version,
            requested_version: raw.requested_version,
            install_path: raw.install_path,
            source: raw.source.map(ToolSource::from),
            installed: raw.installed,
            active: raw.active,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct RawRemoteVersion {
    pub version: String,
    #[serde(default)]
    pub created_at: Option<String>,
}

impl From<RawRemoteVersion> for RemoteVersion {
    fn from(raw: RawRemoteVersion) -> Self {
        Self {
            edition: crate::edition::from_version(&raw.version),
            version: raw.version,
            line_request: None,
            created_at: raw.created_at,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct RawRegistryTool {
    pub short: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub backends: Vec<String>,
    #[serde(default)]
    pub bins: Vec<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
}

impl From<RawRegistryTool> for RegistryTool {
    fn from(raw: RawRegistryTool) -> Self {
        Self {
            short: raw.short,
            description: raw.description,
            backends: raw.backends,
            bins: raw.bins,
            aliases: raw.aliases,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct RawOutdatedTool {
    pub name: String,
    #[serde(default)]
    pub requested: Option<String>,
    #[serde(default)]
    pub current: Option<String>,
    #[serde(default)]
    pub latest: Option<String>,
    #[serde(default)]
    pub bump: Option<String>,
    #[serde(default)]
    pub release_url: Option<String>,
    #[serde(default)]
    pub source: Option<RawToolSource>,
}

impl From<RawOutdatedTool> for OutdatedTool {
    fn from(raw: RawOutdatedTool) -> Self {
        Self {
            name: raw.name,
            requested: raw.requested,
            current: raw.current,
            latest: raw.latest,
            bump: raw.bump,
            release_url: raw.release_url,
            source: raw.source.map(ToolSource::from),
        }
    }
}
