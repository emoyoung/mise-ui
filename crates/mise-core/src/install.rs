//! 安装执行（M2-04 阶段 A）：**单个**清单项的 `mise install` / `mise use --global`。
//!
//! 边界与顺序（ADR-0018）：
//! - 先出「计划」（跑什么命令、会不会写配置、写到哪个文件），再执行；界面必须先把计划显示给用户；
//! - 执行前重新读 `mise ls` 快照并重算预检，不拿界面上的旧结论去写配置；
//! - 预检结论是「需确认」时必须带 `confirmed = true` 才允许执行，边界在核心层而不是只靠界面；
//! - 参数用数组，不拼 shell；输出截断保留尾部，流式日志与取消属于 M2-05。

use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::basket::{Basket, BasketItem, Scope};
use crate::binary;
use crate::model::{MiseInfo, ToolInstall};
use crate::preflight::{self, PreflightItem, PreflightKind};
use crate::Error;

/// 单次输出保留的上限：装日志可能很长，M2-05 再换流式；这里只留尾部给用户判断成败。
const MAX_OUTPUT_LINES: usize = 40;
const MAX_OUTPUT_CHARS: usize = 8_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallStatus {
    Succeeded,
    Failed,
    /// 用户取消：不是失败，界面不能把它算进失败数（ADR-0019）。
    Cancelled,
}

/// 执行计划：只描述「将跑什么、会改哪里」，本身不执行。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPlan {
    pub tool: String,
    pub version: Option<String>,
    pub edition: Option<String>,
    pub scope: Scope,
    /// `tool@version`，与预检预览同一处生成。
    pub spec: String,
    /// 传给 mise 的参数数组（不含 mise 自身路径）。
    pub args: Vec<String>,
    /// 版本线安装的前置命令（M11）：先 `mise install` 拉取该线最新版本，
    /// 再 `mise use --global` 写入版本线请求并复用刚装好的版本；普通安装为空。
    #[serde(default)]
    pub prepare_args: Vec<String>,
    /// 给人看的命令文本。
    pub display: String,
    pub writes_config: bool,
    /// 全局范围的目标配置文件；仅安装时为 `None`。
    pub target_config: Option<String>,
    /// 执行前的预检结论（快照刚读过）。
    pub preflight: PreflightItem,
    /// 预检为「需确认」时为真，执行时必须显式确认。
    pub requires_confirmation: bool,
    /// 会在不提示的情况下把一个版本线请求改写为精确版本时的风险说明（如设为默认）。
    #[serde(default)]
    pub config_note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOutcome {
    pub status: InstallStatus,
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub plan: InstallPlan,
    pub outcome: InstallOutcome,
}

/// 构造计划。纯函数：不做 IO，便于用夹具锁住「范围 → 命令 → 目标文件」的映射。
pub fn plan(item: &BasketItem, tools: &[ToolInstall], info: &MiseInfo) -> InstallPlan {
    let spec = preflight::spec(item);
    let single = Basket {
        schema_version: 1,
        items: vec![item.clone()],
    };
    // 一项进、一项出：分类是纯函数，不会增减条数。
    let preflight = preflight::classify(&single, tools)
        .items
        .into_iter()
        .next()
        .expect("classify returns one item per basket item");

    let (args, display, prepare_args) = match item.scope {
        Scope::Global => {
            let line_install = item
                .version
                .as_deref()
                .map(str::trim)
                .is_some_and(|version| crate::updates::is_line_request(&item.tool, version));
            if line_install {
                // `mise use tool@24` 会优先复用已安装的旧补丁（例如 24.21.0），
                // 不会主动拉取该线最新版；先 install 拉最新，再 use 写入版本线请求。
                (
                    vec!["use".to_string(), "--global".to_string(), spec.clone()],
                    format!("mise install {spec} && mise use --global {spec}"),
                    vec!["install".to_string(), spec.clone()],
                )
            } else {
                (
                    vec!["use".to_string(), "--global".to_string(), spec.clone()],
                    format!("mise use --global {spec}"),
                    Vec::new(),
                )
            }
        }
        Scope::InstallOnly => (
            vec!["install".to_string(), spec.clone()],
            format!("mise install {spec}"),
            Vec::new(),
        ),
    };

    let writes_config = item.scope == Scope::Global;
    // 优先用 doctor 报出的生效配置文件；只有目录时退化为目录，绝不猜文件名。
    let target_config = if writes_config {
        info.config_files
            .first()
            .cloned()
            .or_else(|| info.config_dir.clone())
    } else {
        None
    };

    let config_note = if item.scope == Scope::Global {
        let current_request = tools
            .iter()
            .find(|entry| entry.name.eq_ignore_ascii_case(item.tool.trim()))
            .and_then(|entry| {
                entry
                    .versions
                    .iter()
                    .find(|version| version.active && version.requested_version.is_some())
                    .or_else(|| {
                        entry
                            .versions
                            .iter()
                            .find(|version| version.requested_version.is_some())
                    })
            })
            .and_then(|version| version.requested_version.as_deref())
            .map(str::trim)
            .filter(|request| !request.is_empty());
        match (current_request, preflight.version.as_deref()) {
            (Some(current), Some(target))
                if crate::updates::is_line_request(&item.tool, current)
                    && target != current
                    && crate::updates::is_exact_request(&item.tool, target) =>
            {
                Some(format!(
                    "当前配置请求是版本线 {current}；写入精确版本 {target} 会停止跟随该版本线。"
                ))
            }
            _ => None,
        }
    } else {
        None
    };

    InstallPlan {
        tool: item.tool.trim().to_string(),
        version: preflight.version.clone(),
        edition: preflight.edition.clone(),
        scope: item.scope,
        spec,
        args,
        prepare_args,
        display,
        writes_config,
        target_config,
        requires_confirmation: preflight.kind == PreflightKind::Verify,
        preflight,
        config_note,
    }
}

