//! shell 集成诊断（M4-04）：解释「mise 装的工具为什么找得到 / 找不到」，并给出证据。
//!
//! 边界：
//! - **只解释，不修**：不调用 `mise activate`、**不写任何 shell profile**
//!   （`.bashrc`、`~/.zshrc`、`Microsoft.PowerShell_profile.ps1` 等），界面也不提供
//!   「帮我改」按钮。手动修复说明只以文本形式展示命令（同 ADR-0013 的复制契约，
//!   区别是这里连复制都不需要——命令由用户自己确认后再执行）。
//! - **只读**：只读一次 `mise doctor --json`，不联网、不起额外进程。
//! - **保守**：只依据观察到的事实下结论；字段缺失或 `shims_on_path` 与 `paths`
//!   互相矛盾时给 [`ShellMode::Unknown`]，不猜「大概是激活了」。
//!
//! 判定顺序（固定）：
//! 1. `activated = true` → [`ShellMode::Activated`]（shell 钩子生效，与 shims 无关）；
//! 2. `activated = false` 且 shims 目录在 PATH → [`ShellMode::ShimsOnly`]；
//! 3. `activated = false` 且 shims 不在 PATH → [`ShellMode::Neither`]
//!    （mise 装出来的工具命令可能直接找不到）；
//! 4. 其余（`activated` 缺失、shims 状态无法确定、两者矛盾）→ [`ShellMode::Unknown`]。
//!
//! 为什么不用 [`crate::install_method::Evidence`]：那套证据的语义是「安装方式从哪来」
//! （路径 / doctor 字段 / 自更新），套到 shell 上会把 `activated` 硬塞进 `doctor`，
//! 前端无法按来源分组。这里新建 `ShellEvidenceKind`，结构体保持同样的
//! 「来源 + 观察值」形状（ADR-0022 的写法，ADR-0027 记录取舍）。

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::Error;

/// shell 集成模式：四态，`Unknown` 是独立出口，不并进其它三态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShellMode {
    /// `doctor.activated = true`：shell 钩子生效。
    Activated,
    /// 未激活，但 shims 目录在 PATH 上。
    ShimsOnly,
    /// 两者都没有：mise 装的工具命令可能找不到。
    Neither,
    /// 观察不足以定案（字段缺失或互相矛盾）。
    Unknown,
}

impl ShellMode {
    /// 证据文案里使用的名字；界面标签仍由前端 `viewModel.ts` 决定。
    pub fn label(self) -> &'static str {
        match self {
            ShellMode::Activated => "activate 已启用",
            ShellMode::ShimsOnly => "仅 shims",
            ShellMode::Neither => "两者都没有",
            ShellMode::Unknown => "无法判定",
        }
    }
}

/// 证据来源。四类各自可解释，界面按此分组。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShellEvidenceKind {
    /// `doctor.activated`。
    Activated,
    /// `doctor.shims_on_path`。
    ShimsOnPath,
    /// `doctor.paths` 与 `doctor.dirs.shims` 的对照。
    ShimsPath,
    /// `doctor.shell.name`。
    ShellName,
}

/// 一条证据：来源 + 观察到的具体事实。
///
/// `detail` 只陈述观察到什么，不给修复建议；「该怎么改 profile」属于界面文案
/// （`viewModel.ts`），核心层不写命令、不执行命令。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellEvidence {
    pub kind: ShellEvidenceKind,
    pub detail: String,
}

