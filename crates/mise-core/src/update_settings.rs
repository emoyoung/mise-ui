//! 工具更新检查设置（`config/updates.json`）。
//!
//! 启动检查会访问网络，因此必须有明确开关与目标说明（ADR-0052）：
//! - 文件不存在 → 默认开启（产品需求：启动后发现可升级项）；
//! - 文件损坏 → 按默认值打开并保留原文件（`recovered = true`），不静默覆盖；
//! - 写入使用临时文件替换，避免进程中断留下半个 JSON。

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::Error;

pub const SCHEMA_VERSION: u32 = 1;

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

fn default_check_on_startup() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettings {
    #[serde(default = "schema_version")]
    pub schema_version: u32,
    /// 启动后后台检查全局配置工具的可用更新；关闭后只保留手动检查。
    #[serde(default = "default_check_on_startup")]
    pub check_on_startup: bool,
}

impl Default for UpdateSettings {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            check_on_startup: true,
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
        assert!(!loaded.recovered);
    }

    #[test]
    fn save_round_trips_and_disable_works() {
        let path = temp_path("roundtrip");
        let settings = UpdateSettings {
            schema_version: 1,
            check_on_startup: false,
        };
        save(&path, &settings).expect("save");
        let loaded = load(&path).expect("load");
        assert!(!loaded.settings.check_on_startup);
        assert!(!loaded.recovered);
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
        assert!(loaded.recovered);
        assert_eq!(fs::read_to_string(&path).unwrap(), "{not json");
        let _ = fs::remove_file(&path);
    }
}
