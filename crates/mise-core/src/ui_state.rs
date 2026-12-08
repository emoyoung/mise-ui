//! 应用自身的界面状态（与清单草稿分离）。
//!
//! 目前只有一个事实：用户是否已经看过首次启动引导。它与 `basket.json` 分开存放，
//! 因为两者的失败语义不同（ADR-0020）：
//! - 清单草稿损坏必须报错并停用写入，否则会丢掉用户的选择；
//! - 首启标记损坏只意味着「再引导一次」，不该阻塞任何功能，也不该覆盖原文件。
//!
//! 标记只表示「看过引导」，**不表示 mise 已安装**：未装 mise 时首屏仍由检测态负责。

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::Error;

/// 文件结构版本；字段变化时递增。
pub const SCHEMA_VERSION: u32 = 1;

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiState {
    #[serde(default = "schema_version")]
    pub schema_version: u32,
    /// 用户已完成或跳过首次启动引导。
    #[serde(default)]
    pub onboarding_done: bool,
}

impl Default for UiState {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            onboarding_done: false,
        }
    }
}

/// 读取结果。`recovered` 为真表示文件存在但无法解析，已按「首次启动」处理且**未改动原文件**。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Loaded {
    pub state: UiState,
    pub recovered: bool,
}

/// 状态文件路径由调用方决定（Tauri 层用应用数据目录），核心层不猜目录。
pub fn state_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("ui-state.json")
}

/// 读取界面状态。
///
/// - 文件不存在 → 首次使用（未完成引导）；
/// - 文件损坏 → 同样按未完成处理，并回传 `recovered = true`，保留原文件供排查；
/// - 其它读取错误 → 报错，不猜测。
pub fn load_state(path: &Path) -> Result<Loaded, Error> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Loaded {
                state: UiState::default(),
                recovered: false,
            })
        }
        Err(source) => {
            return Err(Error::Io {
                context: format!("could not read ui state: {}", path.display()),
                source,
            })
        }
    };

    match serde_json::from_str::<UiState>(&text) {
        Ok(mut state) => {
            state.schema_version = SCHEMA_VERSION;
            Ok(Loaded {
                state,
                recovered: false,
            })
        }
        // 只有「看过引导」这一个事实会丢，重放一次引导即可，不值得阻塞用户。
        Err(_) => Ok(Loaded {
            state: UiState::default(),
            recovered: true,
        }),
    }
}

/// 原子写入：先写临时文件再替换，避免进程中断留下半个 JSON（与清单草稿同一做法）。
pub fn save_state(path: &Path, state: &UiState) -> Result<(), Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|source| Error::Io {
            context: format!("could not create ui state directory: {}", parent.display()),
            source,
        })?;
    }

    let mut normalized = state.clone();
    normalized.schema_version = SCHEMA_VERSION;

    let text = serde_json::to_string_pretty(&normalized).map_err(|error| Error::Json {
        context: "ui state".to_string(),
        message: error.to_string(),
    })?;

    let temp = path.with_extension("json.tmp");
    fs::write(&temp, text).map_err(|source| Error::Io {
        context: format!("could not write ui state: {}", temp.display()),
        source,
    })?;
    fs::rename(&temp, path).map_err(|source| Error::Io {
        context: format!("could not replace ui state: {}", path.display()),
        source,
    })?;
    Ok(())
}

/// 标记「已看过引导」并落盘，返回最终状态。
///
/// 读取失败（例如文件损坏）不会阻止写入：用户的明确动作应当被记录，
/// 损坏的原文件在这一步才被替换。
pub fn mark_onboarding_done(path: &Path) -> Result<UiState, Error> {
    let mut state = load_state(path)?.state;
    state.onboarding_done = true;
    save_state(path, &state)?;
    Ok(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!(
            "mise-ui-ui-state-{tag}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn missing_file_means_first_run() {
        let dir = temp_dir("missing");
        let loaded = load_state(&dir.join("ui-state.json")).expect("missing state");

        assert!(!loaded.state.onboarding_done);
        assert!(!loaded.recovered);
        assert_eq!(loaded.state.schema_version, SCHEMA_VERSION);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn mark_done_roundtrips() {
        let dir = temp_dir("roundtrip");
        let path = state_path(&dir);

        let state = mark_onboarding_done(&path).expect("mark done");
        assert!(state.onboarding_done);
        assert!(path.is_file());

        let loaded = load_state(&path).expect("reload");
        assert!(loaded.state.onboarding_done);
        assert!(!loaded.recovered);

        let text = fs::read_to_string(&path).expect("read");
        assert!(text.contains("\"onboardingDone\": true"), "{text}");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn corrupt_file_falls_back_to_first_run_without_touching_it() {
        let dir = temp_dir("corrupt");
        let path = state_path(&dir);
        fs::write(&path, "{ not json").expect("write");

        let loaded = load_state(&path).expect("corrupt state is not fatal");
        assert!(!loaded.state.onboarding_done);
        assert!(loaded.recovered);
        assert_eq!(fs::read_to_string(&path).expect("read"), "{ not json");

        // 显式标记时才替换损坏文件。
        let state = mark_onboarding_done(&path).expect("mark done over corrupt file");
        assert!(state.onboarding_done);
        assert!(load_state(&path).expect("reload").state.onboarding_done);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn unknown_fields_are_ignored() {
        let dir = temp_dir("forward");
        let path = state_path(&dir);
        fs::write(
            &path,
            r#"{ "schemaVersion": 99, "onboardingDone": true, "future": 1 }"#,
        )
        .expect("write");

        let loaded = load_state(&path).expect("load");
        assert!(loaded.state.onboarding_done);
        assert_eq!(loaded.state.schema_version, SCHEMA_VERSION);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn save_creates_missing_parent_directories() {
        let dir = temp_dir("nested");
        let path = dir.join("nested").join("deeper").join("ui-state.json");

        save_state(&path, &UiState::default()).expect("save into new dir");
        assert!(path.is_file());

        fs::remove_dir_all(&dir).ok();
    }
}
