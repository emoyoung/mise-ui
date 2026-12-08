//! 项目扫描（M5-01）：识别项目根的 `mise.toml` / `.tool-versions`，把「项目请求」与
//! 「当前激活」对照成差异。
//!
//! 边界（ADR-0007 / ADR-0013 / ADR-0023）：
//! - **完全只读**：只 `read_to_string`，不写文件、不调用任何 mise 子命令、不联网；
//! - 快照由命令层传入（与预检同样的做法，ADR-0017），核心层不自己去跑 `mise ls`；
//! - 不 eval 配置里的表达式：只认「工具名 = 版本字符串」与内联表里的 `version` 字符串，
//!   其余形式**如实标成 unknown 并保留原值**，不丢弃、也不猜；
//! - 命令预览只是给用户复制的文本（`mise use <spec>`），本模块不执行它。
//!
//! 优先级：同一目录下两个文件都存在时，`mise.toml` 优先于 `.tool-versions`（mise 自身的
//! 配置优先级；两者都列出时以 `mise.toml` 为准，`.tool-versions` 只补充未出现的工具）。

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::edition;
use crate::model::{ToolInstall, ToolVersion};
use crate::Error;

pub const MISE_TOML: &str = "mise.toml";
pub const TOOL_VERSIONS: &str = ".tool-versions";

/// 向上查找项目根的深度上限：避免从很深的目录一路扫到盘根。
pub const MAX_ROOT_DEPTH: usize = 16;

/// 请求来自哪个文件。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectSourceKind {
    MiseToml,
    ToolVersions,
}

impl ProjectSourceKind {
    pub fn file_name(self) -> &'static str {
        match self {
            ProjectSourceKind::MiseToml => MISE_TOML,
            ProjectSourceKind::ToolVersions => TOOL_VERSIONS,
        }
    }
}

/// 是否能从配置里读出一个确定的版本字符串。
///
/// `unknown` 不是「没有要求版本」，而是「原值不是可读的版本字符串」——
/// 这种项必须展示原值并解释，不能静默丢弃（否则用户以为项目没有这个工具）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectRequestState {
    Known,
    Unknown,
}

/// 项目里的一条工具请求。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRequest {
    pub tool: String,
    /// 可读出的版本字符串；`None` 表示原值无法解析（见 `note`）。
    pub version: Option<String>,
    /// 原样保留的配置行，便于界面如实展示「项目到底写了什么」。
    pub raw: String,
    pub source: ProjectSourceKind,
    pub state: ProjectRequestState,
    /// `unknown` 的原因；`known` 时为 `None`。
    pub note: Option<String>,
}

/// 扫描到的配置文件。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
    pub path: String,
    pub kind: ProjectSourceKind,
}

/// 一次解析的结果：根目录 + 来源文件 + 逐项请求。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectConfig {
    pub root: String,
    pub files: Vec<ProjectFile>,
    pub requests: Vec<ProjectRequest>,
}

/// 「项目请求 vs 当前激活」的四态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectDiffState {
    /// 该版本已安装且处于激活状态。
    Satisfied,
    /// 有安装记录，但版本或激活状态对不上。
    Mismatch,
    /// 本机没有该工具（或只有配置记录、未下载）。
    Missing,
    /// 离线无法判断：版本值不可解析、别名、发行版对不上。
    Unknown,
}

/// 判定理由：前端据此组织中文说明，核心层不承担文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectDiffReason {
    /// 请求的版本就是当前激活的版本。
    ActiveVersionMatches,
    /// 已安装其它版本，且该工具当前激活的是别的版本。
    OtherVersionActive,
    /// 版本已存在但没有激活（可能是仅安装，或未在当前目录解析）。
    NotActivated,
    /// 本机没有任何该工具的记录。
    NotInstalled,
    /// 配置里写过该版本，但没有下载到本机。
    NotDownloaded,
    /// 版本号相同但发行版不同（或请求没写发行版）：不确定，绝不判为已满足。
    EditionDiffers,
    /// 配置值不是可读的版本字符串（数组、布尔、无 version 的内联表等）。
    UnsupportedValue,
    /// 版本是别名（`latest` / `lts` / `system` 等），离线无法判定。
    VersionAlias,
}

impl ProjectDiffReason {
    /// 稳定短码，用于日志与验收脚本；与 JSON 序列化名一致。
    pub fn code(self) -> &'static str {
        match self {
            ProjectDiffReason::ActiveVersionMatches => "activeVersionMatches",
            ProjectDiffReason::OtherVersionActive => "otherVersionActive",
            ProjectDiffReason::NotActivated => "notActivated",
            ProjectDiffReason::NotInstalled => "notInstalled",
            ProjectDiffReason::NotDownloaded => "notDownloaded",
            ProjectDiffReason::EditionDiffers => "editionDiffers",
            ProjectDiffReason::UnsupportedValue => "unsupportedValue",
            ProjectDiffReason::VersionAlias => "versionAlias",
        }
    }
}