impl ShellEvidence {
    fn new(kind: ShellEvidenceKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

/// 诊断结果：shell 名（若能识别）+ 模式 + 证据链。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellIntegrationReport {
    /// `doctor.shell.name` 的有效值；`(unknown)` / 空 / 缺失都为 `None`。
    pub shell: Option<String>,
    pub mode: ShellMode,
    /// 顺序固定：activate 状态 → shims 字段 → paths 对照 → shell 名（→ 冲突说明）。
    pub evidence: Vec<ShellEvidence>,
}

/// 纯函数输入：全部来自 `mise doctor --json`，因此可以完全离线单测。
#[derive(Debug, Clone, Copy)]
pub struct ShellFacts<'a> {
    pub shell_name: Option<&'a str>,
    /// `doctor.activated`；**字段缺失时必须是 `None`**，不能用 `false` 冒充「观察到未激活」。
    pub activated: Option<bool>,
    /// `doctor.shims_on_path`；同上，缺失即 `None`。
    pub shims_on_path: Option<bool>,
    /// `doctor.dirs.shims`。
    pub shims_dir: Option<&'a str>,
    /// `doctor.paths`。
    pub paths: &'a [String],
}

/// `paths` 与 shims 目录的对照结果；`None` 表示无法对照（缺目录或缺列表）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PathCheck {
    NoShimsDir,
    NoPaths,
    Found(usize),
    Missing,
}

/// 纯函数检测：只看 `mise doctor --json` 的事实，不执行任何命令。
pub fn detect(facts: ShellFacts<'_>) -> ShellIntegrationReport {
    let shell = normalize_shell(facts.shell_name);
    let mut evidence = Vec::new();

    // 1) activate 状态：这是唯一能证明「shell 钩子生效」的直接证据。
    match facts.activated {
        Some(true) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::Activated,
            "activated = true：doctor 观察到 mise 的 shell 钩子已经生效",
        )),
        Some(false) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::Activated,
            "activated = false：doctor 没有检测到 mise 的 shell 钩子",
        )),
        None => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::Activated,
            "doctor 没有报告 activated 字段，无法判断 shell 钩子是否生效",
        )),
    }

    // 2) shims_on_path 字段。
    match facts.shims_on_path {
        Some(true) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsOnPath,
            "shims_on_path = true：doctor 认为 shims 目录在 PATH 里",
        )),
        Some(false) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsOnPath,
            "shims_on_path = false：doctor 认为 shims 目录不在 PATH 里",
        )),
        None => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsOnPath,
            "doctor 没有报告 shims_on_path 字段",
        )),
    }

    // 3) paths 对照：用 PATH 快照核对 shims_on_path，能发现「字段与事实不一致」。
    let path_check = check_shims_path(facts.shims_dir, facts.paths);
    match (path_check, facts.shims_dir) {
        (PathCheck::NoShimsDir, _) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsPath,
            "doctor 没有报告 shims 目录（dirs.shims），无法与 paths 对照",
        )),
        (PathCheck::NoPaths, _) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsPath,
            "doctor 没有报告 paths 列表，无法与 shims 目录对照",
        )),
        (PathCheck::Found(index), Some(dir)) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsPath,
            format!("doctor 的 paths 第 {} 项就是 shims 目录：{dir}", index + 1),
        )),
        (PathCheck::Missing, Some(dir)) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsPath,
            format!("doctor 的 paths 里没有 shims 目录：{dir}"),
        )),
        (PathCheck::Found(_) | PathCheck::Missing, None) => {}
    }

    // 4) shell 名：只用于解释，不参与模式判定（未激活时 mise 报 `(unknown)`）。
    match (facts.shell_name, &shell) {
        (None, _) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShellName,
            "doctor 没有报告 shell 名（/shell/name）",
        )),
        (Some(raw), None) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShellName,
            format!("doctor 报告的 shell 名是 {raw}，按「未识别」处理"),
        )),
        (Some(_), Some(name)) => evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShellName,
            format!("doctor 报告的 shell 名是 {name}"),
        )),
    }

    // 5) 结论：字段缺失或互相矛盾时不下结论。
    let effective_shims = match (facts.shims_on_path, path_check) {
        (Some(value), _) => Some(value),
        // 字段缺失但 paths 里确实有 shims 目录：这本身就是观察到的证据。
        (None, PathCheck::Found(_)) => Some(true),
        (None, _) => None,
    };
    let conflict = match (facts.shims_on_path, path_check) {
        (Some(value), PathCheck::Found(_)) => !value,
        (Some(value), PathCheck::Missing) => value,
        _ => false,
    };
    if conflict {
        let claimed = if facts.shims_on_path == Some(true) {
            "true"
        } else {
            "false"
        };
        evidence.push(ShellEvidence::new(
            ShellEvidenceKind::ShimsPath,
            format!(
                "证据冲突：shims_on_path = {claimed}，与 paths 的对照结果不一致，因此不判定 shims 状态"
            ),
        ));
    }

    let mode = match (facts.activated, effective_shims) {
        (Some(true), _) => ShellMode::Activated,
        // 冲突只影响依赖 shims 的结论；ShellMode::Activated 由 activated 独立支撑。
        (Some(false), Some(_)) if conflict => ShellMode::Unknown,
        (Some(false), Some(true)) => ShellMode::ShimsOnly,
        (Some(false), Some(false)) => ShellMode::Neither,
        _ => ShellMode::Unknown,
    };

    ShellIntegrationReport {
        shell,
        mode,
        evidence,
    }
}

