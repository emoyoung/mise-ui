//! 安装方式检测（M4-01）：回答「mise 是怎么装进来的」，并给出每条结论的证据。
//!
//! 边界（ADR-0006 / ADR-0022）：
//! - **只读**：只读可执行文件路径与 `mise doctor --json`，**不**调用 `winget` / `scoop` /
//!   `brew`，不联网，不写任何文件；
//! - **保守**：证据不足或互相矛盾时给 `unknown`，绝不猜一条更新命令；
//! - **可解释**：证据分三类——路径命中包管理器目录、doctor 的安装方式字段、自更新可用性，
//!   每条单独成立，用户能自己复核，而不是接受一个黑箱结论。
//!
//! 判定顺序：
//! 1. 路径命中包管理器目录（WinGet / Scoop / Homebrew）→ 该包管理器；
//! 2. doctor 报告了安装方式字段（mise 2026.12.4 没有该字段，见 [`detect_current`]）→ 采用它；
//! 3. 没有任何包管理器证据且 `self_update_available = true` → `standalone`；
//! 4. 其余（含两个包管理器目录同时命中、包管理器路径与自更新可用矛盾）→ `unknown`。
//!
//! 不用「有 `self-update` 子命令」推断可以自更新，也不用「不能自更新」推断是包管理器安装：
//! 两者都只是间接证据，单独不足以定案。

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

use crate::model::InstallMethod;
use crate::Error;

/// 安装方式。与 [`InstallMethod`] 同义，但这里的名字用于「检测结果」语境，
/// 并额外带上证据链（见 [`InstallMethodReport`]）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallMethodKind {
    Winget,
    Scoop,
    Homebrew,
    Standalone,
    Unknown,
}

impl InstallMethodKind {
    /// 证据文案里使用的名字；界面标签仍由前端 `viewModel.ts` 决定。
    pub fn label(self) -> &'static str {
        match self {
            InstallMethodKind::Winget => "WinGet",
            InstallMethodKind::Scoop => "Scoop",
            InstallMethodKind::Homebrew => "Homebrew",
            InstallMethodKind::Standalone => "独立安装",
            InstallMethodKind::Unknown => "不确定",
        }
    }

    /// 转成 `MiseInfo.install_method` 使用的共享枚举，保证两处结论不会分叉。
    pub fn as_install_method(self) -> InstallMethod {
        match self {
            InstallMethodKind::Winget => InstallMethod::Winget,
            InstallMethodKind::Scoop => InstallMethod::Scoop,
            InstallMethodKind::Homebrew => InstallMethod::Homebrew,
            InstallMethodKind::Standalone => InstallMethod::Standalone,
            InstallMethodKind::Unknown => InstallMethod::Unknown,
        }
    }
}

/// 证据来源。三类各自可解释，界面按此分组。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EvidenceKind {
    /// 可执行文件路径命中了（或没有命中）包管理器目录。
    Path,
    /// `mise doctor --json` 的安装方式字段（当前 mise 版本通常没有）。
    Doctor,
    /// `doctor.self_update_available`。
    SelfUpdate,
}

/// 一条证据：来源 + 观察到的具体事实。
///
/// `detail` 只陈述观察到什么（路径、doctor 原始值、布尔值），不给更新建议；
/// 「该方式该怎么更新」属于界面文案（`viewModel.ts`）与 M4-03。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub kind: EvidenceKind,
    pub detail: String,
}