/// 单条请求的差异结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDiff {
    pub tool: String,
    /// 项目请求的版本字符串；`None` 表示原值不可解析。
    pub requested_version: Option<String>,
    /// 原样保留的配置行。
    pub request_raw: String,
    pub source: ProjectSourceKind,
    /// 该工具当前激活的版本（多个并行激活时取第一个）。
    pub active_version: Option<String>,
    /// 本机已下载的该工具版本，按 mise 返回顺序。
    pub installed_versions: Vec<String>,
    pub state: ProjectDiffState,
    pub reason: ProjectDiffReason,
    /// 供界面复制的命令（`mise use <tool>@<version>`），**不执行**；版本不可解析时为 `None`。
    pub command: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub total: usize,
    pub satisfied: usize,
    pub mismatch: usize,
    pub missing: usize,
    pub unknown: usize,
}

impl ProjectSummary {
    /// 需要用户处理（差异 / 缺失）的项数；`unknown` 单独计数，不混进「必须处理」。
    pub fn needs_action(self) -> usize {
        self.mismatch + self.missing
    }
}

/// 一次完整扫描的结果，直接交给界面。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectScan {
    pub root: String,
    pub files: Vec<ProjectFile>,
    pub requests: Vec<ProjectRequest>,
    pub diffs: Vec<ProjectDiff>,
    pub summary: ProjectSummary,
}

/// 从给定目录向上查找项目根：遇到第一个含 `mise.toml` 或 `.tool-versions` 的目录即停。
///
/// 传入文件路径时从它的父目录开始；最多向上 `MAX_ROOT_DEPTH` 层，避免扫到盘根。
pub fn find_project_root(start: &Path) -> Option<PathBuf> {
    let absolute = if start.is_absolute() {
        start.to_path_buf()
    } else {
        std::env::current_dir().ok()?.join(start)
    };
    let mut current = if absolute.is_file() {
        absolute.parent()?.to_path_buf()
    } else {
        absolute
    };

    for _ in 0..MAX_ROOT_DEPTH {
        if has_project_config(&current) {
            return Some(current);
        }
        match current.parent() {
            Some(parent) => current = parent.to_path_buf(),
            None => break,
        }
    }
    None
}

fn has_project_config(dir: &Path) -> bool {
    dir.join(MISE_TOML).is_file() || dir.join(TOOL_VERSIONS).is_file()
}

/// 解析给定目录下的项目配置。目录里两个文件都没有时返回 `InvalidArgument`，不猜根。
pub fn read_project_config(root: &Path) -> Result<ProjectConfig, Error> {
    if !root.is_dir() {
        return Err(Error::InvalidArgument {
            message: format!("{} 不是一个目录", root.display()),
        });
    }

    let mut files: Vec<ProjectFile> = Vec::new();
    let mut from_toml: Vec<ProjectRequest> = Vec::new();
    let mut from_versions: Vec<ProjectRequest> = Vec::new();

    let mise_path = root.join(MISE_TOML);
    if mise_path.is_file() {
        let text = read_text(&mise_path)?;
        from_toml = parse_mise_toml(&text);
        files.push(ProjectFile {
            path: mise_path.display().to_string(),
            kind: ProjectSourceKind::MiseToml,
        });
    }

    let versions_path = root.join(TOOL_VERSIONS);
    if versions_path.is_file() {
        let text = read_text(&versions_path)?;
        from_versions = parse_tool_versions(&text);
        files.push(ProjectFile {
            path: versions_path.display().to_string(),
            kind: ProjectSourceKind::ToolVersions,
        });
    }

    if files.is_empty() {
        return Err(Error::InvalidArgument {
            message: format!(
                "{} 下既没有 {MISE_TOML} 也没有 {TOOL_VERSIONS}",
                root.display()
            ),
        });
    }

    Ok(ProjectConfig {
        root: root.display().to_string(),
        files,
        requests: merge_requests(from_toml, from_versions),
    })
}

/// 扫描入口：找到根 → 解析 → 与传入的 `mise ls` 快照对照。找不到配置时返回 `None`。
pub fn scan(start: &Path, installed: &[ToolInstall]) -> Result<Option<ProjectScan>, Error> {
    let Some(root) = find_project_root(start) else {
        return Ok(None);
    };
    let config = read_project_config(&root)?;
    let diffs = diff_project(&config, installed);
    let summary = summarize(&diffs);
    Ok(Some(ProjectScan {
        root: config.root,
        files: config.files,
        requests: config.requests,
        diffs,
        summary,
    }))
}