/// 执行计划。失败不是 `Err`：非零退出码是「装失败」这一事实，要原样交给界面。
pub fn execute(plan: &InstallPlan, confirmed: bool) -> Result<InstallOutcome, Error> {
    if plan.requires_confirmation && !confirmed {
        return Err(Error::InvalidArgument {
            message: format!(
                "{} 的预检结论是「需确认」（{}），必须显式确认后再执行",
                plan.display,
                plan.preflight.reason.code()
            ),
        });
    }

    let binary = binary::resolve_binary()?;
    let started = Instant::now();
    if !plan.prepare_args.is_empty() {
        let prepare: Vec<&str> = plan.prepare_args.iter().map(String::as_str).collect();
        let output = binary::run(&binary, &prepare)?;
        let duration_ms = started.elapsed().as_millis() as u64;
        if !output.success {
            return Ok(outcome_from(output, duration_ms));
        }
    }
    let args: Vec<&str> = plan.args.iter().map(String::as_str).collect();
    let output = binary::run(&binary, &args)?;
    let duration_ms = started.elapsed().as_millis() as u64;
    Ok(outcome_from(output, duration_ms))
}

/// 把流式执行的结果映射成安装结果：取消优先于成功/失败。
pub fn outcome_from_stream(outcome: crate::stream::StreamOutcome) -> InstallOutcome {
    let status = if outcome.cancelled {
        InstallStatus::Cancelled
    } else if outcome.success {
        InstallStatus::Succeeded
    } else {
        InstallStatus::Failed
    };
    InstallOutcome {
        status,
        exit_code: outcome.exit_code,
        stdout: outcome.stdout_tail,
        stderr: outcome.stderr_tail,
        duration_ms: outcome.duration_ms,
    }
}

/// 把进程输出映射成结果；`binary` 的输出结构只在 crate 内可见，这里单独抽出便于测试。
fn outcome_from(output: binary::Output, duration_ms: u64) -> InstallOutcome {
    InstallOutcome {
        status: if output.success {
            InstallStatus::Succeeded
        } else {
            InstallStatus::Failed
        },
        exit_code: output.code,
        stdout: tail(&output.stdout),
        stderr: tail(&output.stderr),
        duration_ms,
    }
}

