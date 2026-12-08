//! JSON 解析层：把 mise 的原始输出转换为只读模型。
//!
//! 解析函数与命令执行分离，便于用夹具做回归测试（`tests/fixtures.rs`）。
//! 所有函数都必须容忍未知字段：mise 升级新增字段时不能崩溃。

use std::collections::BTreeMap;
use std::path::Path;

use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::model::{
    InstallMethod, MiseInfo, OutdatedTool, RegistryTool, RemoteVersion, ToolInstall,
};
use crate::raw::{RawOutdatedTool, RawRegistryTool, RawRemoteVersion, RawToolVersion};
use crate::Error;

pub fn tools(text: &str) -> Result<Vec<ToolInstall>, Error> {
    let grouped: BTreeMap<String, Vec<RawToolVersion>> = decode(text, "mise ls --json")?;
    Ok(grouped
        .into_iter()
        .map(|(name, versions)| ToolInstall {
            name,
            versions: versions.into_iter().map(Into::into).collect(),
        })
        .collect())
}

pub fn remote_versions(text: &str) -> Result<Vec<RemoteVersion>, Error> {
    let versions: Vec<RawRemoteVersion> = decode(text, "mise ls-remote --json")?;
    Ok(versions.into_iter().map(Into::into).collect())
}

pub fn registry(text: &str) -> Result<Vec<RegistryTool>, Error> {
    let entries: Vec<RawRegistryTool> = decode(text, "mise registry --json")?;
    Ok(entries.into_iter().map(Into::into).collect())
}

pub fn outdated(text: &str) -> Result<Vec<OutdatedTool>, Error> {
    let entries: BTreeMap<String, RawOutdatedTool> = decode(text, "mise outdated --json")?;
    Ok(entries.into_iter().map(|(_, entry)| entry.into()).collect())
}

pub(crate) fn info(binary: &Path, version: String, doctor: &Value) -> MiseInfo {
    MiseInfo {
        binary_path: binary.display().to_string(),
        version,
        platform: string_at(doctor, "/build_info/target"),
        install_method: install_method_from(binary, doctor),
        self_update_available: bool_at(doctor, "/self_update_available"),
        data_dir: string_at(doctor, "/dirs/data"),
        config_dir: string_at(doctor, "/dirs/config"),
        cache_dir: string_at(doctor, "/dirs/cache"),
        shims_dir: string_at(doctor, "/dirs/shims"),
        shell: string_at(doctor, "/shell/name"),
        shims_on_path: bool_at(doctor, "/shims_on_path"),
        activated: bool_at(doctor, "/activated"),
        config_files: string_list_at(doctor, "/config_files"),
        ignored_config_files: string_list_at(doctor, "/ignored_config_files"),
        warnings: string_list_at(doctor, "/warnings"),
    }
}

pub(crate) fn install_method_from(binary: &Path, doctor: &Value) -> InstallMethod {
    let path = binary.to_string_lossy().to_lowercase();
    if path.contains("winget") {
        InstallMethod::Winget
    } else if path.contains("scoop") {
        InstallMethod::Scoop
    } else if path.contains("homebrew") || path.contains("/cellar/") {
        InstallMethod::Homebrew
    } else if bool_at(doctor, "/self_update_available") {
        InstallMethod::Standalone
    } else {
        InstallMethod::Unknown
    }
}

fn decode<T: DeserializeOwned>(text: &str, context: &str) -> Result<T, Error> {
    serde_json::from_str(text).map_err(|error| Error::Json {
        context: context.to_string(),
        message: error.to_string(),
    })
}

fn string_at(value: &Value, pointer: &str) -> Option<String> {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

fn bool_at(value: &Value, pointer: &str) -> bool {
    value
        .pointer(pointer)
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

fn string_list_at(value: &Value, pointer: &str) -> Vec<String> {
    value
        .pointer(pointer)
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn detects_winget_from_path_before_self_update_flag() {
        let doctor = json!({ "self_update_available": false });
        let method = install_method_from(
            Path::new(r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Packages\jdx.mise\mise.exe"),
            &doctor,
        );
        assert_eq!(method, InstallMethod::Winget);
    }

    #[test]
    fn detects_standalone_only_when_self_update_is_available() {
        let doctor = json!({ "self_update_available": true });
        assert_eq!(
            install_method_from(Path::new("/home/dev/.local/bin/mise"), &doctor),
            InstallMethod::Standalone
        );
    }

    #[test]
    fn unknown_method_when_no_self_update_and_no_pointer() {
        let doctor = json!({ "self_update_available": false });
        assert_eq!(
            install_method_from(Path::new(r"C:\tools\mise.exe"), &doctor),
            InstallMethod::Unknown
        );
    }

    #[test]
    fn parses_doctor_directories_shell_and_warnings() {
        let doctor = json!({
            "activated": false,
            "self_update_available": false,
            "shims_on_path": true,
            "build_info": { "target": "x86_64-pc-windows-msvc" },
            "shell": { "name": "(unknown)" },
            "config_files": ["C:\\Users\\dev\\mise.toml"],
            "ignored_config_files": ["C:\\Users\\dev\\other.toml"],
            "warnings": ["mise shims are shadowed"],
            "dirs": {
                "cache": "C:\\cache",
                "config": "C:\\config",
                "data": "C:\\data",
                "shims": "C:\\data\\shims"
            }
        });
        let info = info(
            Path::new(r"C:\WinGet\Packages\jdx.mise\mise.exe"),
            "2026.12.4 windows-x64".to_string(),
            &doctor,
        );

        assert_eq!(info.data_dir.as_deref(), Some("C:\\data"));
        assert_eq!(info.shims_dir.as_deref(), Some("C:\\data\\shims"));
        assert_eq!(info.shell.as_deref(), Some("(unknown)"));
        assert_eq!(info.config_files, vec!["C:\\Users\\dev\\mise.toml"]);
        assert_eq!(
            info.ignored_config_files,
            vec!["C:\\Users\\dev\\other.toml"]
        );
        assert_eq!(info.warnings, vec!["mise shims are shadowed"]);
        assert_eq!(info.platform.as_deref(), Some("x86_64-pc-windows-msvc"));
        assert_eq!(info.install_method, InstallMethod::Winget);
    }

    #[test]
    fn tolerates_missing_optional_doctor_fields() {
        let info = info(
            Path::new("/usr/local/bin/mise"),
            "2026.12.4 linux-x64".to_string(),
            &json!({}),
        );

        assert!(info.data_dir.is_none());
        assert!(info.shell.is_none());
        assert!(info.warnings.is_empty());
        assert_eq!(info.install_method, InstallMethod::Unknown);
        assert!(!info.self_update_available);
    }
}
