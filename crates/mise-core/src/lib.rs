use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::env;
use std::ffi::OsString;
use std::fmt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallMethod {
    Winget,
    Scoop,
    Homebrew,
    Standalone,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    pub shims_on_path: bool,
    pub activated: bool,
    pub config_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSource {
    #[serde(rename = "type")]
    pub source_type: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolVersion {
    pub version: String,
    #[serde(default)]
    pub requested_version: Option<String>,
    #[serde(default)]
    pub install_path: Option<String>,
    #[serde(default)]
    pub source: Option<ToolSource>,
    #[serde(default)]
    pub installed: bool,
    #[serde(default)]
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInstall {
    pub name: String,
    pub versions: Vec<ToolVersion>,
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
    Json {
        context: String,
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
            Error::Json { context, message } => {
                write!(formatter, "could not parse {context}: {message}")
            }
        }
    }
}

impl std::error::Error for Error {}

pub fn detect_mise() -> Result<MiseInfo, Error> {
    let binary = resolve_binary()?;
    let version = run(&binary, &["--version"])?
        .lines()
        .next()
        .unwrap_or_default()
        .trim()
        .to_string();
    let doctor_text = run(&binary, &["doctor", "--json"])?;
    let doctor: Value = parse_json(&doctor_text, "mise doctor --json")?;
    Ok(info_from_doctor(&binary, version, &doctor))
}

pub fn list_tools() -> Result<Vec<ToolInstall>, Error> {
    let binary = resolve_binary()?;
    let text = run(&binary, &["ls", "--json"])?;
    parse_tools(&text)
}

fn resolve_binary() -> Result<PathBuf, Error> {
    if let Some(override_path) = env::var_os("MISE_UI_MISE_BIN").filter(|value| !value.is_empty()) {
        let path = PathBuf::from(override_path);
        if path.is_file() {
            return Ok(path);
        }
        return Err(Error::Io {
            context: format!(
                "MISE_UI_MISE_BIN does not point to a file: {}",
                path.display()
            ),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, "not a file"),
        });
    }

    find_on_path("mise").ok_or(Error::MiseNotFound)
}

fn find_on_path(name: &str) -> Option<PathBuf> {
    let path = env::var_os("PATH")?;
    let extensions: Vec<OsString> = if cfg!(windows) {
        env::var_os("PATHEXT")
            .map(|value| {
                value
                    .to_string_lossy()
                    .split(';')
                    .filter(|extension| !extension.is_empty())
                    .map(OsString::from)
                    .collect()
            })
            .unwrap_or_else(|| {
                [".EXE", ".CMD", ".BAT", ".COM"]
                    .iter()
                    .map(OsString::from)
                    .collect()
            })
    } else {
        vec![OsString::new()]
    };

    for directory in env::split_paths(&path) {
        for extension in &extensions {
            let candidate = directory.join(format!("{name}{}", extension.to_string_lossy()));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        let raw = directory.join(name);
        if raw.is_file() {
            return Some(raw);
        }
    }
    None
}

fn run(binary: &Path, args: &[&str]) -> Result<String, Error> {
    let mut command = Command::new(binary);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("NO_COLOR", "1");

    let output = command.output().map_err(|source| Error::Io {
        context: format!("could not run {}", binary.display()),
        source,
    })?;
    let stdout = String::from_utf8_lossy(&output.stdout)
        .trim()
        .trim_start_matches('\u{feff}')
        .to_string();

    if !output.status.success() {
        return Err(Error::Command {
            command: format!("{} {}", binary.display(), args.join(" ")),
            code: output.status.code(),
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        });
    }

    Ok(stdout)
}

fn parse_json<T: DeserializeOwned>(text: &str, context: &str) -> Result<T, Error> {
    serde_json::from_str(text).map_err(|error| Error::Json {
        context: context.to_string(),
        message: error.to_string(),
    })
}

fn info_from_doctor(binary: &Path, version: String, doctor: &Value) -> MiseInfo {
    let config_files = doctor
        .get("config_files")
        .and_then(Value::as_array)
        .map(|files| {
            files
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default();

    MiseInfo {
        binary_path: binary.display().to_string(),
        version,
        platform: string_at(doctor, "/build_info/target"),
        install_method: install_method_from(binary, doctor),
        self_update_available: bool_at(doctor, "/self_update_available"),
        data_dir: string_at(doctor, "/dirs/data"),
        config_dir: string_at(doctor, "/dirs/config"),
        cache_dir: string_at(doctor, "/dirs/cache"),
        shims_on_path: bool_at(doctor, "/shims_on_path"),
        activated: bool_at(doctor, "/activated"),
        config_files,
    }
}

fn parse_tools(text: &str) -> Result<Vec<ToolInstall>, Error> {
    let grouped: BTreeMap<String, Vec<ToolVersion>> = parse_json(text, "mise ls --json")?;
    Ok(grouped
        .into_iter()
        .map(|(name, versions)| ToolInstall { name, versions })
        .collect())
}

fn install_method_from(binary: &Path, doctor: &Value) -> InstallMethod {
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
    fn parses_doctor_directories_and_config_files() {
        let doctor = json!({
            "activated": false,
            "self_update_available": false,
            "shims_on_path": true,
            "build_info": { "target": "x86_64-pc-windows-msvc" },
            "config_files": ["C:\\Users\\dev\\mise.toml"],
            "dirs": {
                "cache": "C:\\cache",
                "config": "C:\\config",
                "data": "C:\\data"
            }
        });
        let info = info_from_doctor(
            Path::new(r"C:\WinGet\Packages\jdx.mise\mise.exe"),
            "2026.12.4 windows-x64".to_string(),
            &doctor,
        );
        assert_eq!(info.data_dir.as_deref(), Some("C:\\data"));
        assert_eq!(info.config_files, vec!["C:\\Users\\dev\\mise.toml"]);
        assert_eq!(info.install_method, InstallMethod::Winget);
    }

    #[test]
    fn parses_ls_json_with_optional_fields() {
        let tools = parse_tools(
            r#"{
              "java": [
                { "version": "temurin-25.0.4+101.0.LTS", "requested_version": "latest", "installed": true, "active": true },
                { "version": "temurin-17.0.20+101", "installed": true, "active": false }
              ],
              "python": [
                { "version": "3.13.9", "installed": false, "active": false }
              ]
            }"#,
        )
        .expect("valid ls json");

        assert_eq!(tools.len(), 2);
        assert_eq!(tools[0].name, "java");
        assert_eq!(
            tools[0].versions[0].requested_version.as_deref(),
            Some("latest")
        );
        assert!(!tools[0].versions[1].active);
        assert!(!tools[1].versions[0].installed);
    }
}
