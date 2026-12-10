//! mise 本体与数据目录的位置（M10-02）。
//!
//! 两件事必须分开：
//!
//! 1. **mise 本体装在哪**——我们下载 zip 后解压的目标（`install_root`）。
//!    空值时用平台默认；填了就让检测优先用这个位置，不再依赖 PATH。
//! 2. **工具装在哪**——mise 的数据目录（`MISE_DATA_DIR`）。
//!    空值表示**不干预**：完全跟随 mise 自己（含用户系统环境变量与 mise 配置）。
//!
//! 为什么默认是「不干预」而不是「给一个推荐路径」：已经用过 mise 的人往往自己配过
//! `MISE_DATA_DIR`（本项目的开发机就是 `E:\workspace\Env\Mise\data`）。如果我们
//! 默认填一个路径并注入，会在用户不知情时把它们切走，已有的工具全部「消失」。
//!
//! 注入只发生在子进程上（`binary::run` / `stream::spawn`），不写 mise 的配置文件；
//! 因此终端里的 mise 保持原样，符合 ADR-0041 的边界。

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{OnceLock, RwLock};

use serde::{Deserialize, Serialize};

use crate::Error;

pub const SCHEMA_VERSION: u32 = 1;

/// 数据目录的环境变量名。
pub const DATA_DIR_ENV: &str = "MISE_DATA_DIR";
/// 配置目录的环境变量名（`config.toml` 所在目录）。
pub const CONFIG_DIR_ENV: &str = "MISE_CONFIG_DIR";
/// 本体路径的环境变量名：让 `mise self-update` 更新到同一个位置，而不是另建一份。
pub const INSTALL_PATH_ENV: &str = "MISE_INSTALL_PATH";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MiseLocation {
    pub schema_version: u32,
    /// 一键安装的解压根目录：zip 内的 `mise/bin/...` 解压到这里。
    /// 空 = 平台默认（Windows `%LOCALAPPDATA%`）。
    pub install_root: String,
    /// 工具与下载数据目录（`MISE_DATA_DIR`）。空 = 跟随 mise 自身。
    pub data_dir: String,
    /// 全局配置目录（`MISE_CONFIG_DIR`，`config.toml` 所在）。空 = 跟随 mise 自身。
    pub config_dir: String,
}

impl Default for MiseLocation {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            install_root: String::new(),
            data_dir: String::new(),
            config_dir: String::new(),
        }
    }
}

impl MiseLocation {
    pub fn is_default(&self) -> bool {
        self.install_root.trim().is_empty()
            && self.data_dir.trim().is_empty()
            && self.config_dir.trim().is_empty()
    }

    /// 本体所在目录（`<install_root>/mise/bin`）。空值返回 None——由调用方决定默认。
    ///
    /// zip 内固定是 `mise/bin/mise.exe`，所以解压根与 bin 目录差两层。
    pub fn bin_dir(&self) -> Option<PathBuf> {
        let root = self.install_root.trim();
        (!root.is_empty()).then(|| Path::new(root).join("mise").join("bin"))
    }

    pub fn exe_path(&self) -> Option<PathBuf> {
        self.bin_dir().map(|dir| dir.join(exe_name()))
    }

    /// 注入给 mise 子进程的变量。
    ///
    /// 只注入用户显式填过的项：空值必须保持「不设置」，否则会盖掉系统环境变量里
    /// 已有的 `MISE_DATA_DIR`。
    pub fn env_pairs(&self) -> Vec<(String, String)> {
        let mut pairs = Vec::new();
        let data = self.data_dir.trim();
        if !data.is_empty() {
            pairs.push((DATA_DIR_ENV.to_string(), data.to_string()));
        }
        let config = self.config_dir.trim();
        if !config.is_empty() {
            pairs.push((CONFIG_DIR_ENV.to_string(), config.to_string()));
        }
        if let Some(exe) = self.exe_path() {
            pairs.push((INSTALL_PATH_ENV.to_string(), exe.display().to_string()));
        }
        pairs
    }

    /// 展示用的结论：数据目录从哪来。
    pub fn data_dir_source(&self) -> &'static str {
        if self.data_dir.trim().is_empty() {
            "follow"
        } else {
            "custom"
        }
    }
}

fn exe_name() -> &'static str {
    if cfg!(windows) {
        "mise.exe"
    } else {
        "mise"
    }
}

/// 路径必须是绝对路径：相对路径会按进程工作目录解析，位置不可预测。
///
/// 不直接用 `Path::is_absolute`——它在 Linux 上不认 `C:\...`，而配置文件可能被
/// 跨平台同步，同一条设置在另一台机器上也要能判断。
fn is_absolute_path(value: &str) -> bool {
    if value.starts_with(r"\\") || value.starts_with("//") {
        return true;
    }
    let bytes = value.as_bytes();
    if bytes.len() >= 3 && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/') {
        return true;
    }
    Path::new(value).is_absolute()
}

