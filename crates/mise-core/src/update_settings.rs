//! 工具更新检查设置（`config/updates.json`）。
//!
//! 启动检查会访问网络，因此必须有明确开关与目标说明（ADR-0052）：
//! - 文件不存在 → 默认开启（产品需求：启动后发现可升级项）；
//! - 文件损坏 → 按默认值打开并保留原文件（`recovered = true`），不静默覆盖；
//! - 写入使用临时文件替换，避免进程中断留下半个 JSON。
//!
//! 忽略记录也放在这里：只隐藏目标版本仍与当时一致的升级提示；
//! 新版本（或新的版本线目标）出现后自动恢复提醒（ADR-0056）。

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::Error;

pub const SCHEMA_VERSION: u32 = 2;

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

fn default_check_on_startup() -> bool {
    true
}

/// 被忽略的升级提示类型：同线补丁（`item`）或跨版本线候选（`line`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IgnoredUpdateKind {
    Item,
    Line,
}

/// 一条已忽略的升级提示。
///
/// 匹配靠 `target`（版本线候选还要求 `target_line` 相同）：目标变化后提示会重新出现；
/// 用户再次忽略新目标时覆盖同一工具/类型（/版本线）的旧记录。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IgnoredUpdate {
    pub tool: String,
    pub kind: IgnoredUpdateKind,
    pub target: String,
    #[serde(default)]
    pub target_line: Option<String>,
}

impl IgnoredUpdate {
    fn normalized(&self) -> Self {
        Self {
            tool: self.tool.trim().to_string(),
            kind: self.kind,
            target: self.target.trim().to_string(),
            target_line: self
                .target_line
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string),
        }
    }

    fn valid(&self) -> bool {
        !self.tool.is_empty() && !self.target.is_empty()
    }

    fn same_key(&self, other: &Self) -> bool {
        if self.kind != other.kind || !self.tool.eq_ignore_ascii_case(&other.tool) {
            return false;
        }
        match self.kind {
            IgnoredUpdateKind::Item => true,
            IgnoredUpdateKind::Line => self
                .target_line
                .as_deref()
                .unwrap_or("")
                .eq_ignore_ascii_case(other.target_line.as_deref().unwrap_or("")),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettings {
    #[serde(default = "schema_version")]
    pub schema_version: u32,
    /// 启动后后台检查全局配置工具的可用更新；关闭后只保留手动检查。
    #[serde(default = "default_check_on_startup")]
    pub check_on_startup: bool,
    /// 用户选择忽略的升级提示；目标版本变化后匹配失效、提示重新出现。
    #[serde(default)]
    pub ignored_updates: Vec<IgnoredUpdate>,
}

impl Default for UpdateSettings {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            check_on_startup: true,
            ignored_updates: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Loaded {
    pub settings: UpdateSettings,
    pub recovered: bool,
}

pub fn load(path: &Path) -> Result<Loaded, Error> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Loaded {
                settings: UpdateSettings::default(),
                recovered: false,
            })
        }
        Err(source) => {
            return Err(Error::Io {
                context: format!("could not read update settings: {}", path.display()),
                source,
            })
        }
    };

    match serde_json::from_str::<UpdateSettings>(&text) {
        Ok(mut settings) => {
            settings.schema_version = SCHEMA_VERSION;
            Ok(Loaded {
                settings,
                recovered: false,
            })
        }
        Err(_) => Ok(Loaded {
            settings: UpdateSettings::default(),
            recovered: true,
        }),
    }
}

/// 忽略一组升级提示：按「工具 + 类型（+ 版本线）」覆盖旧目标，不累积同一键。
pub fn ignore_updates(path: &Path, entries: &[IgnoredUpdate]) -> Result<Loaded, Error> {
    let mut loaded = load(path)?;
    for entry in entries {
        let entry = entry.normalized();
        if !entry.valid() {
            continue;
        }
        loaded
            .settings
            .ignored_updates
            .retain(|existing| !existing.same_key(&entry));
        loaded.settings.ignored_updates.push(entry);
    }
    save(path, &loaded.settings)?;
    load(path)
}

/// 恢复所有已忽略的升级提示。
pub fn clear_ignored_updates(path: &Path) -> Result<Loaded, Error> {
    let mut loaded = load(path)?;
    loaded.settings.ignored_updates.clear();
    save(path, &loaded.settings)?;
    load(path)
}