/// 把项目请求与 `mise ls` 快照对照成四态差异。纯函数，不读文件。
pub fn diff_project(project: &ProjectConfig, installed: &[ToolInstall]) -> Vec<ProjectDiff> {
    project
        .requests
        .iter()
        .map(|request| diff_one(request, installed))
        .collect()
}

fn diff_one(request: &ProjectRequest, installed: &[ToolInstall]) -> ProjectDiff {
    let versions = versions_of(&request.tool, installed);
    let downloaded: Vec<&ToolVersion> = versions
        .iter()
        .copied()
        .filter(|entry| is_downloaded(entry))
        .collect();
    let active: Vec<&ToolVersion> = downloaded
        .iter()
        .copied()
        .filter(|entry| entry.active)
        .collect();
    let active_version = active.first().map(|entry| entry.version.clone());
    let installed_versions: Vec<String> = downloaded
        .iter()
        .map(|entry| entry.version.clone())
        .collect();

    let requested = request
        .version
        .as_deref()
        .filter(|_| request.state == ProjectRequestState::Known)
        .map(str::trim)
        .filter(|text| !text.is_empty());

    let (state, reason) = match requested {
        None => (
            ProjectDiffState::Unknown,
            ProjectDiffReason::UnsupportedValue,
        ),
        Some(version) => {
            if active
                .iter()
                .any(|entry| versions_match(version, &entry.version))
            {
                (
                    ProjectDiffState::Satisfied,
                    ProjectDiffReason::ActiveVersionMatches,
                )
            } else if let Some(found) = versions
                .iter()
                .copied()
                .find(|entry| versions_match(version, &entry.version))
            {
                if is_downloaded(found) {
                    (ProjectDiffState::Mismatch, ProjectDiffReason::NotActivated)
                } else {
                    (ProjectDiffState::Missing, ProjectDiffReason::NotDownloaded)
                }
            } else if versions.is_empty() {
                (ProjectDiffState::Missing, ProjectDiffReason::NotInstalled)
            } else if numeric_core(version).is_none() {
                (ProjectDiffState::Unknown, ProjectDiffReason::VersionAlias)
            } else if has_same_core_other_edition(&downloaded, version) {
                (ProjectDiffState::Unknown, ProjectDiffReason::EditionDiffers)
            } else if active.is_empty() {
                (ProjectDiffState::Mismatch, ProjectDiffReason::NotActivated)
            } else {
                (
                    ProjectDiffState::Mismatch,
                    ProjectDiffReason::OtherVersionActive,
                )
            }
        }
    };

    ProjectDiff {
        tool: request.tool.clone(),
        requested_version: requested.map(str::to_string),
        request_raw: request.raw.clone(),
        source: request.source,
        active_version,
        installed_versions,
        state,
        reason,
        command: requested.map(|version| format!("mise use {}@{version}", request.tool)),
    }
}

/// 汇总各态数量，保持与 `diffs` 同序无关。
pub fn summarize(diffs: &[ProjectDiff]) -> ProjectSummary {
    let mut summary = ProjectSummary {
        total: diffs.len(),
        ..ProjectSummary::default()
    };
    for diff in diffs {
        match diff.state {
            ProjectDiffState::Satisfied => summary.satisfied += 1,
            ProjectDiffState::Mismatch => summary.mismatch += 1,
            ProjectDiffState::Missing => summary.missing += 1,
            ProjectDiffState::Unknown => summary.unknown += 1,
        }
    }
    summary
}

fn read_text(path: &Path) -> Result<String, Error> {
    fs::read_to_string(path).map_err(|source| Error::Io {
        context: format!("读取 {}", path.display()),
        source,
    })
}

fn versions_of<'a>(tool: &str, installed: &'a [ToolInstall]) -> Vec<&'a ToolVersion> {
    installed
        .iter()
        .filter(|entry| entry.name.eq_ignore_ascii_case(tool.trim()))
        .flat_map(|entry| entry.versions.iter())
        .collect()
}

/// 已下载 = mise 给出了安装路径（与预检同一判据，ADR-0017）。
fn is_downloaded(entry: &ToolVersion) -> bool {
    entry
        .install_path
        .as_deref()
        .map(|path| !path.trim().is_empty())
        .unwrap_or(false)
}

/// 版本是否满足请求：先比发行版，再比数字段前缀。
///
/// `[tools] node = "24"` 在 mise 里解析成 24.x 的最新版，所以 `24` 应满足 `24.21.0`；
/// 但 `2` 不能满足 `24.21.0`（按数字段比较，不做字符串前缀）。
fn versions_match(requested: &str, installed: &str) -> bool {
    let requested = requested.trim();
    let installed = installed.trim();
    if requested.eq_ignore_ascii_case(installed) {
        return true;
    }
    if !editions_equal(
        edition::from_version(requested),
        edition::from_version(installed),
    ) {
        return false;
    }
    match (numeric_core(requested), numeric_core(installed)) {
        (Some(request), Some(installed)) => core_is_prefix(&request, &installed),
        _ => false,
    }
}