fn check_dir(label: &str, value: &str) -> Result<(), String> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(());
    }
    if value.chars().any(|c| c.is_control()) {
        return Err(format!("{label}不能包含控制字符"));
    }
    if !is_absolute_path(value) {
        return Err(format!("{label}必须是绝对路径，例如 D:\\mise"));
    }
    // 已存在但不是目录：用户可能误填了某个文件。不存在是允许的——先配后装。
    if Path::new(value).is_file() {
        return Err(format!("{label}指向的是一个文件，不是目录：{value}"));
    }
    Ok(())
}

pub fn validate(location: &MiseLocation) -> Result<(), String> {
    check_dir("mise 本体位置", &location.install_root)?;
    check_dir("工具安装位置", &location.data_dir)?;
    check_dir("配置文件位置", &location.config_dir)?;

    let root = location.install_root.trim();
    let data = location.data_dir.trim();
    let config = location.config_dir.trim();
    if !root.is_empty() && !data.is_empty() && Path::new(root) == Path::new(data) {
        // 只拦「完全相同」。放在同一个父目录下（`D:\Tools` 与 `D:\Tools\mise-data`）
        // 是用户想「集中放」，不是错误；相同才会让 installs/ 与 mise/bin 混在一起。
        return Err("mise 本体位置与工具安装位置不能是同一个目录".to_string());
    }
    if !data.is_empty() && !config.is_empty() && Path::new(data) == Path::new(config) {
        return Err("工具安装位置与配置文件位置不能是同一个目录".to_string());
    }
    if !root.is_empty() && !config.is_empty() && Path::new(root) == Path::new(config) {
        return Err("mise 本体位置与配置文件位置不能是同一个目录".to_string());
    }
    Ok(())
}

/// 平台默认的 mise 配置目录（Windows `%USERPROFILE%\.config\mise`）。
pub fn default_config_dir() -> Option<PathBuf> {
    std::env::var("USERPROFILE")
        .ok()
        .filter(|home| !home.trim().is_empty())
        .map(|home| Path::new(&home).join(".config").join("mise"))
}

/// 把旧的全局配置复制到新的配置目录（M7-31）。
///
/// 只在目标不存在时复制；来源优先当前 `MISE_CONFIG_DIR`，其次平台默认。
/// 返回来源路径；没有可复制的返回 None。复制而不是移动：用户随时可以改回去。
pub fn copy_global_config(config_dir: &Path) -> Result<Option<PathBuf>, Error> {
    let target = config_dir.join("config.toml");
    if target.exists() {
        return Ok(None);
    }
    let source = std::env::var(CONFIG_DIR_ENV)
        .ok()
        .map(PathBuf::from)
        .map(|dir| dir.join("config.toml"))
        .filter(|path| path.exists())
        .or_else(|| {
            default_config_dir()
                .map(|dir| dir.join("config.toml"))
                .filter(|path| path.exists())
        });
    let Some(source) = source else {
        return Ok(None);
    };
    fs::create_dir_all(config_dir).map_err(|source_error| Error::Io {
        context: format!("创建配置目录 {}", config_dir.display()),
        source: source_error,
    })?;
    fs::copy(&source, &target).map_err(|source_error| Error::Io {
        context: format!("复制配置到 {}", target.display()),
        source: source_error,
    })?;
    Ok(Some(source))
}

// ---------------------------------------------------------------------------
// 持久化

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    pub location: MiseLocation,
    /// 文件损坏后按默认值恢复；界面必须提示，不能假装没发生。
    pub recovered: bool,
}

pub fn config_path(config_dir: &Path) -> PathBuf {
    config_dir.join("mise.json")
}

pub fn load(path: &Path) -> Result<Loaded, Error> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Loaded {
                location: MiseLocation::default(),
                recovered: false,
            })
        }
        Err(source) => {
            return Err(Error::Io {
                context: format!("读取 mise 位置配置失败：{}", path.display()),
                source,
            })
        }
    };

    match serde_json::from_str::<MiseLocation>(&text) {
        Ok(mut location) => {
            location.schema_version = SCHEMA_VERSION;
            Ok(Loaded {
                location,
                recovered: false,
            })
        }
        Err(_) => Ok(Loaded {
            location: MiseLocation::default(),
            recovered: true,
        }),
    }
}

pub fn save(path: &Path, location: &MiseLocation) -> Result<(), Error> {
    validate(location).map_err(|message| Error::InvalidArgument { message })?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|source| Error::Io {
            context: format!("创建配置目录 {}", parent.display()),
            source,
        })?;
    }
    let text = serde_json::to_string_pretty(location).map_err(|error| Error::Json {
        context: "序列化 mise 位置配置".to_string(),
        message: error.to_string(),
    })?;
    fs::write(path, format!("{text}\n")).map_err(|source| Error::Io {
        context: format!("写入 {}", path.display()),
        source,
    })
}

// ---------------------------------------------------------------------------
// 全局状态：所有 mise 子进程都从这里取位置

static ACTIVE: OnceLock<RwLock<MiseLocation>> = OnceLock::new();

