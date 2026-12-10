//! 卸载（M9-01）：删除已安装版本，可选同时移除全局配置声明。
//!
//! mise 的两个命令语义不同，**不能混为一谈**：
//!
//! - `mise uninstall <tool>@<version>` 只删已安装的文件，不改配置；
//! - `mise unuse --global <tool>[@<requested>]` 删配置里的请求，并顺带清理
//!   不再被任何配置引用的安装。
//!
//! 只做前者：配置仍声明时，工具会以「未安装」留在列表里，下次安装又回来。
//! 只做后者：手动安装（没有配置来源）的版本不会被清理。所以计划里把两步分开，
//! 由用户勾选，而不是替用户决定。
//!
//! 安全边界：
//! - 卸载是破坏性操作，必须显式 `confirmed`；
//! - 不删除配置目录、不删缓存、不碰项目文件；
//! - 安装路径只用于**展示**「将删除什么」，不据此执行文件删除——删除交给 mise，
//!   避免应用自己实现一套可能与 mise 数据模型不一致的清理逻辑。

use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::binary;
use crate::model::{MiseInfo, ToolInstall, ToolVersion};
use crate::Error;

/// 输出尾部保留上限，与安装一致：只留足够判断成败的片段。
const MAX_OUTPUT_CHARS: usize = 8_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallPlan {
    pub tool: String,
    /// `None` = 卸载该工具的全部已安装版本。
    pub version: Option<String>,
    /// `tool@version` 或 `tool`。
    pub spec: String,
    /// 传给 mise 的参数数组（不含 mise 自身路径）。
    pub args: Vec<String>,
    pub display: String,
    /// 将删除的安装目录（来自 `mise ls` 快照，仅用于展示）。
    pub install_paths: Vec<String>,
    /// 是否包含当前默认版本：卸载后该工具可能没有默认版本。
    pub active: bool,
    /// 声明了这些版本的全局配置文件；`None` = 全局配置没有声明。
    pub global_config: Option<String>,
    /// 是否提供「同时从全局配置移除」。
    pub can_remove_config: bool,
    /// 用户是否选择同时移除配置。
    pub remove_config: bool,
    /// 第二步命令；`remove_config` 为假时是 `None`。
    pub config_args: Option<Vec<String>>,
    pub config_display: Option<String>,
    /// 单版本卸载时，配置里写的原始请求（`22` / `latest` / 完整版本号）。
    /// `mise unuse` 按这个字面量匹配，不能用解析后的安装版本。
    pub requested_version: Option<String>,
    /// 仍请求该版本的其他配置文件（项目配置、`config.override.toml` 等）：
    /// 本应用只改全局 `config.toml`，这些只提示、不改。
    pub other_sources: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UninstallStatus {
    Succeeded,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallOutcome {
    pub status: UninstallStatus,
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallResult {
    pub plan: UninstallPlan,
    pub outcome: UninstallOutcome,
    /// 同时移除配置时的第二步结果；没勾选或第一步失败时为 `None`。
    pub config_outcome: Option<UninstallOutcome>,
}

fn normalize(path: &str) -> String {
    path.replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn is_under(path: &str, dir: &str) -> bool {
    let file = normalize(path);
    let dir = normalize(dir);
    file == dir || file.starts_with(&format!("{dir}\\"))
}

/// 是否是 `mise unuse --global` 真正会改的那个文件。
///
/// 配置目录下还可能有 `config.override.toml` 等文件，它们不是 `--global`
/// 的目标；把这类来源当成「可移除」会让界面承诺一件做不到的事。
fn is_global_config(path: &str, dir: &str) -> bool {
    if !is_under(path, dir) {
        return false;
    }
    let file = path.rsplit(['\\', '/']).next().unwrap_or_default();
    file.eq_ignore_ascii_case("config.toml")
}

fn push_unique(list: &mut Vec<String>, value: &str) {
    if !list.iter().any(|item| item.eq_ignore_ascii_case(value)) {
        list.push(value.to_string());
    }
}

/// 构造计划。纯函数：不做 IO，便于用夹具锁住「版本 → 命令 → 配置步骤」的映射。
pub fn plan(
    tool: &str,
    version: Option<&str>,
    tools: &[ToolInstall],
    info: &MiseInfo,
    remove_config: bool,
) -> Result<UninstallPlan, Error> {
    let name = tool.trim();
    let group =
        tools
            .iter()
            .find(|item| item.name == name)
            .ok_or_else(|| Error::InvalidArgument {
                message: format!("本机没有 {name} 的安装记录"),
            })?;

    let matched: Vec<&ToolVersion> = match version {
        Some(wanted) => {
            let found = group
                .versions
                .iter()
                .find(|item| item.version == wanted)
                .ok_or_else(|| Error::InvalidArgument {
                    message: format!("{name} 没有已安装的版本 {wanted}"),
                })?;
            vec![found]
        }
        None => group.versions.iter().collect(),
    };

    let installed: Vec<&ToolVersion> = matched
        .iter()
        .copied()
        .filter(|item| item.installed)
        .collect();
    if installed.is_empty() {
        return Err(Error::InvalidArgument {
            message: format!("{name} 没有可卸载的已安装版本"),
        });
    }

    let spec = version
        .map(|value| format!("{name}@{value}"))
        .unwrap_or_else(|| name.to_string());
    let args = if version.is_some() {
        vec!["uninstall".to_string(), spec.clone()]
    } else {
        vec![
            "uninstall".to_string(),
            "--all".to_string(),
            name.to_string(),
        ]
    };
    let display = format!("mise {}", args.join(" "));

    let install_paths: Vec<String> = installed
        .iter()
        .filter_map(|item| item.install_path.clone())
        .collect();

    let active = installed.iter().any(|item| item.active);

    // 来源可能是全局配置、项目配置，或为空（手动安装）。只有落在配置目录下的
    // 才算「全局声明」；项目配置只提示，不改。
    let mut global_config: Option<String> = None;
    let mut other_sources: Vec<String> = Vec::new();
    for item in &installed {
        let Some(source) = item.source.as_ref() else {
            continue;
        };
        match info.config_dir.as_deref() {
            Some(dir) if is_global_config(&source.path, dir) => {
                if global_config.is_none() {
                    global_config = Some(source.path.clone());
                }
            }
            Some(_) => push_unique(&mut other_sources, &source.path),
            // 不知道配置目录时不做判断：宁可少一个选项，也不误导用户去改错文件。
            None => {}
        }
    }

    let requested_version = if version.is_some() {
        installed
            .first()
            .and_then(|item| item.requested_version.clone())
    } else {
        None
    };

    // 单版本：只有该版本有配置请求、且来源是全局配置时才能移除；
    // 全部版本：只要有一个版本来自全局配置，就可以整条移除。
    let can_remove_config =
        global_config.is_some() && (version.is_none() || requested_version.is_some());

    if remove_config && !can_remove_config {
        return Err(Error::InvalidArgument {
            message: format!("{name} 没有被全局配置声明，无法移除配置；可以只卸载已安装版本"),
        });
    }

    let (config_args, config_display) = if remove_config {
        let config_spec = if let Some(requested) = requested_version.as_ref() {
            format!("{name}@{requested}")
        } else {
            name.to_string()
        };
        let args = vec!["unuse".to_string(), "--global".to_string(), config_spec];
        let display = format!("mise {}", args.join(" "));
        (Some(args), Some(display))
    } else {
        (None, None)
    };

    Ok(UninstallPlan {
        tool: name.to_string(),
        version: version.map(str::to_string),
        spec,
        args,
        display,
        install_paths,
        active,
        global_config,
        can_remove_config,
        remove_config: remove_config && can_remove_config,
        config_args,
        config_display,
        requested_version,
        other_sources,
    })
}

fn tail(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= MAX_OUTPUT_CHARS {
        return trimmed.to_string();
    }
    let mut out: String = trimmed
        .chars()
        .rev()
        .take(MAX_OUTPUT_CHARS)
        .collect::<Vec<char>>()
        .into_iter()
        .rev()
        .collect();
    out.insert_str(0, "…（仅保留尾部）\n");
    out
}

fn run_once(binary: &std::path::Path, args: &[String]) -> UninstallOutcome {
    let started = Instant::now();
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    match binary::run(binary, &refs) {
        Ok(output) => UninstallOutcome {
            status: if output.success {
                UninstallStatus::Succeeded
            } else {
                UninstallStatus::Failed
            },
            exit_code: output.code,
            stdout: tail(&output.stdout),
            stderr: tail(&output.stderr),
            duration_ms: started.elapsed().as_millis() as u64,
        },
        Err(error) => UninstallOutcome {
            status: UninstallStatus::Failed,
            exit_code: None,
            stdout: String::new(),
            stderr: error.to_string(),
            duration_ms: started.elapsed().as_millis() as u64,
        },
    }
}

/// 执行计划。先卸载，成功后才动配置：第一步失败时改配置会让「已装版本」与
/// 「配置请求」同时处于半完成状态，更难恢复。
pub fn execute(plan: &UninstallPlan, confirmed: bool) -> Result<UninstallResult, Error> {
    if !confirmed {
        return Err(Error::InvalidArgument {
            message: "卸载需要显式确认".to_string(),
        });
    }

    let binary = binary::resolve_binary()?;
    let outcome = run_once(&binary, &plan.args);
    let config_outcome = if outcome.status == UninstallStatus::Succeeded {
        plan.config_args
            .as_ref()
            .map(|args| run_once(&binary, args))
    } else {
        None
    };

    Ok(UninstallResult {
        plan: plan.clone(),
        outcome,
        config_outcome,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{InstallMethod, ToolSource};

    fn info(config_dir: Option<&str>) -> MiseInfo {
        MiseInfo {
            binary_path: r"C:\mise\bin\mise.exe".to_string(),
            version: "2026.12.4 windows-x64".to_string(),
            platform: Some("windows-x64".to_string()),
            install_method: InstallMethod::Standalone,
            self_update_available: true,
            data_dir: None,
            config_dir: config_dir.map(str::to_string),
            cache_dir: None,
            shims_dir: None,
            shell: None,
            shims_on_path: true,
            activated: false,
            config_files: Vec::new(),
            ignored_config_files: Vec::new(),
            warnings: Vec::new(),
        }
    }

    fn version(
        value: &str,
        requested: Option<&str>,
        source: Option<&str>,
        active: bool,
    ) -> ToolVersion {
        ToolVersion {
            version: value.to_string(),
            edition: None,
            requested_version: requested.map(str::to_string),
            install_path: Some(format!(r"C:\mise\installs\node\{value}")),
            source: source.map(|path| ToolSource {
                source_type: "mise.toml".to_string(),
                path: path.to_string(),
            }),
            installed: true,
            active,
        }
    }

    fn tool(versions: Vec<ToolVersion>) -> Vec<ToolInstall> {
        vec![ToolInstall {
            name: "node".to_string(),
            versions,
        }]
    }

    const GLOBAL: &str = r"C:\mise\config\config.toml";
    const PROJECT: &str = r"C:\work\app\mise.toml";

    #[test]
    fn single_version_uses_exact_spec_and_reports_path() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(GLOBAL), true)]);
        let plan = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C:\mise\config")),
            false,
        )
        .expect("plan");

        assert_eq!(plan.args, vec!["uninstall", "node@22.11.0"]);
        assert_eq!(plan.display, "mise uninstall node@22.11.0");
        assert_eq!(plan.install_paths, vec![r"C:\mise\installs\node\22.11.0"]);
        assert!(plan.active);
        assert!(plan.can_remove_config);
        assert!(!plan.remove_config);
        assert!(plan.config_args.is_none());
    }

    #[test]
    fn all_versions_uses_all_flag() {
        let tools = tool(vec![
            version("22.11.0", Some("22"), Some(GLOBAL), false),
            version("24.21.0", Some("24"), Some(GLOBAL), true),
        ]);
        let plan = plan("node", None, &tools, &info(Some(r"C:\mise\config")), false).expect("plan");

        assert_eq!(plan.args, vec!["uninstall", "--all", "node"]);
        assert_eq!(plan.install_paths.len(), 2);
        assert!(plan.active);
    }

    #[test]
    fn config_removal_uses_requested_version_not_installed_version() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(GLOBAL), false)]);
        let plan = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C:\mise\config")),
            true,
        )
        .expect("plan");

        // 配置里写的是 `node = "22"`，unuse 必须按字面量 22 匹配。
        assert_eq!(
            plan.config_args,
            Some(vec![
                "unuse".to_string(),
                "--global".to_string(),
                "node@22".to_string()
            ])
        );
        assert_eq!(
            plan.config_display.as_deref(),
            Some("mise unuse --global node@22")
        );
    }

    #[test]
    fn all_versions_config_removal_drops_every_request() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(GLOBAL), false)]);
        let plan = plan("node", None, &tools, &info(Some(r"C:\mise\config")), true).expect("plan");
        assert_eq!(
            plan.config_args,
            Some(vec![
                "unuse".to_string(),
                "--global".to_string(),
                "node".to_string()
            ])
        );
    }

    #[test]
    fn manual_install_cannot_remove_config() {
        let tools = tool(vec![version("22.11.0", None, None, false)]);
        let plan = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C:\mise\config")),
            false,
        )
        .expect("plan");
        assert!(!plan.can_remove_config);
        assert!(plan.global_config.is_none());
    }

    #[test]
    fn project_source_is_reported_but_never_edited() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(PROJECT), false)]);
        let plan = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C:\mise\config")),
            false,
        )
        .expect("plan");
        assert!(!plan.can_remove_config);
        assert_eq!(plan.other_sources, vec![PROJECT]);
    }

    #[test]
    fn override_file_is_not_treated_as_the_global_config() {
        // config.override.toml 在配置目录下，但 `mise unuse --global` 不会改它。
        let override_file = r"C://mise//config//config.override.toml";
        let tools = tool(vec![version(
            "22.11.0",
            Some("22"),
            Some(override_file),
            false,
        )]);
        let plan = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C://mise//config")),
            false,
        )
        .expect("plan");
        assert!(!plan.can_remove_config);
        assert_eq!(plan.other_sources, vec![override_file]);
    }

    #[test]
    fn requesting_config_removal_without_global_source_is_an_error() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(PROJECT), false)]);
        let error = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C:\mise\config")),
            true,
        )
        .expect_err("应拒绝");
        assert!(error.to_string().contains("没有被全局配置声明"));
    }

    #[test]
    fn missing_version_is_an_error() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(GLOBAL), false)]);
        assert!(plan("node", Some("24.0.0"), &tools, &info(None), false).is_err());
    }

    #[test]
    fn unknown_tool_is_an_error() {
        assert!(plan("go", None, &[], &info(None), false).is_err());
    }

    #[test]
    fn execute_requires_confirmation() {
        let tools = tool(vec![version("22.11.0", Some("22"), Some(GLOBAL), false)]);
        let plan = plan(
            "node",
            Some("22.11.0"),
            &tools,
            &info(Some(r"C:\mise\config")),
            false,
        )
        .expect("plan");
        let error = execute(&plan, false).expect_err("未确认应拒绝");
        assert!(error.to_string().contains("显式确认"));
    }
}
