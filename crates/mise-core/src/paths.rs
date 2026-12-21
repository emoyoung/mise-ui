//! 应用自身数据的唯一入口（M10-01）。
//!
//! 这里回答一个问题：**本应用把东西写在哪**。答案必须唯一，否则卸载时说不清
//! 要删什么、备份时要拷哪些文件、升级后用户为什么丢了清单。
//!
//! 目录由宿主按应用标识解析（`tauri.conf.json` 的 `identifier`），因此三平台各有
//! 默认位置，且升级不会改变：
//!
//! | 平台 | 根目录 |
//! | --- | --- |
//! | Windows | `%APPDATA%\dev.miseui.app` |
//! | macOS | `~/Library/Application Support/dev.miseui.app` |
//! | Linux | `~/.local/share/dev.miseui.app` |
//!
//! 根目录下分两类：
//!
//! - `config/` —— 用户能理解、值得备份的设置：清单草稿、网络配置、mise 位置。
//! - `state/` —— 运行产生的记录：引导状态、操作历史、历史导出。
//!
//! **不放在这里的东西**：mise 自己的数据（工具安装、缓存、`config.toml`）。
//! 那属于用户的 mise，卸载本应用不应该碰它。见 `location.rs`。

/// 当前进程 PATH 与注册表用户 PATH 的并集（M7-29）。
///
/// 写入 `HKCU\Environment\Path` 后，Windows 不会改写**已运行进程**的环境块，
/// 所以 `std::env::var("PATH")` 会一直看到旧值——重新检测就会永远说
/// 「shims 不在 PATH」。应用发起的子进程统一用这个并集，才能立刻反映注册表事实。
pub fn effective_path() -> String {
    let current = std::env::var("PATH").unwrap_or_default();
    let Ok(user) = crate::mise_install::read_user_path() else {
        return current;
    };
    merge_path_segments(&current, &user)
}

fn merge_path_segments(current: &str, extra: &str) -> String {
    let mut parts: Vec<String> = current
        .split(';')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(str::to_string)
        .collect();
    let mut seen: std::collections::HashSet<String> =
        parts.iter().map(|part| normalize_segment(part)).collect();
    for part in extra
        .split(';')
        .map(str::trim)
        .filter(|part| !part.is_empty())
    {
        if seen.insert(normalize_segment(part)) {
            parts.push(part.to_string());
        }
    }
    parts.join(";")
}