/// `short` 是否是 `long` 的数字段前缀：`24` 是 `24.21.0` 的前缀，`2` 不是。
fn core_is_prefix(short: &[u64], long: &[u64]) -> bool {
    !short.is_empty() && long.len() >= short.len() && long[..short.len()] == *short
}

fn editions_equal(left: Option<String>, right: Option<String>) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(left), Some(right)) => left.eq_ignore_ascii_case(&right),
        _ => false,
    }
}

/// 同一数字核心、不同发行版：会并存两个实现，不能判为已满足（沿用 ADR-0017 的保守规则）。
fn has_same_core_other_edition(downloaded: &[&ToolVersion], requested: &str) -> bool {
    let Some(core) = numeric_core(requested) else {
        return false;
    };
    downloaded.iter().any(|entry| {
        numeric_core(&entry.version)
            .map(|candidate| core_is_prefix(&core, &candidate))
            .unwrap_or(false)
            && !editions_equal(
                edition::from_version(requested),
                edition::from_version(&entry.version),
            )
    })
}

/// 版本的数字核心：去掉发行版前缀后取前导 `数字(.数字)*`。
/// 只用于「前缀是否匹配」与「核心是否相同」，不排序、不宣称高低。
fn numeric_core(version: &str) -> Option<Vec<u64>> {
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
    if numbers.is_empty() {
        None
    } else {
        Some(numbers)
    }
}

// ---------------------------------------------------------------------------
// 配置解析
//
// 不引入 TOML 依赖：只认 `[tools]` 段里最简单的两种写法，其余如实标 unknown。
// 这比「引一个完整 TOML 解析器再猜语义」更可审阅：看不懂就说不懂。
// ---------------------------------------------------------------------------

fn parse_mise_toml(text: &str) -> Vec<ProjectRequest> {
    let mut requests: Vec<ProjectRequest> = Vec::new();
    let mut section: Option<String> = None;

    for raw_line in text.lines() {
        let line = strip_comment(raw_line);
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('[') {
            section = Some(section_name(line));
            continue;
        }
        if section.as_deref() != Some("tools") {
            continue;
        }
        requests.push(parse_tools_line(line));
    }

    requests
}

/// `[tools]` → `tools`；`[[tools]]` 也归一，其他段（`[tasks.build]` 等）原样返回。
fn section_name(line: &str) -> String {
    line.trim()
        .trim_matches(|character| character == '[' || character == ']')
        .trim()
        .to_string()
}

fn parse_tools_line(line: &str) -> ProjectRequest {
    let Some((raw_key, raw_value)) = split_key_value(line) else {
        return unknown_request("", line, "不是「工具 = 版本」的形式");
    };
    let key_text = raw_key.trim();
    let tool = unquote(key_text).unwrap_or_else(|| key_text.to_string());
    let tool = tool.trim().to_string();

    if tool.is_empty() {
        return unknown_request("", line, "缺少工具名");
    }
    if tool.contains('.') && unquote(key_text).is_none() {
        return unknown_request(&tool, line, "不支持点号分段的键，请写成 [tools] 下的直接键");
    }

    match parse_version_value(raw_value) {
        Ok(version) => ProjectRequest {
            tool,
            version: Some(version),
            raw: line.to_string(),
            source: ProjectSourceKind::MiseToml,
            state: ProjectRequestState::Known,
            note: None,
        },
        Err(note) => unknown_request(&tool, line, &note),
    }
}

fn unknown_request(tool: &str, line: &str, note: &str) -> ProjectRequest {
    ProjectRequest {
        tool: tool.trim().to_string(),
        version: None,
        raw: line.trim().to_string(),
        source: ProjectSourceKind::MiseToml,
        state: ProjectRequestState::Unknown,
        note: Some(note.to_string()),
    }
}

/// 值 → 版本字符串。只接受字符串，或内联表里的 `version` 字符串。
fn parse_version_value(value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err("值为空".to_string());
    }
    if value.starts_with('"') || value.starts_with('\'') {
        return match unquote(value) {
            Some(version) if !version.trim().is_empty() => Ok(version.trim().to_string()),
            Some(_) => Err("版本字符串为空".to_string()),
            None => Err("字符串没有闭合".to_string()),
        };
    }
    if value.starts_with('{') {
        if !value.ends_with('}') || value.len() < 2 {
            return Err("内联表没有闭合".to_string());
        }
        let body = &value[1..value.len() - 1];
        for part in split_top_level(body, ',') {
            let Some((key, raw)) = split_key_value(part.trim()) else {
                continue;
            };
            let key = unquote(key.trim()).unwrap_or_else(|| key.trim().to_string());
            if key.trim() == "version" {
                return parse_version_value(raw);
            }
        }
        return Err("内联表里没有可读的 version 字符串".to_string());
    }
    Err("值不是字符串，也不是含 version 的内联表".to_string())
}