impl Evidence {
    fn new(kind: EvidenceKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

/// 检测结果：结论 + 证据链。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallMethodReport {
    pub kind: InstallMethodKind,
    /// 顺序固定：路径 → doctor → 自更新 → （如有）冲突说明。
    pub evidence: Vec<Evidence>,
}

/// WinGet 的包目录与链接目录（`%LOCALAPPDATA%\Microsoft\WinGet\{Packages,Links}`）。
const WINGET_MARKERS: &[&str] = &["/winget/"];
/// Scoop 的 apps / shims 目录（`~\scoop\{apps,shims}`，可自定义根目录）。
const SCOOP_MARKERS: &[&str] = &["/scoop/"];
/// Homebrew：Apple Silicon 前缀、Intel 前缀的 Cellar、Linuxbrew。
const HOMEBREW_MARKERS: &[&str] = &["/homebrew/", "/cellar/", "/linuxbrew/"];
/// mise 官方安装器的默认落点。**只是辅助证据**：`~/.local/bin/mise` 也可能是手工复制的。
const OFFICIAL_MARKERS: &[&str] = &["/.local/bin/", "/appdata/local/mise/bin/"];

/// 纯函数检测：输入只有三样东西，因此可以完全离线单测。
///
/// - `binary_path`：实际执行的那个 mise（Windows 反斜杠与大小写都要能识别）；
/// - `doctor_method`：`mise doctor --json` 里的安装方式字段，没有就传 `None`；
/// - `self_update_available`：`doctor.self_update_available`。
pub fn detect(
    binary_path: &str,
    doctor_method: Option<&str>,
    self_update_available: bool,
) -> InstallMethodReport {
    let normalized = normalize(binary_path);
    let mut evidence = Vec::new();

    // 1) 路径：命中了哪些包管理器目录。
    let mut managers: Vec<InstallMethodKind> = Vec::new();
    for (kind, markers) in [
        (InstallMethodKind::Winget, WINGET_MARKERS),
        (InstallMethodKind::Scoop, SCOOP_MARKERS),
        (InstallMethodKind::Homebrew, HOMEBREW_MARKERS),
    ] {
        if markers.iter().any(|marker| normalized.contains(marker)) {
            managers.push(kind);
            evidence.push(Evidence::new(
                EvidenceKind::Path,
                format!("可执行文件位于 {} 的安装目录：{binary_path}", kind.label()),
            ));
        }
    }
    if managers.is_empty() {
        if OFFICIAL_MARKERS
            .iter()
            .any(|marker| normalized.contains(marker))
        {
            evidence.push(Evidence::new(
                EvidenceKind::Path,
                format!("可执行文件位于 mise 官方安装器的默认目录（不能单独证明是独立安装）：{binary_path}"),
            ));
        } else {
            evidence.push(Evidence::new(
                EvidenceKind::Path,
                format!("可执行文件不在已知的包管理器或官方安装目录：{binary_path}"),
            ));
        }
    }

    // 2) doctor 的安装方式字段。
    let doctor_kind = doctor_method.and_then(parse_doctor_method);
    match (doctor_method, doctor_kind) {
        (Some(raw), Some(kind)) => evidence.push(Evidence::new(
            EvidenceKind::Doctor,
            format!("doctor 报告安装方式 {raw}（识别为 {}）", kind.label()),
        )),
        (Some(raw), None) => evidence.push(Evidence::new(
            EvidenceKind::Doctor,
            format!("doctor 报告了安装方式 {raw}，但无法识别，不作为结论依据"),
        )),
        (None, _) => evidence.push(Evidence::new(
            EvidenceKind::Doctor,
            "doctor 没有安装方式字段（mise 2026.12.4 的 doctor --json 不含该字段）",
        )),
    }

    // 3) 自更新可用性。
    if self_update_available {
        evidence.push(Evidence::new(
            EvidenceKind::SelfUpdate,
            "self_update_available = true：mise 允许自更新",
        ));
    } else {
        evidence.push(Evidence::new(
            EvidenceKind::SelfUpdate,
            "self_update_available = false：mise 不能自更新，但这不能证明它由包管理器安装",
        ));
    }

    // 4) 结论：候选只有一个才定案。
    let mut candidates = managers;
    if let Some(kind) = doctor_kind {
        if !candidates.contains(&kind) {
            candidates.push(kind);
        }
    }

    let kind = if candidates.len() > 1 {
        let names = candidates
            .iter()
            .map(|kind| kind.label())
            .collect::<Vec<_>>()
            .join("、");
        evidence.push(Evidence::new(
            EvidenceKind::Path,
            format!("证据冲突：路径与 doctor 给出 {names} 多个候选，无法判定"),
        ));
        InstallMethodKind::Unknown
    } else if let Some(&candidate) = candidates.first() {
        if self_update_available {
            evidence.push(Evidence::new(
                EvidenceKind::SelfUpdate,
                format!(
                    "证据冲突：路径或 doctor 指向 {}，但 self_update_available = true，两者矛盾",
                    candidate.label()
                ),
            ));
            InstallMethodKind::Unknown
        } else {
            candidate
        }
    } else if self_update_available {
        InstallMethodKind::Standalone
    } else {
        InstallMethodKind::Unknown
    };

    InstallMethodReport { kind, evidence }
}

/// 读取真实环境：定位 mise、跑一次 `mise doctor --json`，再交给 [`detect`]。
///
/// 每次调用都会起一个 mise 进程（本机约 0.4s）。只读，可以随时重跑；
/// 不做缓存，避免「装完之后界面还显示旧结论」。
pub fn detect_current() -> Result<InstallMethodReport, Error> {
    let binary = crate::binary::resolve_binary()?;
    let text = crate::binary::run_json(&binary, &["doctor", "--json"])?;
    let doctor: Value = serde_json::from_str(&text).map_err(|error| Error::Json {
        context: "mise doctor --json".to_string(),
        message: error.to_string(),
    })?;

    Ok(detect(
        &resolved_binary_path(&binary),
        doctor_install_method(&doctor),
        doctor
            .pointer("/self_update_available")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    ))
}

/// 解析符号链接后的真实可执行文件路径，用于安装方式判定。
///
/// Intel 版 Homebrew 把 mise 链接到 `/usr/local/bin/mise`，该路径本身不含任何
/// Homebrew 标记；链到 Cellar 的实际路径（`/usr/local/Cellar/mise/…/bin/mise`）
/// 才能命中。解析失败（路径不存在、无权限）时保留原路径，不改变纯函数结论。
pub(crate) fn resolved_binary_path(binary: &Path) -> String {
    std::fs::canonicalize(binary)
        .unwrap_or_else(|_| binary.to_path_buf())
        .display()
        .to_string()
}

/// doctor 里的安装方式字段。mise 2026.12.4 实测没有该字段（`doctor --json` 的顶层键
/// 不含任何 install 相关项），这里只认一个约定名 `/install_method`：
/// 有就用，没有就 `None`，**不**去翻别的字段猜。
pub fn doctor_install_method(doctor: &Value) -> Option<&str> {
    doctor.pointer("/install_method").and_then(Value::as_str)
}

/// 统一成小写 + 正斜杠，Windows 反斜杠与大小写都不影响命中。
fn normalize(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}

fn parse_doctor_method(raw: &str) -> Option<InstallMethodKind> {
    let value = raw.trim().to_lowercase();
    if value.is_empty() {
        return None;
    }
    if value.contains("winget") {
        Some(InstallMethodKind::Winget)
    } else if value.contains("scoop") {
        Some(InstallMethodKind::Scoop)
    } else if value.contains("brew") {
        Some(InstallMethodKind::Homebrew)
    } else if value.contains("standalone")
        || value.contains("self-update")
        || value.contains("self_update")
    {
        Some(InstallMethodKind::Standalone)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(report: &InstallMethodReport) -> Vec<EvidenceKind> {
        report.evidence.iter().map(|item| item.kind).collect()
    }

    fn details(report: &InstallMethodReport) -> String {
        report
            .evidence
            .iter()
            .map(|item| item.detail.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    }

    #[test]
    fn detects_winget_from_the_packages_directory() {
        let report = detect(
            r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Packages\jdx.mise_Microsoft.Winget.Source_8wekyb3d8bbwe\mise.exe",
            None,
            false,
        );
        assert_eq!(report.kind, InstallMethodKind::Winget);
        assert!(details(&report).contains("WinGet"));
    }

    #[test]
    fn detects_winget_from_the_links_directory() {
        let report = detect(
            r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Links\mise.exe",
            None,
            false,
        );
        assert_eq!(report.kind, InstallMethodKind::Winget);
    }

    #[test]
    fn detects_scoop_from_apps_and_shims() {
        for path in [
            r"C:\Users\dev\scoop\apps\mise\current\bin\mise.exe",
            r"C:\Users\dev\scoop\shims\mise.exe",
        ] {
            let report = detect(path, None, false);
            assert_eq!(report.kind, InstallMethodKind::Scoop, "path: {path}");
        }
    }

    #[test]
    fn detects_homebrew_from_apple_silicon_intel_and_linux_prefixes() {
        for path in [
            "/opt/homebrew/bin/mise",
            "/usr/local/Cellar/mise/2026.12.4/bin/mise",
            "/home/linuxbrew/.linuxbrew/bin/mise",
        ] {
            let report = detect(path, None, false);
            assert_eq!(report.kind, InstallMethodKind::Homebrew, "path: {path}");
        }
    }

    /// Intel 版 Homebrew：`/usr/local/bin/mise` 是符号链接，判定前要先解析到 Cellar。
    #[cfg(unix)]
    #[test]
    fn resolves_homebrew_bin_symlink_before_classifying() {
        use std::os::unix::fs::symlink;

        let root =
            std::env::temp_dir().join(format!("mise-ui-homebrew-symlink-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let cellar_bin = root
            .join("Cellar")
            .join("mise")
            .join("2026.12.4")
            .join("bin");
        std::fs::create_dir_all(&cellar_bin).unwrap();
        let real = cellar_bin.join("mise");
        std::fs::write(&real, b"stub").unwrap();
        let link_dir = root.join("bin");
        std::fs::create_dir_all(&link_dir).unwrap();
        let link = link_dir.join("mise");
        symlink(&real, &link).unwrap();

        // 只看链接路径认不出 Homebrew；解析后命中 /Cellar/。
        assert_eq!(
            detect(&link.display().to_string(), None, false).kind,
            InstallMethodKind::Unknown
        );
        let resolved = resolved_binary_path(&link);
        assert_eq!(
            detect(&resolved, None, false).kind,
            InstallMethodKind::Homebrew
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn unresolved_binary_path_keeps_original_text() {
        let missing = "/definitely/missing/mise";
        assert_eq!(resolved_binary_path(Path::new(missing)), missing);
    }

    #[test]
    fn standalone_when_self_update_is_available_and_no_manager_path() {
        let report = detect(r"C:\Users\dev\AppData\Local\mise\bin\mise.exe", None, true);
        assert_eq!(report.kind, InstallMethodKind::Standalone);
        // 官方目录只是辅助证据，结论必须由 self_update_available 支撑。
        assert!(details(&report).contains("不能单独证明"));
        assert!(details(&report).contains("self_update_available = true"));
    }

    #[test]
    fn unknown_when_evidence_is_insufficient() {
        let report = detect(r"C:\tools\mise.exe", None, false);
        assert_eq!(report.kind, InstallMethodKind::Unknown);
        // 三类证据都要在场，用户才能自己看出「为什么定不了」。
        let kinds = kinds(&report);
        assert!(kinds.contains(&EvidenceKind::Path));
        assert!(kinds.contains(&EvidenceKind::Doctor));
        assert!(kinds.contains(&EvidenceKind::SelfUpdate));
        assert!(details(&report).contains("doctor 没有安装方式字段"));
    }

    #[test]
    fn conflicting_manager_paths_downgrade_to_unknown() {
        // 同一个路径里同时出现 WinGet 与 Scoop 目录：只能说明我们认错了，不能二选一。
        let report = detect(r"C:\scoop\apps\winget\mise.exe", None, false);
        assert_eq!(report.kind, InstallMethodKind::Unknown);
        assert!(details(&report).contains("证据冲突"));
    }

    #[test]
    fn package_manager_path_with_self_update_downgrades_to_unknown() {
        let report = detect(
            r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Packages\jdx.mise\mise.exe",
            None,
            true,
        );
        assert_eq!(report.kind, InstallMethodKind::Unknown);
        assert!(details(&report).contains("两者矛盾"));
    }

    #[test]
    fn doctor_field_decides_when_the_path_has_no_marker() {
        let report = detect("/usr/local/bin/mise", Some("scoop"), false);
        assert_eq!(report.kind, InstallMethodKind::Scoop);
        assert!(details(&report).contains("doctor 报告安装方式 scoop"));
    }

    #[test]
    fn doctor_field_that_contradicts_the_path_downgrades_to_unknown() {
        let report = detect(
            r"C:\Users\dev\scoop\apps\mise\current\bin\mise.exe",
            Some("homebrew"),
            false,
        );
        assert_eq!(report.kind, InstallMethodKind::Unknown);
        assert!(details(&report).contains("证据冲突"));
    }

    #[test]
    fn unrecognized_doctor_value_is_reported_not_guessed() {
        let report = detect("/usr/local/bin/mise", Some("mystery-installer"), false);
        assert_eq!(report.kind, InstallMethodKind::Unknown);
        assert!(details(&report).contains("mystery-installer"));
        assert!(details(&report).contains("无法识别"));
    }

    #[test]
    fn doctor_field_alone_never_overrides_a_contradicting_self_update_flag() {
        let report = detect("/usr/local/bin/mise", Some("winget"), true);
        assert_eq!(report.kind, InstallMethodKind::Unknown);
    }

    #[test]
    fn windows_backslashes_and_case_are_normalized() {
        let report = detect(
            r"C:\USERS\DEV\AppData\LOCAL\Microsoft\WINGET\Packages\jdx.mise\mise.EXE",
            None,
            false,
        );
        assert_eq!(report.kind, InstallMethodKind::Winget);

        let homebrew = detect("/OPT/HomeBrew/bin/mise", None, false);
        assert_eq!(homebrew.kind, InstallMethodKind::Homebrew);

        let scoop = detect(r"D:\TOOLS\Scoop\shims\mise.exe", None, false);
        assert_eq!(scoop.kind, InstallMethodKind::Scoop);
    }

    #[test]
    fn every_report_carries_all_three_evidence_kinds() {
        for (path, doctor, self_update) in [
            (r"C:\tools\mise.exe", None, false),
            ("/opt/homebrew/bin/mise", None, false),
            ("/home/dev/.local/bin/mise", None, true),
            ("/usr/local/bin/mise", Some("standalone"), true),
        ] {
            let report = detect(path, doctor, self_update);
            let kinds = kinds(&report);
            for expected in [
                EvidenceKind::Path,
                EvidenceKind::Doctor,
                EvidenceKind::SelfUpdate,
            ] {
                assert!(
                    kinds.contains(&expected),
                    "{path} 缺少证据 {expected:?}：{kinds:?}"
                );
            }
        }
    }

    #[test]
    fn kind_maps_to_the_shared_install_method() {
        assert_eq!(
            InstallMethodKind::Winget.as_install_method(),
            InstallMethod::Winget
        );
        assert_eq!(
            InstallMethodKind::Unknown.as_install_method(),
            InstallMethod::Unknown
        );
        assert_eq!(InstallMethodKind::Standalone.label(), "独立安装");
    }

    #[test]
    fn doctor_install_method_only_reads_the_agreed_field() {
        assert_eq!(
            doctor_install_method(&serde_json::json!({ "install_method": "scoop" })),
            Some("scoop")
        );
        assert_eq!(
            doctor_install_method(&serde_json::json!({ "installer": "scoop" })),
            None
        );
        assert_eq!(
            doctor_install_method(&serde_json::json!({ "install_method": 3 })),
            None
        );
    }
}
