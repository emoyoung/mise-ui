//! 预检分类（M2-03）：把清单项与 `mise ls` 快照对照，算出「复用 / 新装 / 升级 / 需确认」。
//!
//! 边界：**只计算与展示**，不执行任何 mise 命令，也不写配置。规则见 ADR-0017。
//! 命令预览（[`PreflightItem::command`]）只是给用户看的文本，M2-04 执行前必须重新校验。
//!
//! 判定顺序（越靠前越保守）：
//! 1. 同工具 + 同版本字符串 + 同发行版，且已下载 → `reuse`；
//! 2. 同版本字符串存在但没有安装路径 → `new`（需要下载，不能算复用）；
//! 3. 该工具在本机没有任何已下载版本 → `new`；
//! 4. 核心版本相同但发行版对不上（发行版不同，或清单项没有发行版信息）→ `verify`，
//!    绝不会标成复用；
//! 5. 目标版本低于已装最高版本 → `verify`（版本回退需要用户确认）；
//! 6. 其余「已有旧版本、目标不同」 → `upgrade`；
//! 7. 未指定版本（交给 mise 解析 latest）时无法离线判断 → 有已装版本则 `verify`，否则 `new`。

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

use crate::basket::{Basket, BasketItem, Scope};
use crate::edition;
use crate::model::{ToolInstall, ToolVersion};

/// 预检结论。
///
/// `Verify` 是刻意保留的第四种状态：发行版不符、版本回退、未指定版本都属于「离线无法给出
/// 确定答案」，必须让用户确认，而不是塞进 `new`/`upgrade` 里假装确定（ADR-0017）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PreflightKind {
    Reuse,
    New,
    Upgrade,
    Verify,
}

/// 判定理由：前端据此组织中文说明，核心层不承担文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PreflightReason {
    /// 同工具、同版本、同发行版，且已下载。
    AlreadyInstalled,
    /// 该工具在本机没有任何已下载版本。
    ToolNotInstalled,
    /// 版本记录存在但没有安装路径（配置里请求过、尚未下载）。
    PresentButNotDownloaded,
    /// 同工具已有其他版本，目标版本更高或无法比较。
    OtherVersionInstalled,
    /// 目标版本低于已安装的最高版本。
    VersionRegression,
    /// 核心版本相同但发行版不同。
    EditionDiffers,
    /// 清单项没有发行版信息，而本机同核心版本装了某个发行版：无法映射，不得判为复用。
    EditionUnknown,
    /// 清单项没有指定版本，由 mise 解析 latest，无法离线判断。
    VersionUnspecified,
    /// 清单项写的是版本线请求（如 `24`、`3.9`、`temurin-25`），具体版本由 mise 在线解析。
    VersionLine,
}

impl PreflightReason {
    /// 稳定短码，用于日志与错误信息；与 JSON 序列化名一致，改名时两处一起改。
    pub fn code(&self) -> &'static str {
        match self {
            PreflightReason::AlreadyInstalled => "alreadyInstalled",
            PreflightReason::ToolNotInstalled => "toolNotInstalled",
            PreflightReason::PresentButNotDownloaded => "presentButNotDownloaded",
            PreflightReason::OtherVersionInstalled => "otherVersionInstalled",
            PreflightReason::VersionRegression => "versionRegression",
            PreflightReason::EditionDiffers => "editionDiffers",
            PreflightReason::EditionUnknown => "editionUnknown",
            PreflightReason::VersionUnspecified => "versionUnspecified",
            PreflightReason::VersionLine => "versionLine",
        }
    }
}