fn normalize_segment(path: &str) -> String {
    path.replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

#[cfg(test)]
mod effective_path_tests {
    use super::merge_path_segments;

    #[test]
    fn effective_path_merge_keeps_order_and_drops_duplicates() {
        let current = r"C:\Windows;C:\Windows\System32";
        let user = r"C:\Tools;C:\Windows\System32";
        assert_eq!(
            merge_path_segments(current, user),
            r"C:\Windows;C:\Windows\System32;C:\Tools"
        );
        // 斜杠方向与大小写不同也算同一段，避免 PATH 越加越长。
        assert_eq!(merge_path_segments(r"C:\Tools", "c:/tools"), r"C:\Tools");
    }
}

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::Error;

/// 与 `apps/desktop/src-tauri/tauri.conf.json` 的 `identifier` 一致。
///
/// 改这个值等于换一个数据目录：老用户的清单、历史、设置全部「消失」（其实是留在
/// 旧目录里）。它是升级兼容性的一部分，**不要**因为改名而改它。
pub const APP_ID: &str = "dev.miseui.app";

/// 0.1.x 把文件直接摊在根目录下。升级后必须搬到子目录，否则用户会以为数据丢了。
const LEGACY: [(&str, Layout); 7] = [
    ("ui-state.json", Layout::State("ui-state.json")),
    ("basket.json", Layout::Config("basket.json")),
    ("network.json", Layout::Config("network.json")),
    ("mise.json", Layout::Config("mise.json")),
    ("history.sqlite3", Layout::State("history.sqlite3")),
    // SQLite 的预写日志与共享内存：只搬主库会丢掉尚未 checkpoint 的事务。
    ("history.sqlite3-wal", Layout::State("history.sqlite3-wal")),
    ("history.sqlite3-shm", Layout::State("history.sqlite3-shm")),
];

/// 迁移结果。失败不阻塞启动（最坏情况是用户在新位置看不到旧数据），
/// 但必须能被日志与诊断读到，不能静默吞掉。
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationReport {
    /// 已就位的文件（`from` → `to`）。
    pub moved: Vec<Migration>,
    /// 无法迁移的文件与原因。
    pub failed: Vec<MigrationFailure>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Migration {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationFailure {
    pub from: String,
    pub message: String,
}

impl MigrationReport {
    pub fn is_empty(&self) -> bool {
        self.moved.is_empty() && self.failed.is_empty()
    }
}

#[derive(Debug, Clone, Copy)]
enum Layout {
    Config(&'static str),
    State(&'static str),
}

/// 应用数据目录的句柄。**所有**路径拼接都走这里，调用方不再自己 `join`。
#[derive(Debug, Clone)]
pub struct AppPaths {
    root: PathBuf,
}

impl AppPaths {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// 可备份的设置。
    pub fn config_dir(&self) -> PathBuf {
        self.root.join("config")
    }

    /// 运行记录（历史、引导状态）。
    pub fn state_dir(&self) -> PathBuf {
        self.root.join("state")
    }

    pub fn ui_state(&self) -> PathBuf {
        self.state_dir().join("ui-state.json")
    }

    pub fn basket(&self) -> PathBuf {
        self.config_dir().join("basket.json")
    }

    pub fn network(&self) -> PathBuf {
        self.config_dir().join("network.json")
    }

    /// mise 本体与数据目录的设置。见 `location.rs`。
    pub fn location(&self) -> PathBuf {
        self.config_dir().join("mise.json")
    }

    /// 工具更新检查设置（启动检查开关）。见 `update_settings.rs`。
    pub fn update_settings(&self) -> PathBuf {
        self.config_dir().join("updates.json")
    }

    pub fn history(&self) -> PathBuf {
        self.state_dir().join("history.sqlite3")
    }

    /// 升级写配置前的原文件备份目录（M11，ADR-0055）。
    pub fn upgrade_backups(&self) -> PathBuf {
        self.state_dir().join("upgrade-backups")
    }

    pub fn history_export(&self) -> PathBuf {
        self.state_dir().join("history-export.md")
    }

    /// 把 0.1.x 摊在根目录的文件搬进 `config/` 与 `state/`。
    ///
    /// 规则：
    /// - 新位置已有文件 → 跳过，**绝不覆盖**（新版本已经写过，老文件只是残留）。
    /// - 老文件不存在 → 跳过，不报错（首次安装就是这种状态）。
    /// - `rename` 失败（跨卷、权限）→ 退化为复制，并**保留**老文件；复制成功也算迁移成功，
    ///   因为下次启动会因新位置已存在而跳过，不会重复。
    ///
    /// 幂等：可以每次启动都调用。
    pub fn migrate_legacy(&self) -> MigrationReport {
        let mut report = MigrationReport::default();
        for (name, layout) in LEGACY {
            let from = self.root.join(name);
            if !from.is_file() {
                continue;
            }
            let to = match layout {
                Layout::Config(target) => self.config_dir().join(target),
                Layout::State(target) => self.state_dir().join(target),
            };
            if to.exists() {
                continue;
            }
            if let Some(parent) = to.parent() {
                if let Err(error) = fs::create_dir_all(parent) {
                    report.failed.push(MigrationFailure {
                        from: from.display().to_string(),
                        message: format!("创建 {} 失败：{error}", parent.display()),
                    });
                    continue;
                }
            }

            match fs::rename(&from, &to) {
                Ok(()) => report.moved.push(Migration {
                    from: from.display().to_string(),
                    to: to.display().to_string(),
                }),
                Err(rename_error) => match fs::copy(&from, &to) {
                    Ok(_) => report.moved.push(Migration {
                        from: from.display().to_string(),
                        to: to.display().to_string(),
                    }),
                    Err(copy_error) => report.failed.push(MigrationFailure {
                        from: from.display().to_string(),
                        message: format!("移动失败：{rename_error}；复制也失败：{copy_error}"),
                    }),
                },
            }
        }
        report
    }

    /// 确保两个子目录存在。写入前调用；只读路径不应该依赖它。
    pub fn ensure_dirs(&self) -> Result<(), Error> {
        for dir in [self.config_dir(), self.state_dir()] {
            fs::create_dir_all(&dir).map_err(|source| Error::Io {
                context: format!("创建 {}", dir.display()),
                source,
            })?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn temp_root(tag: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("mise-ui-paths-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp root");
        dir
    }

    #[test]
    fn layouts_are_stable() {
        let paths = AppPaths::new(PathBuf::from("C:/data/app"));
        assert!(paths.ui_state().ends_with("state/ui-state.json"));
        assert!(paths.history().ends_with("state/history.sqlite3"));
        assert!(paths.basket().ends_with("config/basket.json"));
        assert!(paths.network().ends_with("config/network.json"));
        assert!(paths.location().ends_with("config/mise.json"));
        assert!(paths.update_settings().ends_with("config/updates.json"));
    }

    #[test]
    fn moves_legacy_files_into_subdirectories() {
        let root = temp_root("move");
        fs::write(
            root.join("basket.json"),
            r#"{"schemaVersion":1,"items":[]}"#,
        )
        .unwrap();
        fs::write(root.join("ui-state.json"), "{}").unwrap();

        let paths = AppPaths::new(&root);
        let report = paths.migrate_legacy();

        assert_eq!(report.moved.len(), 2);
        assert!(report.failed.is_empty());
        assert!(paths.basket().is_file());
        assert!(paths.ui_state().is_file());
        // 老位置不再有文件：否则用户会以为有两份数据。
        assert!(!root.join("basket.json").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn never_overwrites_files_already_in_the_new_layout() {
        let root = temp_root("keep");
        let paths = AppPaths::new(&root);
        fs::create_dir_all(paths.config_dir()).unwrap();
        fs::write(root.join("basket.json"), "old").unwrap();
        fs::write(paths.basket(), "new").unwrap();

        let report = paths.migrate_legacy();

        assert!(report.moved.is_empty());
        assert_eq!(fs::read_to_string(paths.basket()).unwrap(), "new");
        // 老文件保留，交由用户清理：删掉它才是不可恢复的。
        assert!(root.join("basket.json").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn second_run_is_a_no_op() {
        let root = temp_root("idempotent");
        fs::write(root.join("network.json"), "{}").unwrap();
        let paths = AppPaths::new(&root);

        assert_eq!(paths.migrate_legacy().moved.len(), 1);
        assert!(paths.migrate_legacy().moved.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn missing_legacy_files_are_not_an_error() {
        let root = temp_root("empty");
        let report = AppPaths::new(&root).migrate_legacy();
        assert!(report.is_empty());
        let _ = fs::remove_dir_all(&root);
    }
}