pub fn save(path: &Path, settings: &UpdateSettings) -> Result<(), Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|source| Error::Io {
            context: format!(
                "could not create update settings directory: {}",
                parent.display()
            ),
            source,
        })?;
    }

    let mut normalized = settings.clone();
    normalized.schema_version = SCHEMA_VERSION;
    let text = serde_json::to_string_pretty(&normalized).map_err(|error| Error::Json {
        context: "update settings".to_string(),
        message: error.to_string(),
    })?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, text).map_err(|source| Error::Io {
        context: format!("could not write update settings: {}", temp.display()),
        source,
    })?;
    fs::rename(&temp, path).map_err(|source| Error::Io {
        context: format!("could not replace update settings: {}", path.display()),
        source,
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::path::PathBuf;

    fn temp_path(tag: &str) -> PathBuf {
        env::temp_dir().join(format!(
            "mise-ui-update-settings-{tag}-{}/updates.json",
            std::process::id()
        ))
    }

    #[test]
    fn missing_file_defaults_to_startup_check_enabled() {
        let path = temp_path("missing");
        let _ = fs::remove_file(&path);
        let loaded = load(&path).expect("load missing");
        assert!(loaded.settings.check_on_startup);
        assert!(loaded.settings.ignored_updates.is_empty());
        assert!(!loaded.recovered);
    }

    #[test]
    fn save_round_trips_and_disable_works() {
        let path = temp_path("roundtrip");
        let settings = UpdateSettings {
            schema_version: SCHEMA_VERSION,
            check_on_startup: false,
            ignored_updates: Vec::new(),
        };
        save(&path, &settings).expect("save");
        let loaded = load(&path).expect("load");
        assert_eq!(loaded.settings.schema_version, SCHEMA_VERSION);
        assert!(!loaded.settings.check_on_startup);
        assert!(!loaded.recovered);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn legacy_file_without_ignored_updates_loads_cleanly() {
        let path = temp_path("legacy");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&path, r#"{"schemaVersion":1,"checkOnStartup":false}"#).unwrap();
        let loaded = load(&path).expect("load legacy");
        assert_eq!(loaded.settings.schema_version, SCHEMA_VERSION);
        assert!(!loaded.settings.check_on_startup);
        assert!(loaded.settings.ignored_updates.is_empty());
        assert!(!loaded.recovered);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn ignored_updates_upsert_by_tool_kind_and_line_then_clear() {
        let path = temp_path("ignored");
        let _ = fs::remove_file(&path);
        let item = IgnoredUpdate {
            tool: "node".to_string(),
            kind: IgnoredUpdateKind::Item,
            target: "24.24.0".to_string(),
            target_line: None,
        };
        let line = IgnoredUpdate {
            tool: "maven".to_string(),
            kind: IgnoredUpdateKind::Line,
            target: "3.10.3".to_string(),
            target_line: Some("3.10".to_string()),
        };
        let loaded = ignore_updates(&path, &[item, line]).expect("ignore");
        assert_eq!(loaded.settings.ignored_updates.len(), 2);

        // 同一工具同类型的旧目标被新目标覆盖，而不是越积越多。
        let newer = IgnoredUpdate {
            tool: "NODE".to_string(),
            kind: IgnoredUpdateKind::Item,
            target: "24.25.0".to_string(),
            target_line: None,
        };
        let loaded = ignore_updates(&path, &[newer]).expect("replace");
        assert_eq!(loaded.settings.ignored_updates.len(), 2);
        let node = loaded
            .settings
            .ignored_updates
            .iter()
            .find(|entry| entry.tool.eq_ignore_ascii_case("node"))
            .expect("node ignored");
        assert_eq!(node.target, "24.25.0");

        // 不同版本线各自保留。
        let other_line = IgnoredUpdate {
            tool: "maven".to_string(),
            kind: IgnoredUpdateKind::Line,
            target: "3.11.1".to_string(),
            target_line: Some("3.11".to_string()),
        };
        let loaded = ignore_updates(&path, &[other_line]).expect("second line");
        assert_eq!(loaded.settings.ignored_updates.len(), 3);

        let cleared = clear_ignored_updates(&path).expect("clear");
        assert!(cleared.settings.ignored_updates.is_empty());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn corrupt_file_falls_back_without_overwriting() {
        let path = temp_path("corrupt");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&path, "{not json").unwrap();
        let loaded = load(&path).expect("load corrupt");
        assert!(loaded.settings.check_on_startup);
        assert!(loaded.settings.ignored_updates.is_empty());
        assert!(loaded.recovered);
        assert_eq!(fs::read_to_string(&path).unwrap(), "{not json");
        let _ = fs::remove_file(&path);
    }
}