/// 单个清单项的预检结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightItem {
    pub tool: String,
    /// `None` 表示未指定版本（交给 mise 解析 latest）。
    pub version: Option<String>,
    pub edition: Option<String>,
    pub scope: Scope,
    pub kind: PreflightKind,
    pub reason: PreflightReason,
    /// 同工具已下载的版本（新到旧），用于解释判定与展示现场状态。
    pub installed_versions: Vec<String>,
    /// 与判定直接相关的已装版本：复用即该版本；升级是最高已装版本；发行版不符是同核心版本。
    pub related_version: Option<String>,
    /// 供界面展示的命令文本，**不执行**；执行前的再次校验属于 M2-04。
    pub command: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightSummary {
    pub total: usize,
    pub reuse: usize,
    pub new: usize,
    pub upgrade: usize,
    pub verify: usize,
    /// 会写入全局配置的项数（`scope = global`）。仅安装不写配置。
    pub config_writes: usize,
}

impl PreflightSummary {
    /// 需要下载的项数：新装 + 升级。`verify` 不计入，因为结果取决于用户确认。
    pub fn downloads(&self) -> usize {
        self.new + self.upgrade
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightReport {
    pub items: Vec<PreflightItem>,
    pub summary: PreflightSummary,
}

/// 对整张清单做预检。保持清单原有顺序，便于界面逐项对应。
pub fn classify(basket: &Basket, tools: &[ToolInstall]) -> PreflightReport {
    let items: Vec<PreflightItem> = basket
        .items
        .iter()
        .map(|item| classify_item(item, tools))
        .collect();

    let mut summary = PreflightSummary {
        total: items.len(),
        ..PreflightSummary::default()
    };
    for item in &items {
        match item.kind {
            PreflightKind::Reuse => summary.reuse += 1,
            PreflightKind::New => summary.new += 1,
            PreflightKind::Upgrade => summary.upgrade += 1,
            PreflightKind::Verify => summary.verify += 1,
        }
        if item.scope == Scope::Global {
            summary.config_writes += 1;
        }
    }

    PreflightReport { items, summary }
}

fn classify_item(item: &BasketItem, tools: &[ToolInstall]) -> PreflightItem {
    let tool = item.tool.trim().to_string();
    let desired_version = trimmed(item.version.as_deref());
    let desired_edition = trimmed(item.edition.as_deref());

    // 同工具的所有版本记录（含未下载的），以及其中真正已下载的。
    let versions: Vec<&ToolVersion> = tools
        .iter()
        .filter(|entry| entry.name.eq_ignore_ascii_case(&tool))
        .flat_map(|entry| entry.versions.iter())
        .collect();
    let mut downloaded: Vec<&ToolVersion> = versions
        .iter()
        .copied()
        .filter(|entry| is_downloaded(entry))
        .collect();
    sort_versions_desc(&mut downloaded);
    let installed_versions: Vec<String> = downloaded
        .iter()
        .map(|entry| entry.version.clone())
        .collect();

    let (kind, reason, related_version) = match desired_version {
        None => {
            if downloaded.is_empty() {
                (PreflightKind::New, PreflightReason::ToolNotInstalled, None)
            } else {
                (
                    PreflightKind::Verify,
                    PreflightReason::VersionUnspecified,
                    downloaded.first().map(|entry| entry.version.clone()),
                )
            }
        }
        Some(version) => {
            let exact = versions.iter().copied().find(|entry| {
                entry.version == version
                    && editions_equal(entry.edition.as_deref(), desired_edition)
            });

            match exact {
                Some(found) if is_downloaded(found) => (
                    PreflightKind::Reuse,
                    PreflightReason::AlreadyInstalled,
                    Some(found.version.clone()),
                ),
                Some(found) => (
                    PreflightKind::New,
                    PreflightReason::PresentButNotDownloaded,
                    Some(found.version.clone()),
                ),
                None if crate::updates::is_line_request(&tool, version) => {
                    if downloaded.is_empty() {
                        (PreflightKind::New, PreflightReason::VersionLine, None)
                    } else {
                        (
                            PreflightKind::Verify,
                            PreflightReason::VersionLine,
                            downloaded.first().map(|entry| entry.version.clone()),
                        )
                    }
                }
                None if downloaded.is_empty() => {
                    (PreflightKind::New, PreflightReason::ToolNotInstalled, None)
                }
                None => match same_core_conflict(&downloaded, version, desired_edition) {
                    Some((conflict, conflict_reason)) => (
                        PreflightKind::Verify,
                        conflict_reason,
                        Some(conflict.version.clone()),
                    ),
                    None => {
                        let newest = downloaded
                            .first()
                            .map(|entry| entry.version.clone())
                            .unwrap_or_default();
                        match compare_core(version, &newest) {
                            Some(Ordering::Less) => (
                                PreflightKind::Verify,
                                PreflightReason::VersionRegression,
                                Some(newest),
                            ),
                            _ => (
                                PreflightKind::Upgrade,
                                PreflightReason::OtherVersionInstalled,
                                Some(newest),
                            ),
                        }
                    }
                },
            }
        }
    };

    PreflightItem {
        command: command_for(item),
        tool,
        version: desired_version.map(str::to_string),
        edition: desired_edition.map(str::to_string),
        scope: item.scope,
        kind,
        reason,
        installed_versions,
        related_version,
    }
}

/// 已下载 = mise 报出了安装路径。配置里请求过但未下载的版本没有路径，
/// 不能算复用（否则用户会以为装好了）。
fn is_downloaded(entry: &ToolVersion) -> bool {
    entry
        .install_path
        .as_deref()
        .map(|path| !path.trim().is_empty())
        .unwrap_or(false)
}

fn trimmed(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|text| !text.is_empty())
}

fn editions_equal(a: Option<&str>, b: Option<&str>) -> bool {
    match (trimmed(a), trimmed(b)) {
        (None, None) => true,
        (Some(left), Some(right)) => left.eq_ignore_ascii_case(right),
        _ => false,
    }
}

/// 找「核心版本相同、发行版无法对上」的已装版本：同一版本号的不同实现会并存，
/// 既不是复用也不是升级，必须让用户确认。
///
/// 区分两种情形：清单项写明了发行版却不一致（[`PreflightReason::EditionDiffers`]），
/// 以及清单项没有发行版信息、无法映射到已装实现（[`PreflightReason::EditionUnknown`]）。
/// 后者正是 `ARCHITECTURE.md` 里「发行版不确定时不得判为 reuse」那条约束。
fn same_core_conflict<'a>(
    downloaded: &[&'a ToolVersion],
    version: &str,
    desired_edition: Option<&str>,
) -> Option<(&'a ToolVersion, PreflightReason)> {
    let core = core_numbers(version)?;
    downloaded.iter().copied().find_map(|entry| {
        if core_numbers(&entry.version).as_deref() != Some(core.as_slice()) {
            return None;
        }
        if editions_equal(entry.edition.as_deref(), desired_edition) {
            return None;
        }
        let reason = if desired_edition.is_none() {
            PreflightReason::EditionUnknown
        } else {
            PreflightReason::EditionDiffers
        };
        Some((entry, reason))
    })
}

/// 版本的数字核心：去掉发行版前缀与预发布后缀后取前导 `数字(.数字)*`。
///
/// `25.0.4+101.0.LTS` → `[25, 0, 4]`、`graalvm-community-17.0.7` → `[17, 0, 7]`、
/// `3.13.0a1` → `[3, 13, 0]`。末尾的 0 被裁掉，使 `24` 与 `24.0` 相等。
/// 无法解析时返回 `None`，调用方按「无法比较」处理，而不是猜。
fn core_numbers(version: &str) -> Option<Vec<u64>> {
    let part = edition::version_part(version);
    let core: String = part
        .chars()
        .take_while(|character| character.is_ascii_digit() || *character == '.')
        .collect();

    let mut numbers: Vec<u64> = Vec::new();
    for piece in core.split('.') {
        if piece.is_empty() {
            continue;
        }
        numbers.push(piece.parse::<u64>().ok()?);
    }
    while numbers.last() == Some(&0) {
        numbers.pop();
    }

    if numbers.is_empty() {
        None
    } else {
        Some(numbers)
    }
}

/// 只比较数字核心；预发布后缀（`rc1` / `beta.2`）与构建元数据不参与比较。
fn compare_core(left: &str, right: &str) -> Option<Ordering> {
    Some(core_numbers(left)?.cmp(&core_numbers(right)?))
}

/// 已装版本按核心版本从新到旧排列；无法比较时退化为字符串倒序（仅用于展示顺序）。
fn sort_versions_desc(versions: &mut [&ToolVersion]) {
    versions.sort_by(
        |left, right| match compare_core(&right.version, &left.version) {
            Some(order) => order.then_with(|| right.version.cmp(&left.version)),
            None => right.version.cmp(&left.version),
        },
    );
}

/// 命令预览：范围决定是 `mise use --global` 还是 `mise install`。
fn command_for(item: &BasketItem) -> String {
    let spec = spec(item);
    match item.scope {
        Scope::Global => format!("mise use --global {spec}"),
        Scope::InstallOnly => format!("mise install {spec}"),
    }
}

/// `tool@version`；发行版缺失于版本字符串时补上前缀（mise 的版本号本就带发行版前缀）。
///
/// 对外开放，供安装层拼参数复用——预检预览与真正执行的规格必须只有一处事实。
pub fn spec(item: &BasketItem) -> String {
    let tool = item.tool.trim();
    let version = trimmed(item.version.as_deref()).unwrap_or("latest");
    match trimmed(item.edition.as_deref()) {
        Some(edition) if !starts_with_edition(version, edition) => {
            format!("{tool}@{edition}-{version}")
        }
        _ => format!("{tool}@{version}"),
    }
}

fn starts_with_edition(version: &str, edition: &str) -> bool {
    let prefix = format!("{edition}-");
    version
        .get(..prefix.len())
        .map(|head| head.eq_ignore_ascii_case(&prefix))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::basket::BasketItem;

    /// 构造一条已装/未装记录；发行版按 ADR-0016 从版本前缀派生。
    fn version(text: &str, downloaded: bool) -> ToolVersion {
        ToolVersion {
            version: text.to_string(),
            edition: edition::from_version(text),
            requested_version: None,
            install_path: downloaded.then(|| format!(r"C:\mise\installs\{text}")),
            source: None,
            installed: downloaded,
            active: false,
        }
    }

    fn tool(name: &str, versions: Vec<ToolVersion>) -> ToolInstall {
        ToolInstall {
            name: name.to_string(),
            versions,
        }
    }

    fn item(tool: &str, version: Option<&str>, edition: Option<&str>, scope: Scope) -> BasketItem {
        BasketItem {
            tool: tool.to_string(),
            version: version.map(str::to_string),
            edition: edition.map(str::to_string),
            scope,
            sources: vec!["tools".to_string()],
        }
    }

    fn basket(items: Vec<BasketItem>) -> Basket {
        Basket {
            schema_version: 1,
            items,
        }
    }

    fn only(report: &PreflightReport) -> &PreflightItem {
        assert_eq!(report.items.len(), 1, "expected exactly one item");
        &report.items[0]
    }

    #[test]
    fn reuses_only_when_the_exact_version_is_downloaded() {
        let tools = vec![tool("node", vec![version("24.21.0", true)])];
        let report = classify(
            &basket(vec![item("node", Some("24.21.0"), None, Scope::Global)]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::Reuse);
        assert_eq!(entry.reason, PreflightReason::AlreadyInstalled);
        assert_eq!(entry.related_version.as_deref(), Some("24.21.0"));
        assert_eq!(entry.installed_versions, vec!["24.21.0"]);
        assert_eq!(entry.command, "mise use --global node@24.21.0");
        assert_eq!(report.summary.reuse, 1);
    }

    /// 用户配的是 `temurin-17`，清单里要的是 `temurin-17`；未下载就不能算复用。
    #[test]
    fn configured_but_not_downloaded_is_a_new_install() {
        let tools = vec![tool("java", vec![version("temurin-17.0.20+101", false)])];
        let report = classify(
            &basket(vec![item(
                "java",
                Some("temurin-17.0.20+101"),
                Some("temurin"),
                Scope::InstallOnly,
            )]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::New);
        assert_eq!(entry.reason, PreflightReason::PresentButNotDownloaded);
        assert_eq!(entry.command, "mise install java@temurin-17.0.20+101");
        assert_eq!(report.summary.new, 1);
    }

    /// 同核心版本、不同发行版：会并存两个实现，既不能复用也不能说成升级。
    #[test]
    fn never_reuses_when_the_edition_differs() {
        let tools = vec![tool(
            "java",
            vec![version("temurin-25.0.4+101.0.LTS", true)],
        )];
        let report = classify(
            &basket(vec![item(
                "java",
                Some("liberica-25.0.4+101.0.LTS"),
                Some("liberica"),
                Scope::Global,
            )]),
            &tools,
        );
        let entry = only(&report);

        assert_ne!(entry.kind, PreflightKind::Reuse);
        assert_eq!(entry.kind, PreflightKind::Verify);
        assert_eq!(entry.reason, PreflightReason::EditionDiffers);
        assert_eq!(
            entry.related_version.as_deref(),
            Some("temurin-25.0.4+101.0.LTS")
        );
    }

    #[test]
    fn upgrades_when_a_newer_version_is_requested() {
        let tools = vec![tool(
            "node",
            vec![version("24.21.0", true), version("22.5.0", true)],
        )];
        let report = classify(
            &basket(vec![item("node", Some("24.30.0"), None, Scope::Global)]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::Upgrade);
        assert_eq!(entry.reason, PreflightReason::OtherVersionInstalled);
        assert_eq!(entry.related_version.as_deref(), Some("24.21.0"));
        // 已装版本按新到旧展示。
        assert_eq!(entry.installed_versions, vec!["24.21.0", "22.5.0"]);
        assert_eq!(report.summary.upgrade, 1);
    }

    #[test]
    fn asks_for_confirmation_when_the_target_is_older() {
        let tools = vec![tool("node", vec![version("24.21.0", true)])];
        let report = classify(
            &basket(vec![item("node", Some("22.5.0"), None, Scope::Global)]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::Verify);
        assert_eq!(entry.reason, PreflightReason::VersionRegression);
        assert_eq!(entry.related_version.as_deref(), Some("24.21.0"));
        assert_eq!(report.summary.verify, 1);
    }

    #[test]
    fn a_tool_that_was_never_installed_is_new() {
        let tools = vec![tool("node", vec![version("24.21.0", true)])];
        let report = classify(
            &basket(vec![item("bun", Some("1.4.5"), None, Scope::Global)]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::New);
        assert_eq!(entry.reason, PreflightReason::ToolNotInstalled);
        assert!(entry.installed_versions.is_empty());
        assert_eq!(report.summary.new, 1);
    }

    #[test]
    fn line_request_is_verify_when_a_version_is_already_installed() {
        let tools = vec![tool("node", vec![version("24.21.0", true)])];
        let report = classify(
            &basket(vec![item("node", Some("24"), None, Scope::Global)]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::Verify);
        assert_eq!(entry.reason, PreflightReason::VersionLine);
        assert_eq!(entry.related_version.as_deref(), Some("24.21.0"));
        assert_eq!(entry.command, "mise use --global node@24");
    }

    #[test]
    fn line_request_without_any_installed_version_is_new() {
        let tools = vec![tool("node", vec![version("24.21.0", false)])];
        let report = classify(
            &basket(vec![item("node", Some("24"), None, Scope::Global)]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::New);
        assert_eq!(entry.reason, PreflightReason::VersionLine);
        assert_eq!(entry.command, "mise use --global node@24");
    }

    #[test]
    fn unspecified_version_cannot_be_classified_offline() {
        let tools = vec![tool("node", vec![version("24.21.0", true)])];
        let report = classify(
            &basket(vec![
                item("node", None, None, Scope::Global),
                item("bun", None, None, Scope::InstallOnly),
            ]),
            &tools,
        );

        let node = &report.items[0];
        assert_eq!(node.kind, PreflightKind::Verify);
        assert_eq!(node.reason, PreflightReason::VersionUnspecified);
        assert_eq!(node.command, "mise use --global node@latest");

        let bun = &report.items[1];
        assert_eq!(bun.kind, PreflightKind::New);
        assert_eq!(bun.reason, PreflightReason::ToolNotInstalled);
        assert_eq!(bun.command, "mise install bun@latest");
    }

    #[test]
    fn edition_matching_ignores_ascii_case() {
        let tools = vec![tool(
            "java",
            vec![version("temurin-25.0.4+101.0.LTS", true)],
        )];
        let report = classify(
            &basket(vec![item(
                "java",
                Some("temurin-25.0.4+101.0.LTS"),
                Some("TEMURIN"),
                Scope::Global,
            )]),
            &tools,
        );

        assert_eq!(only(&report).kind, PreflightKind::Reuse);
    }

    /// 同核心但字符串不同（预发布 / 构建号差异）会下载一个新版本，按升级处理。
    #[test]
    fn same_core_with_a_different_string_is_an_upgrade() {
        let tools = vec![tool("node", vec![version("24.21.0", true)])];
        let report = classify(
            &basket(vec![item("node", Some("24.21.0-rc1"), None, Scope::Global)]),
            &tools,
        );

        assert_eq!(only(&report).kind, PreflightKind::Upgrade);
    }

    #[test]
    fn tool_names_match_case_insensitively_and_edition_prefix_is_added_once() {
        let tools = vec![tool("java", vec![version("temurin-25.0.4+101", true)])];
        let report = classify(
            &basket(vec![
                item(
                    "Java",
                    Some("temurin-25.0.4+101"),
                    Some("temurin"),
                    Scope::Global,
                ),
                item("java", Some("26.0.1"), Some("temurin"), Scope::Global),
            ]),
            &tools,
        );

        assert_eq!(report.items[0].kind, PreflightKind::Reuse);
        assert_eq!(report.items[1].kind, PreflightKind::Upgrade);
        // 版本字符串已带发行版前缀时不重复拼接；缺前缀时才补。
        assert_eq!(
            report.items[0].command,
            "mise use --global Java@temurin-25.0.4+101"
        );
        assert_eq!(
            report.items[1].command,
            "mise use --global java@temurin-26.0.1"
        );
    }

    /// 清单项没写发行版，而本机同版本装的是某个实现：不确定就不许说「复用」。
    #[test]
    fn missing_edition_is_never_treated_as_reuse() {
        let tools = vec![tool("java", vec![version("temurin-25.0.4+101", true)])];
        let report = classify(
            &basket(vec![item(
                "java",
                Some("temurin-25.0.4+101"),
                None,
                Scope::Global,
            )]),
            &tools,
        );
        let entry = only(&report);

        assert_eq!(entry.kind, PreflightKind::Verify);
        assert_eq!(entry.reason, PreflightReason::EditionUnknown);
        assert_eq!(entry.related_version.as_deref(), Some("temurin-25.0.4+101"));
    }

    #[test]
    fn summary_counts_kinds_and_config_writes() {
        let tools = vec![tool(
            "node",
            vec![version("24.21.0", true), version("22.5.0", false)],
        )];
        let report = classify(
            &basket(vec![
                item("node", Some("24.21.0"), None, Scope::Global),
                item("node", Some("22.5.0"), None, Scope::InstallOnly),
                item("node", Some("24.30.0"), None, Scope::Global),
                item("bun", Some("1.4.5"), None, Scope::InstallOnly),
            ]),
            &tools,
        );

        assert_eq!(
            report.summary,
            PreflightSummary {
                total: 4,
                reuse: 1,
                new: 2,
                upgrade: 1,
                verify: 0,
                config_writes: 2,
            }
        );
        assert_eq!(report.summary.downloads(), 3);
    }
}