/// 读取真实环境：跑一次 `mise doctor --json`，再交给 [`detect`]。
///
/// 只读、不联网（doctor 不访问远端），不做缓存；每次调用起一个 mise 进程（本机 ~0.4s）。
pub fn detect_current() -> Result<ShellIntegrationReport, Error> {
    let binary = crate::binary::resolve_binary()?;
    let text = crate::binary::run_json(&binary, &["doctor", "--json"])?;
    let doctor: Value = serde_json::from_str(&text).map_err(|error| Error::Json {
        context: "mise doctor --json".to_string(),
        message: error.to_string(),
    })?;
    Ok(detect_from_doctor(&doctor))
}

/// 从 doctor 的 JSON 取事实。字段一律按「有就用、没有就 `None`」处理，
/// 不用 `bool` 默认值把「没观察到」伪装成「观察到 false」。
pub fn detect_from_doctor(doctor: &Value) -> ShellIntegrationReport {
    let paths: Vec<String> = doctor
        .pointer("/paths")
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();

    detect(ShellFacts {
        shell_name: doctor.pointer("/shell/name").and_then(Value::as_str),
        activated: doctor.pointer("/activated").and_then(Value::as_bool),
        shims_on_path: doctor.pointer("/shims_on_path").and_then(Value::as_bool),
        shims_dir: doctor.pointer("/dirs/shims").and_then(Value::as_str),
        paths: &paths,
    })
}

fn check_shims_path(shims_dir: Option<&str>, paths: &[String]) -> PathCheck {
    let Some(dir) = shims_dir else {
        return PathCheck::NoShimsDir;
    };
    if paths.is_empty() {
        return PathCheck::NoPaths;
    }
    let target = normalize_path(dir);
    match paths
        .iter()
        .position(|entry| normalize_path(entry) == target)
    {
        Some(index) => PathCheck::Found(index),
        None => PathCheck::Missing,
    }
}

/// `(unknown)` / 空串都视为「没有 shell 名」；保留原始大小写给证据文案用。
fn normalize_shell(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.is_empty() {
        return None;
    }
    let lower = value.to_lowercase();
    if lower == "(unknown)" || lower == "unknown" || lower == "n/a" {
        return None;
    }
    Some(value.to_string())
}