/// 去掉行尾注释（`#` 起），但保留字符串里的 `#`。
fn strip_comment(line: &str) -> String {
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for (index, character) in line.char_indices() {
        match quote {
            Some(active) => {
                if escaped {
                    escaped = false;
                } else if active == '"' && character == '\\' {
                    escaped = true;
                } else if character == active {
                    quote = None;
                }
            }
            None => {
                if character == '#' {
                    return line[..index].to_string();
                }
                if character == '"' || character == '\'' {
                    quote = Some(character);
                }
            }
        }
    }
    line.to_string()
}

/// 在顶层（不在字符串、不在内联表里）找第一个 `=`。
fn split_key_value(line: &str) -> Option<(&str, &str)> {
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for (index, character) in line.char_indices() {
        match quote {
            Some(active) => {
                if escaped {
                    escaped = false;
                } else if active == '"' && character == '\\' {
                    escaped = true;
                } else if character == active {
                    quote = None;
                }
            }
            None => {
                if character == '=' {
                    return Some((&line[..index], &line[index + 1..]));
                }
                if character == '"' || character == '\'' {
                    quote = Some(character);
                }
            }
        }
    }
    None
}

/// 按分隔符切分，忽略字符串里的分隔符。
fn split_top_level(text: &str, separator: char) -> Vec<&str> {
    let mut parts: Vec<&str> = Vec::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    let mut start = 0;
    for (index, character) in text.char_indices() {
        match quote {
            Some(active) => {
                if escaped {
                    escaped = false;
                } else if active == '"' && character == '\\' {
                    escaped = true;
                } else if character == active {
                    quote = None;
                }
            }
            None => {
                if character == '"' || character == '\'' {
                    quote = Some(character);
                } else if character == separator {
                    parts.push(&text[start..index]);
                    start = index + separator.len_utf8();
                }
            }
        }
    }
    parts.push(&text[start..]);
    parts
}