fn cell() -> &'static RwLock<MiseLocation> {
    ACTIVE.get_or_init(|| RwLock::new(MiseLocation::default()))
}

pub fn set_active(location: MiseLocation) {
    if let Ok(mut guard) = cell().write() {
        *guard = location;
    }
}

pub fn active() -> MiseLocation {
    cell().read().map(|guard| guard.clone()).unwrap_or_default()
}

/// 给子进程注入数据目录与本体路径。
pub fn apply(command: &mut Command, location: &MiseLocation) {
    for (key, value) in location.env_pairs() {
        command.env(key, value);
    }
}

pub fn apply_active(command: &mut Command) {
    apply(command, &active());
}

/// 我们装的那个 mise 是否存在。用于在 PATH 之前优先命中用户指定的位置。
///
/// 只在文件确实存在时返回：配置里写了一个已删除的目录，不应该让整个应用
/// 报「找不到 mise」——那时应该继续找 PATH。
pub fn installed_binary() -> Option<PathBuf> {
    let exe = active().exe_path()?;
    exe.is_file().then_some(exe)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("mise-ui-location-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn default_does_not_touch_anything() {
        let location = MiseLocation::default();
        assert!(location.is_default());
        assert!(location.env_pairs().is_empty());
        assert!(location.bin_dir().is_none());
        assert_eq!(location.data_dir_source(), "follow");
    }

    #[test]
    fn data_dir_maps_to_mise_data_dir() {
        let location = MiseLocation {
            data_dir: r"D:\mise-data".to_string(),
            ..Default::default()
        };
        assert_eq!(
            location.env_pairs(),
            vec![(DATA_DIR_ENV.to_string(), r"D:\mise-data".to_string())]
        );
        assert_eq!(location.data_dir_source(), "custom");
    }

    #[test]
    fn install_root_maps_to_binary_inside_the_zip_layout() {
        let location = MiseLocation {
            install_root: r"D:\Tools".to_string(),
            ..Default::default()
        };
        let bin = location.bin_dir().expect("bin dir");
        assert!(bin.ends_with(Path::new("mise").join("bin")));
        let exe = location.exe_path().expect("exe");
        assert_eq!(exe.file_name().unwrap(), exe_name());
        // 同时注入 MISE_INSTALL_PATH：自更新不能跑到另一个位置再装一份。
        let pairs = location.env_pairs();
        assert!(pairs
            .iter()
            .any(|(key, value)| { key == INSTALL_PATH_ENV && value.ends_with(exe_name()) }));
    }

    #[test]
    fn rejects_relative_paths() {
        let location = MiseLocation {
            data_dir: "mise-data".to_string(),
            ..Default::default()
        };
        assert!(validate(&location).is_err());
    }

    #[test]
    fn accepts_windows_paths_on_any_platform() {
        // 配置文件可能跨平台同步；判断不能依赖当前平台的 Path 语义。
        let location = MiseLocation {
            install_root: r"C:\mise".to_string(),
            data_dir: r"D:\mise\data".to_string(),
            ..Default::default()
        };
        assert!(validate(&location).is_ok());
    }

    #[test]
    fn rejects_identical_paths_but_allows_siblings() {
        let same = MiseLocation {
            install_root: r"D:\mise".to_string(),
            data_dir: r"D:\mise".to_string(),
            ..Default::default()
        };
        assert!(validate(&same).is_err());

        // 同一父目录下的兄弟目录是「集中放」的正常用法，不能拦。
        let siblings = MiseLocation {
            install_root: r"D:\Tools".to_string(),
            data_dir: r"D:\Tools\mise-data".to_string(),
            ..Default::default()
        };
        assert!(validate(&siblings).is_ok());
    }

    #[test]
    fn rejects_a_file_as_directory() {
        let dir = temp_dir("file");
        let file = dir.join("not-a-dir");
        fs::write(&file, "x").unwrap();
        let location = MiseLocation {
            data_dir: file.display().to_string(),
            ..Default::default()
        };
        assert!(validate(&location).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_then_load_roundtrip() {
        let dir = temp_dir("roundtrip");
        let path = config_path(&dir);
        let location = MiseLocation {
            install_root: r"D:\Tools".to_string(),
            data_dir: r"D:\Tools\mise-data".to_string(),
            ..Default::default()
        };
        save(&path, &location).expect("save");
        let loaded = load(&path).expect("load");
        assert_eq!(loaded.location, location);
        assert!(!loaded.recovered);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_file_is_default_not_an_error() {
        let dir = temp_dir("missing");
        let loaded = load(&config_path(&dir)).expect("load");
        assert!(loaded.location.is_default());
        assert!(!loaded.recovered);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_file_recovers_with_defaults() {
        let dir = temp_dir("corrupt");
        let path = config_path(&dir);
        fs::write(&path, "{not json").unwrap();
        let loaded = load(&path).expect("load");
        assert!(loaded.location.is_default());
        assert!(loaded.recovered);
        // 不删原文件：用户可能想找回里面写的路径。
        assert!(path.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