/// 统一成小写 + 正斜杠并去掉尾部分隔符：Windows 的 `C:\a\shims` 与 `C:/a/shims` 视为同一目录。
fn normalize_path(path: &str) -> String {
    path.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts<'a>(
        shell_name: Option<&'a str>,
        activated: Option<bool>,
        shims_on_path: Option<bool>,
        shims_dir: Option<&'a str>,
        paths: &'a [String],
    ) -> ShellFacts<'a> {
        ShellFacts {
            shell_name,
            activated,
            shims_on_path,
            shims_dir,
            paths,
        }
    }

    fn kinds(report: &ShellIntegrationReport) -> Vec<ShellEvidenceKind> {
        report.evidence.iter().map(|item| item.kind).collect()
    }

    fn details(report: &ShellIntegrationReport) -> String {
        report
            .evidence
            .iter()
            .map(|item| item.detail.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    }

    #[test]
    fn activated_wins_even_without_shims() {
        let report = detect(facts(Some("pwsh"), Some(true), Some(false), None, &[]));
        assert_eq!(report.mode, ShellMode::Activated);
        assert_eq!(report.shell.as_deref(), Some("pwsh"));
        assert!(details(&report).contains("activated = true"));
    }

    #[test]
    fn shims_on_path_without_activation_is_shims_only() {
        let report = detect(facts(
            Some("bash"),
            Some(false),
            Some(true),
            Some("/home/dev/.local/share/mise/shims"),
            &[],
        ));
        assert_eq!(report.mode, ShellMode::ShimsOnly);
        assert!(details(&report).contains("shims_on_path = true"));
    }

    #[test]
    fn neither_when_activate_and_shims_are_both_absent() {
        let report = detect(facts(Some("zsh"), Some(false), Some(false), None, &[]));
        assert_eq!(report.mode, ShellMode::Neither);
        assert!(details(&report).contains("没有检测到 mise 的 shell 钩子"));
        assert!(details(&report).contains("shims_on_path = false"));
    }

    #[test]
    fn missing_shell_name_keeps_the_mode_conclusion() {
        let report = detect(facts(None, Some(false), Some(true), None, &[]));
        assert_eq!(report.shell, None);
        assert_eq!(report.mode, ShellMode::ShimsOnly);
        assert!(details(&report).contains("没有报告 shell 名"));
    }

    #[test]
    fn unknown_shell_name_is_reported_as_unknown_not_guessed() {
        let report = detect(facts(Some("(unknown)"), Some(false), Some(true), None, &[]));
        assert_eq!(report.shell, None);
        assert_eq!(report.mode, ShellMode::ShimsOnly);
        assert!(details(&report).contains("(unknown)"));
        assert!(details(&report).contains("按「未识别」处理"));
    }

    #[test]
    fn missing_activated_field_downgrades_to_unknown() {
        // 字段缺失与「观察到 false」不是一回事：不能据此说未激活。
        let report = detect(facts(Some("pwsh"), None, Some(true), None, &[]));
        assert_eq!(report.mode, ShellMode::Unknown);
        assert!(details(&report).contains("没有报告 activated 字段"));
    }

    #[test]
    fn missing_shims_field_downgrades_to_unknown_when_not_activated() {
        let report = detect(facts(Some("bash"), Some(false), None, None, &[]));
        assert_eq!(report.mode, ShellMode::Unknown);
        assert!(details(&report).contains("没有报告 shims_on_path 字段"));
    }

    #[test]
    fn shims_directory_on_path_implies_shims_only_when_the_flag_is_missing() {
        let shims = r"C:\Users\dev\AppData\Local\mise\shims".to_string();
        let paths = vec![
            r"C:\Windows\System32".to_string(),
            r"C:\Users\dev\AppData\Local\mise\shims".to_string(),
        ];
        let report = detect(facts(Some("pwsh"), Some(false), None, Some(&shims), &paths));
        assert_eq!(report.mode, ShellMode::ShimsOnly);
        assert!(details(&report).contains("paths 第 2 项就是 shims 目录"));
    }

    #[test]
    fn windows_paths_match_regardless_of_separator_case_and_trailing_slash() {
        let shims = r"E:\workspace\Env\Mise\data\shims";
        let paths = vec![
            "E:/workspace/Program Files/Git/cmd".to_string(),
            "E:/WORKSPACE/Env/Mise/data/shims/".to_string(),
            r"C:\Users\dev\AppData\Local\mise\bin".to_string(),
        ];
        let report = detect(facts(
            Some("pwsh"),
            Some(false),
            Some(true),
            Some(shims),
            &paths,
        ));
        assert_eq!(report.mode, ShellMode::ShimsOnly, "{:?}", report.evidence);
        assert!(details(&report).contains("paths 第 2 项就是 shims 目录"));
    }

    #[test]
    fn shims_flag_contradicting_paths_downgrades_to_unknown() {
        let shims = "/home/dev/.local/share/mise/shims";
        let paths = vec!["/usr/local/bin".to_string(), "/usr/bin".to_string()];
        let report = detect(facts(
            Some("bash"),
            Some(false),
            Some(true),
            Some(shims),
            &paths,
        ));
        assert_eq!(report.mode, ShellMode::Unknown);
        assert!(details(&report).contains("证据冲突"));
    }

    #[test]
    fn contradiction_does_not_downgrade_an_activated_shell() {
        let shims = "/home/dev/.local/share/mise/shims";
        let paths = vec!["/usr/local/bin".to_string()];
        let report = detect(facts(
            Some("zsh"),
            Some(true),
            Some(true),
            Some(shims),
            &paths,
        ));
        assert_eq!(report.mode, ShellMode::Activated);
        assert!(details(&report).contains("证据冲突"));
    }

    #[test]
    fn every_report_carries_the_four_evidence_kinds() {
        for (activated, shims) in [
            (Some(true), Some(true)),
            (Some(false), Some(false)),
            (None, None),
        ] {
            let shims_dir = "/home/dev/.local/share/mise/shims";
            let paths = vec![shims_dir.to_string()];
            let report = detect(facts(
                Some("bash"),
                activated,
                shims,
                Some(shims_dir),
                &paths,
            ));
            let kinds = kinds(&report);
            for expected in [
                ShellEvidenceKind::Activated,
                ShellEvidenceKind::ShimsOnPath,
                ShellEvidenceKind::ShimsPath,
                ShellEvidenceKind::ShellName,
            ] {
                assert!(
                    kinds.contains(&expected),
                    "{activated:?}/{shims:?} 缺少证据 {expected:?}：{kinds:?}"
                );
            }
        }
    }

    #[test]
    fn mode_labels_are_stable_for_evidence_text() {
        assert_eq!(ShellMode::Activated.label(), "activate 已启用");
        assert_eq!(ShellMode::ShimsOnly.label(), "仅 shims");
        assert_eq!(ShellMode::Neither.label(), "两者都没有");
        assert_eq!(ShellMode::Unknown.label(), "无法判定");
    }

    #[test]
    fn reads_the_doctor_json_shape_without_defaulting_missing_fields() {
        let doctor = serde_json::json!({
            "activated": false,
            "shims_on_path": true,
            "shell": { "name": "(unknown)" },
            "dirs": { "shims": "E:\\workspace\\Env\\Mise\\data\\shims" },
            "paths": [
                "C:\\WINDOWS\\system32",
                "E:/workspace/Env/Mise/data/shims"
            ]
        });
        let report = detect_from_doctor(&doctor);
        assert_eq!(report.mode, ShellMode::ShimsOnly);
        assert_eq!(report.shell, None);
        assert!(details(&report).contains("paths 第 2 项"));

        let minimal = serde_json::json!({});
        let report = detect_from_doctor(&minimal);
        assert_eq!(report.mode, ShellMode::Unknown);
        assert_eq!(report.shell, None);
        // 没有任何观察就别宣称「未激活」。
        assert!(!details(&report).contains("activated = false"));
    }

    #[test]
    fn empty_paths_list_is_reported_as_unverifiable_not_as_missing_shims() {
        let report = detect(facts(
            Some("pwsh"),
            Some(false),
            Some(true),
            Some(r"C:\mise\shims"),
            &[],
        ));
        assert_eq!(report.mode, ShellMode::ShimsOnly);
        assert!(details(&report).contains("没有报告 paths 列表"));
    }
}