/// 只保留尾部：前面的下载进度对判断成败没有价值，M2-05 会换成流式日志。
fn tail(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(MAX_OUTPUT_LINES);
    let joined = lines[start..].join("\n");
    if joined.chars().count() <= MAX_OUTPUT_CHARS {
        return joined;
    }
    let skip = joined.chars().count() - MAX_OUTPUT_CHARS;
    joined.chars().skip(skip).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{InstallMethod, ToolSource, ToolVersion};
    use crate::preflight::PreflightReason;

    fn info(config_files: Vec<&str>, config_dir: Option<&str>) -> MiseInfo {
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
            config_files: config_files.into_iter().map(str::to_string).collect(),
            ignored_config_files: Vec::new(),
            warnings: Vec::new(),
        }
    }

    fn installed(tool: &str, version: &str) -> ToolInstall {
        ToolInstall {
            name: tool.to_string(),
            versions: vec![ToolVersion {
                version: version.to_string(),
                edition: crate::edition::from_version(version),
                requested_version: Some(version.to_string()),
                install_path: Some(format!(r"C:\mise\installs\{tool}\{version}")),
                source: Some(ToolSource {
                    source_type: "mise.toml".to_string(),
                    path: r"C:\mise\config\config.toml".to_string(),
                }),
                installed: true,
                active: true,
            }],
        }
    }

    fn item(tool: &str, version: &str, scope: Scope) -> BasketItem {
        BasketItem {
            tool: tool.to_string(),
            version: Some(version.to_string()),
            edition: None,
            scope,
            sources: vec!["tools".to_string()],
        }
    }

    #[test]
    fn global_scope_targets_the_effective_config_file() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "24.30.0", Scope::Global),
            &tools,
            &info(vec![r"C:\mise\config\config.toml"], Some(r"C:\mise\config")),
        );

        assert_eq!(plan.args, vec!["use", "--global", "node@24.30.0"]);
        assert_eq!(plan.display, "mise use --global node@24.30.0");
        assert!(plan.writes_config);
        assert_eq!(
            plan.target_config.as_deref(),
            Some(r"C:\mise\config\config.toml")
        );
        assert!(!plan.requires_confirmation);
        assert_eq!(plan.preflight.kind, PreflightKind::Upgrade);
    }

    #[test]
    fn install_only_never_claims_a_config_file() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "24.30.0", Scope::InstallOnly),
            &tools,
            &info(vec![r"C:\mise\config\config.toml"], Some(r"C:\mise\config")),
        );

        assert_eq!(plan.args, vec!["install", "node@24.30.0"]);
        assert_eq!(plan.display, "mise install node@24.30.0");
        assert!(!plan.writes_config);
        assert_eq!(plan.target_config, None);
    }

    #[test]
    fn line_request_global_install_prepares_latest_before_writing_the_request() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "24", Scope::Global),
            &tools,
            &info(vec![r"C:\mise\config\config.toml"], Some(r"C:\mise\config")),
        );

        assert_eq!(plan.prepare_args, vec!["install", "node@24"]);
        assert_eq!(plan.args, vec!["use", "--global", "node@24"]);
        assert_eq!(
            plan.display,
            "mise install node@24 && mise use --global node@24"
        );
        assert!(plan.writes_config);
        assert_eq!(plan.preflight.reason, PreflightReason::VersionLine);
    }

    #[test]
    fn line_request_install_only_does_not_prepare_twice() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "24", Scope::InstallOnly),
            &tools,
            &info(vec![], None),
        );

        assert!(plan.prepare_args.is_empty());
        assert_eq!(plan.args, vec!["install", "node@24"]);
        assert!(!plan.writes_config);
    }

    #[test]
    fn warns_when_setting_a_default_would_replace_a_line_request() {
        let mut tool = installed("node", "24.21.0");
        tool.versions[0].requested_version = Some("24".to_string());
        let plan = plan(
            &item("node", "24.21.0", Scope::Global),
            &[tool],
            &info(vec![r"C:\mise\config\config.toml"], Some(r"C:\mise\config")),
        );

        let note = plan.config_note.expect("line request warning");
        assert!(note.contains("版本线 24"), "{note}");
        assert!(note.contains("精确版本 24.21.0"), "{note}");
    }

    #[test]
    fn verify_items_require_an_explicit_confirmation() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "22.5.0", Scope::Global),
            &tools,
            &info(vec![r"C:\mise\config\config.toml"], None),
        );

        assert_eq!(plan.preflight.kind, PreflightKind::Verify);
        assert!(plan.requires_confirmation);
    }

    #[test]
    fn execute_refuses_verify_items_without_confirmation() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "22.5.0", Scope::Global),
            &tools,
            &info(vec![r"C:\mise\config\config.toml"], None),
        );

        // 不确认就必须在核心层被拦住，不能只靠界面隐藏按钮。
        let result = execute(&plan, false);
        assert!(matches!(result, Err(Error::InvalidArgument { .. })));
    }

    #[test]
    fn missing_config_file_falls_back_to_the_reported_directory() {
        let tools = vec![installed("node", "24.21.0")];
        let plan = plan(
            &item("node", "24.30.0", Scope::Global),
            &tools,
            &info(Vec::new(), Some(r"C:\mise\config")),
        );

        assert_eq!(plan.target_config.as_deref(), Some(r"C:\mise\config"));
    }

    #[test]
    fn outcome_keeps_only_the_tail_of_long_output() {
        let busy = (1..=120)
            .map(|line| format!("line {line}"))
            .collect::<Vec<_>>()
            .join("\n");
        let outcome = outcome_from(
            binary::Output {
                stdout: busy,
                stderr: "warning: something".to_string(),
                code: Some(1),
                success: false,
            },
            1_234,
        );

        assert_eq!(outcome.status, InstallStatus::Failed);
        assert_eq!(outcome.exit_code, Some(1));
        assert_eq!(outcome.duration_ms, 1_234);
        assert!(outcome.stdout.starts_with("line 81"), "{}", outcome.stdout);
        assert!(outcome.stdout.ends_with("line 120"));
        assert_eq!(outcome.stderr, "warning: something");
    }
}