fn unquote(text: &str) -> Option<String> {
    let text = text.trim();
    let quote = text.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    if text.len() < 2 || !text.ends_with(quote) {
        return None;
    }
    let inner_start = quote.len_utf8();
    let inner_end = text.len() - quote.len_utf8();
    if inner_end < inner_start {
        return None;
    }
    let inner = &text[inner_start..inner_end];
    if quote == '\'' {
        return Some(inner.to_string());
    }

    let mut result = String::new();
    let mut escaped = false;
    for character in inner.chars() {
        if escaped {
            result.push(match character {
                'n' => '\n',
                't' => '\t',
                other => other,
            });
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else {
            result.push(character);
        }
    }
    if escaped {
        return None;
    }
    Some(result)
}

fn parse_tool_versions(text: &str) -> Vec<ProjectRequest> {
    let mut requests: Vec<ProjectRequest> = Vec::new();

    for raw_line in text.lines() {
        let line = raw_line.trim();
        // asdf/mise 的 `.tool-versions` 只允许整行注释与空行；空行与注释必须忽略。
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(tool) = parts.next() else {
            continue;
        };
        let versions: Vec<&str> = parts.collect();
        let request = match versions.as_slice() {
            [] => tool_versions_unknown(tool, line, "缺少版本号"),
            [version] if version.contains('#') => {
                tool_versions_unknown(tool, line, "版本值里含 #，无法区分注释")
            }
            [version] => ProjectRequest {
                tool: tool.to_string(),
                version: Some(version.to_string()),
                raw: line.to_string(),
                source: ProjectSourceKind::ToolVersions,
                state: ProjectRequestState::Known,
                note: None,
            },
            many => tool_versions_unknown(
                tool,
                line,
                &format!(
                    "一行写了 {} 个版本，离线无法确定实际生效的是哪一个",
                    many.len()
                ),
            ),
        };
        requests.push(request);
    }

    requests
}

fn tool_versions_unknown(tool: &str, line: &str, note: &str) -> ProjectRequest {
    ProjectRequest {
        tool: tool.trim().to_string(),
        version: None,
        raw: line.to_string(),
        source: ProjectSourceKind::ToolVersions,
        state: ProjectRequestState::Unknown,
        note: Some(note.to_string()),
    }
}

/// `mise.toml` 优先：同一工具在两个文件里都出现时，只保留 `mise.toml` 的那一条。
fn merge_requests(
    primary: Vec<ProjectRequest>,
    secondary: Vec<ProjectRequest>,
) -> Vec<ProjectRequest> {
    let mut seen: Vec<String> = primary
        .iter()
        .map(|request| request.tool.to_lowercase())
        .collect();
    let mut merged = primary;
    for request in secondary {
        let key = request.tool.to_lowercase();
        if seen.iter().any(|tool| *tool == key) {
            continue;
        }
        seen.push(key);
        merged.push(request);
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static TEMP_COUNTER: AtomicUsize = AtomicUsize::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let id = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
            let path =
                std::env::temp_dir().join(format!("mise-ui-project-{}-{id}", std::process::id()));
            fs::create_dir_all(&path).expect("create temp dir");
            TempDir(path)
        }

        fn write(&self, name: &str, contents: &str) -> PathBuf {
            let path = self.0.join(name);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).expect("create parent");
            }
            fs::write(&path, contents).expect("write file");
            path
        }

        fn dir(&self, name: &str) -> PathBuf {
            let path = self.0.join(name);
            fs::create_dir_all(&path).expect("create dir");
            path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn tool(name: &str, versions: Vec<ToolVersion>) -> ToolInstall {
        ToolInstall {
            name: name.to_string(),
            versions,
        }
    }

    fn version(text: &str, downloaded: bool, active: bool) -> ToolVersion {
        ToolVersion {
            version: text.to_string(),
            edition: edition::from_version(text),
            requested_version: None,
            install_path: downloaded.then(|| format!(r"C:\mise\installs\{text}")),
            source: None,
            installed: downloaded,
            active,
        }
    }

    fn config(requests: Vec<ProjectRequest>) -> ProjectConfig {
        ProjectConfig {
            root: r"C:\work\demo".to_string(),
            files: vec![ProjectFile {
                path: r"C:\work\demo\mise.toml".to_string(),
                kind: ProjectSourceKind::MiseToml,
            }],
            requests,
        }
    }

    fn request(tool: &str, version: Option<&str>, state: ProjectRequestState) -> ProjectRequest {
        ProjectRequest {
            tool: tool.to_string(),
            version: version.map(str::to_string),
            raw: format!("{tool} = {}", version.unwrap_or("<复杂值>")),
            source: ProjectSourceKind::MiseToml,
            state,
            note: (state == ProjectRequestState::Unknown).then(|| "无法解析".to_string()),
        }
    }

    #[test]
    fn finds_root_from_a_nested_directory_with_only_mise_toml() {
        let temp = TempDir::new();
        temp.write("mise.toml", "[tools]\nnode = \"24\"\n");
        let nested = temp.dir("app/src/components");

        let found = find_project_root(&nested).expect("root should be found");
        assert_eq!(found, temp.0);
    }

    #[test]
    fn finds_root_with_only_tool_versions_and_from_a_file_path() {
        let temp = TempDir::new();
        temp.write(".tool-versions", "node 24.21.0\n");
        let file = temp.write("app/package.json", "{}\n");

        let found = find_project_root(&file).expect("root should be found");
        assert_eq!(found, temp.0);
    }

    #[test]
    fn returns_none_when_no_config_exists() {
        let temp = TempDir::new();
        let nested = temp.dir("plain/src");
        // 没有配置的目录不能被当成项目根（上方目录可能真有 mise 配置，所以只断言这一点）。
        let found = find_project_root(&nested);
        assert_ne!(found.as_deref(), Some(nested.as_path()));
    }

    #[test]
    fn mise_toml_wins_when_both_files_exist() {
        let temp = TempDir::new();
        temp.write("mise.toml", "[tools]\nnode = \"24\"\n");
        temp.write(".tool-versions", "node 22.5.0\npython 3.13.0\n# comment\n");

        let config = read_project_config(&temp.0).expect("config should parse");
        assert_eq!(config.files.len(), 2);
        assert_eq!(config.requests.len(), 2, "两个文件共两个工具");

        let node = &config.requests[0];
        assert_eq!(node.tool, "node");
        assert_eq!(node.version.as_deref(), Some("24"));
        assert_eq!(node.source, ProjectSourceKind::MiseToml);

        let python = &config.requests[1];
        assert_eq!(python.tool, "python");
        assert_eq!(python.version.as_deref(), Some("3.13.0"));
        assert_eq!(python.source, ProjectSourceKind::ToolVersions);
    }

    #[test]
    fn tool_versions_ignores_blank_lines_and_comments() {
        let temp = TempDir::new();
        temp.write(
            ".tool-versions",
            "\n# a comment\n  \nnode 24.21.0\n\n  # indented comment\npython 3.13.0\n",
        );

        let config = read_project_config(&temp.0).expect("config should parse");
        assert_eq!(config.requests.len(), 2);
        assert!(config
            .requests
            .iter()
            .all(|request| request.state == ProjectRequestState::Known));
    }

    #[test]
    fn unreadable_values_are_kept_as_unknown_instead_of_dropped() {
        let temp = TempDir::new();
        temp.write(
            "mise.toml",
            "[tools]\nnode = \"24\"\npython = [\"3.12\", \"3.13\"]\nruby = 3\njava = { version = \"17\", postinstall = \"echo hi\" }\ngolang = { foo = true }\n",
        );

        let config = read_project_config(&temp.0).expect("config should parse");
        let tools: Vec<&str> = config
            .requests
            .iter()
            .map(|request| request.tool.as_str())
            .collect();
        assert_eq!(
            tools,
            vec!["node", "python", "ruby", "java", "golang"],
            "未知形式不能丢"
        );

        assert_eq!(config.requests[1].state, ProjectRequestState::Unknown);
        assert_eq!(config.requests[1].raw, "python = [\"3.12\", \"3.13\"]");
        assert!(config.requests[1].note.is_some());

        assert_eq!(
            config.requests[2].state,
            ProjectRequestState::Unknown,
            "整数不是版本字符串"
        );
        assert_eq!(
            config.requests[4].state,
            ProjectRequestState::Unknown,
            "内联表没有 version"
        );

        let java = &config.requests[3];
        assert_eq!(java.state, ProjectRequestState::Known);
        assert_eq!(java.version.as_deref(), Some("17"));
    }

    #[test]
    fn only_the_tools_section_is_read() {
        let temp = TempDir::new();
        temp.write(
            "mise.toml",
            "[settings]\nexperimental = true\n\n[tools]\nnode = \"24\" # pinned\n\n[tasks.build]\nrun = \"cargo build\"\n",
        );

        let config = read_project_config(&temp.0).expect("config should parse");
        assert_eq!(config.requests.len(), 1);
        assert_eq!(config.requests[0].tool, "node");
        // 行尾注释被去掉，但保留原始值语义。
        assert_eq!(config.requests[0].version.as_deref(), Some("24"));
    }

    #[test]
    fn reading_a_directory_without_config_is_an_error() {
        let temp = TempDir::new();
        assert!(read_project_config(&temp.0).is_err());
        assert!(read_project_config(&temp.0.join("missing")).is_err());
    }

    #[test]
    fn diff_reports_satisfied_when_the_active_version_matches() {
        let tools = vec![tool("node", vec![version("24.21.0", true, true)])];
        let diffs = diff_project(
            &config(vec![request(
                "node",
                Some("24.21.0"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs.len(), 1);
        assert_eq!(diffs[0].state, ProjectDiffState::Satisfied);
        assert_eq!(diffs[0].reason, ProjectDiffReason::ActiveVersionMatches);
        assert_eq!(diffs[0].active_version.as_deref(), Some("24.21.0"));
        assert_eq!(diffs[0].command.as_deref(), Some("mise use node@24.21.0"));
        assert_eq!(diffs[0].source, ProjectSourceKind::MiseToml);
        assert_eq!(summarize(&diffs).satisfied, 1);
    }

    #[test]
    fn diff_treats_a_major_request_as_satisfied_by_the_active_minor() {
        let tools = vec![tool("node", vec![version("24.21.0", true, true)])];
        let diffs = diff_project(
            &config(vec![request(
                "node",
                Some("24"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Satisfied);
        // `2` 不能被 `24.21.0` 满足：按数字段比较，不做字符串前缀匹配。
        let diffs = diff_project(
            &config(vec![request("node", Some("2"), ProjectRequestState::Known)]),
            &tools,
        );
        assert_eq!(diffs[0].state, ProjectDiffState::Mismatch);
    }

    #[test]
    fn diff_reports_mismatch_when_another_version_is_active() {
        let tools = vec![tool("node", vec![version("22.5.0", true, true)])];
        let diffs = diff_project(
            &config(vec![request(
                "node",
                Some("24"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Mismatch);
        assert_eq!(diffs[0].reason, ProjectDiffReason::OtherVersionActive);
        assert_eq!(diffs[0].active_version.as_deref(), Some("22.5.0"));
        assert_eq!(summarize(&diffs).mismatch, 1);
    }

    #[test]
    fn diff_reports_mismatch_when_the_version_is_installed_but_not_active() {
        let tools = vec![tool("bun", vec![version("1.4.5", true, false)])];
        let diffs = diff_project(
            &config(vec![request(
                "bun",
                Some("1.4.5"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Mismatch);
        assert_eq!(diffs[0].reason, ProjectDiffReason::NotActivated);
    }

    #[test]
    fn diff_reports_missing_when_the_tool_is_not_installed() {
        let tools = vec![tool("node", vec![version("24.21.0", true, true)])];
        let diffs = diff_project(
            &config(vec![request(
                "bun",
                Some("1.4.5"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Missing);
        assert_eq!(diffs[0].reason, ProjectDiffReason::NotInstalled);
        assert!(diffs[0].installed_versions.is_empty());
        assert_eq!(summarize(&diffs).missing, 1);
    }

    #[test]
    fn diff_reports_missing_when_the_version_was_configured_but_never_downloaded() {
        let tools = vec![tool("bun", vec![version("1.4.5", false, false)])];
        let diffs = diff_project(
            &config(vec![request(
                "bun",
                Some("1.4.5"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Missing);
        assert_eq!(diffs[0].reason, ProjectDiffReason::NotDownloaded);
    }

    #[test]
    fn diff_refuses_to_call_an_unreadable_value_satisfied() {
        let tools = vec![tool("python", vec![version("3.13.0", true, true)])];
        let diffs = diff_project(
            &config(vec![request("python", None, ProjectRequestState::Unknown)]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Unknown);
        assert_eq!(diffs[0].reason, ProjectDiffReason::UnsupportedValue);
        assert_eq!(diffs[0].command, None);
        assert_eq!(diffs[0].request_raw, "python = <复杂值>");
        assert_eq!(summarize(&diffs).unknown, 1);
    }

    #[test]
    fn diff_never_treats_a_version_alias_as_satisfied() {
        let tools = vec![tool("node", vec![version("24.21.0", true, true)])];
        let diffs = diff_project(
            &config(vec![request(
                "node",
                Some("latest"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Unknown);
        assert_eq!(diffs[0].reason, ProjectDiffReason::VersionAlias);
        assert_eq!(diffs[0].command.as_deref(), Some("mise use node@latest"));
    }

    #[test]
    fn diff_marks_edition_mismatches_as_unknown_not_satisfied() {
        let tools = vec![tool(
            "java",
            vec![version("temurin-17.0.20+101", true, true)],
        )];
        let diffs = diff_project(
            &config(vec![request(
                "java",
                Some("17"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Unknown);
        assert_eq!(diffs[0].reason, ProjectDiffReason::EditionDiffers);
    }

    #[test]
    fn diff_matches_edition_prefixed_requests() {
        let tools = vec![tool(
            "java",
            vec![version("temurin-17.0.20+101", true, true)],
        )];
        let diffs = diff_project(
            &config(vec![request(
                "java",
                Some("temurin-17"),
                ProjectRequestState::Known,
            )]),
            &tools,
        );

        assert_eq!(diffs[0].state, ProjectDiffState::Satisfied);
    }

    #[test]
    fn summary_counts_every_state() {
        let tools = vec![
            tool("node", vec![version("24.21.0", true, true)]),
            tool("bun", vec![version("1.3.0", true, true)]),
            tool("java", vec![version("temurin-17.0.20+101", true, true)]),
        ];
        let diffs = diff_project(
            &config(vec![
                request("node", Some("24.21.0"), ProjectRequestState::Known),
                request("bun", Some("1.4.5"), ProjectRequestState::Known),
                request("gradle", Some("8.10"), ProjectRequestState::Known),
                request("java", Some("17"), ProjectRequestState::Known),
            ]),
            &tools,
        );
        let summary = summarize(&diffs);

        assert_eq!(
            summary,
            ProjectSummary {
                total: 4,
                satisfied: 1,
                mismatch: 1,
                missing: 1,
                unknown: 1,
            }
        );
        assert_eq!(summary.needs_action(), 2);
    }

    #[test]
    fn scan_returns_none_when_no_config_is_found() {
        let temp = TempDir::new();
        let nested = temp.dir("empty");
        let result = scan(&nested, &[]).expect("scan should not fail");
        // 上方目录里可能有真实的 mise 配置；只有「没找到」或者「找到的不是临时目录」才算对。
        if let Some(scan) = result {
            assert_ne!(scan.root, temp.0.display().to_string());
        }
    }

    #[test]
    fn scan_builds_root_files_and_diffs() {
        let temp = TempDir::new();
        temp.write("mise.toml", "[tools]\nnode = \"24\"\n");
        let nested = temp.dir("app");
        let tools = vec![tool("node", vec![version("24.21.0", true, true)])];

        let scan = scan(&nested, &tools)
            .expect("scan should work")
            .expect("root should be found");
        assert_eq!(scan.root, temp.0.display().to_string());
        assert_eq!(scan.files.len(), 1);
        assert_eq!(scan.files[0].kind, ProjectSourceKind::MiseToml);
        assert_eq!(scan.summary.total, 1);
        assert_eq!(scan.summary.satisfied, 1);
    }
}
