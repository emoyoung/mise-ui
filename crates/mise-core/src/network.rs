//! 网络配置（M8-01）：代理、下载源与按工具覆盖。
//!
//! 要解决的问题有两个，且它们的「可替换点」完全不同：
//!
//! 1. **mise 本体下载**（一键安装 / `mise self-update`）——由本应用发起的 HTTP 请求，
//!    代理与镜像都由我们自己决定；官方 CDN `mise.jdx.dev` 有 `VERSION` 与
//!    `SHASUMS256.txt`，可以完全绕开 GitHub。
//! 2. **工具下载**——由 mise 子进程发起，本应用只能通过环境变量影响它。mise 对每个
//!    工具的支持程度不一样：node / go / rust 有专门的镜像变量，python 只能改写
//!    GitHub 前缀，java 没有任何镜像变量。界面必须如实反映这种差异，不能假装
//!    「一个开关全搞定」。
//!
//! 三条硬约束（ADR-0041）：
//!
//! - **不写 mise 配置**。全部通过子进程环境变量注入，退出应用即恢复；用户已有的
//!   `[settings]` 不被改写。代价是只影响本应用发起的安装，终端里的 mise 不受影响，
//!   界面必须写明这一点。
//! - **镜像只改「从哪下载」，不关校验**。mise 仍校验 checksum；mise 本体仍校验 SHA-256。
//! - **不猜**。没有镜像机制的工具（java）明确标「仅代理」；第三方 GitHub 加速默认关闭，
//!   由用户显式填写，并标注「内容不经验证」。

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{OnceLock, RwLock};

use serde::{Deserialize, Serialize};

use crate::Error;

pub const SCHEMA_VERSION: u32 = 1;

// ---------------------------------------------------------------------------
// 预设镜像
// ---------------------------------------------------------------------------

/// Node.js 二进制：npmmirror 完整镜像 `nodejs.org/dist`，路径结构一致。
pub const PRESET_NODE_MIRROR: &str = "https://npmmirror.com/mirrors/node/";
/// Go 官方二进制：阿里云镜像。mise 的拼接方式是 `{mirror}/go{ver}.{os}-{arch}.{ext}`，
/// 因此这里不带结尾斜杠。
pub const PRESET_GO_MIRROR: &str = "https://mirrors.aliyun.com/golang";
/// python-build-standalone：npmmirror 按 tag / 文件名镜像 GitHub Release。
pub const PRESET_PYTHON_MIRROR: &str =
    "https://registry.npmmirror.com/-/binary/python-build-standalone/";
/// Rust 工具链：中科大镜像。mise 直接读 `RUSTUP_DIST_SERVER` 拼 channel manifest。
pub const PRESET_RUST_DIST: &str = "https://mirrors.ustc.edu.cn/rust-static";
pub const PRESET_RUST_UPDATE: &str = "https://mirrors.ustc.edu.cn/rust-static/rustup";

/// 第三方 GitHub 加速示例。**默认不启用**：可用性会变，且镜像内容不由上游校验。
pub const PRESET_GITHUB_PREFIX: &str = "https://gh-proxy.com/";

const PYTHON_RELEASE_PREFIX: &str =
    "https://github.com/astral-sh/python-build-standalone/releases/download/";
const GITHUB_RELEASE_PREFIX: &str = "https://github.com/";
const GITHUB_API_PREFIX: &str = "https://api.github.com/";

fn default_no_proxy() -> String {
    "localhost,127.0.0.1,::1".to_string()
}

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

// ---------------------------------------------------------------------------
// 配置模型
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProxyMode {
    /// 沿用系统环境里的 `HTTP(S)_PROXY`（默认）。
    #[default]
    System,
    /// 显式不使用代理：子进程里的代理变量会被移除，避免「系统代理指向一个不可用端口」。
    None,
    /// 使用下面填写的地址。
    Custom,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfig {
    #[serde(default)]
    pub mode: ProxyMode,
    /// `http://` 或 `https://`。不支持 socks：本应用自己的下载器（reqwest）没开 socks 特性，
    /// 允许填写只会让「测试通过、下载失败」。
    #[serde(default)]
    pub url: String,
    #[serde(default = "default_no_proxy")]
    pub no_proxy: String,
}

impl Default for ProxyConfig {
    fn default() -> Self {
        Self {
            mode: ProxyMode::System,
            url: String::new(),
            no_proxy: default_no_proxy(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceMode {
    /// 直连官方源（默认）。失败时界面提供一键切到国内镜像。
    #[default]
    Direct,
    /// 使用内置国内镜像。
    Mirror,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceConfig {
    #[serde(default)]
    pub mode: SourceMode,
    /// 第三方 GitHub 加速前缀，例如 `https://gh-proxy.com/`。空 = 不使用。
    ///
    /// 一旦填写，GitHub 资产（含 python-build-standalone）统一走该前缀；
    /// 此时不再单独把 Python 指向 npmmirror——两条规则会命中同一个 URL，
    /// 而 mise 只取第一条，顺序在 JSON 里没有保证。
    #[serde(default)]
    pub github_prefix: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OverrideMode {
    #[default]
    Inherit,
    Direct,
    Mirror,
    Custom,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolOverride {
    #[serde(default)]
    pub mode: OverrideMode,
    #[serde(default)]
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkConfig {
    #[serde(default = "schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub proxy: ProxyConfig,
    #[serde(default)]
    pub source: SourceConfig,
    /// 键是工具 id（`node` / `go` / `python` / `rust` / `github`），未出现的工具跟随全局。
    #[serde(default)]
    pub overrides: BTreeMap<String, ToolOverride>,
}

impl Default for NetworkConfig {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            proxy: ProxyConfig::default(),
            source: SourceConfig::default(),
            overrides: BTreeMap::new(),
        }
    }
}

// ---------------------------------------------------------------------------
// 工具能力表
// ---------------------------------------------------------------------------

/// 一个工具的下载源能力。界面直接渲染这张表，不另写一份「哪些工具有镜像」的逻辑。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSpec {
    pub id: &'static str,
    pub label: &'static str,
    /// 实际生效的机制，写在界面上供核对（`MISE_NODE_MIRROR_URL` 等）。
    pub mechanism: &'static str,
    /// 有内置镜像才为 true；`false` 的工具不显示「国内镜像」选项。
    pub has_preset: bool,
    pub preset_label: Option<&'static str>,
    pub note: &'static str,
}

pub const TOOL_SPECS: [ToolSpec; 6] = [
    ToolSpec {
        id: "node",
        label: "Node.js",
        mechanism: "MISE_NODE_MIRROR_URL",
        has_preset: true,
        preset_label: Some("npmmirror"),
        note: "mise 原生支持 node.mirror_url；镜像需与 nodejs.org/dist 同结构。",
    },
    ToolSpec {
        id: "go",
        label: "Go",
        mechanism: "MISE_GO_DOWNLOAD_MIRROR",
        has_preset: true,
        preset_label: Some("阿里云"),
        note: "mise 原生支持 go.download_mirror；镜像需提供 go{版本}.{平台}-{架构}.{扩展名}。",
    },
    ToolSpec {
        id: "python",
        label: "Python",
        mechanism: "MISE_URL_REPLACEMENTS",
        has_preset: true,
        preset_label: Some("npmmirror"),
        note: "mise 没有 Python 镜像设置，只能改写 python-build-standalone 的 GitHub 地址。",
    },
    ToolSpec {
        id: "rust",
        label: "Rust",
        mechanism: "RUSTUP_DIST_SERVER",
        has_preset: true,
        preset_label: Some("中科大"),
        note: "mise 的 Rust 后端读取 rustup 的镜像变量，同时需要 dist 与 update 两个根地址。",
    },
    ToolSpec {
        id: "github",
        label: "GitHub 资产",
        mechanism: "MISE_URL_REPLACEMENTS",
        has_preset: false,
        preset_label: None,
        note: "jq、terraform 等从 GitHub Release 下载的工具。加速前缀由你填写，属第三方服务，内容不经验证。",
    },
    ToolSpec {
        id: "java",
        label: "Java",
        mechanism: "仅代理",
        has_preset: false,
        preset_label: None,
        note: "下载地址来自 Adoptium / Zulu 等厂商与 mise 的元数据服务，没有可替换的镜像，只能走代理。",
    },
];

pub fn tool_spec(id: &str) -> Option<&'static ToolSpec> {
    TOOL_SPECS.iter().find(|spec| spec.id == id)
}

// ---------------------------------------------------------------------------
// 解析：某个工具最终用哪个地址
// ---------------------------------------------------------------------------

fn normalize_prefix(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.ends_with('/') {
        trimmed.to_string()
    } else {
        format!("{trimmed}/")
    }
}

fn ensure_trailing_slash(value: &str) -> String {
    normalize_prefix(value)
}

/// 不同工具的地址拼接方式不一样，结尾斜杠必须区别对待：
/// - node 用 URL join（`base.join("v22/...")`），结尾必须有 `/`；
/// - python 是前缀替换，结尾必须有 `/`；
/// - go 是字符串拼接 `{mirror}/go{ver}...`，结尾不能有 `/`（否则出现 `//go`）；
/// - rust 是 manifest 根地址，同样不要结尾斜杠。
fn normalize_mirror(id: &str, value: &str) -> String {
    match id {
        "node" | "python" | "github" => ensure_trailing_slash(value),
        _ => value.trim().trim_end_matches('/').to_string(),
    }
}

fn override_for<'a>(config: &'a NetworkConfig, id: &str) -> Option<&'a ToolOverride> {
    config
        .overrides
        .get(id)
        .filter(|item| item.mode != OverrideMode::Inherit)
}

/// 工具最终使用的镜像地址；`None` 表示走官方源。
///
/// 注意 Python 与 GitHub 前缀的互斥：填写前缀后，GitHub 资产统一走前缀，
/// Python 也包含在内（见 `SourceConfig::github_prefix` 的注释）。
pub fn effective_url(config: &NetworkConfig, id: &str) -> Option<String> {
    let spec = tool_spec(id)?;
    if !spec.has_preset && id != "github" {
        return None;
    }

    if let Some(item) = override_for(config, id) {
        return match item.mode {
            OverrideMode::Direct | OverrideMode::Inherit => None,
            OverrideMode::Mirror => preset_for(id).map(|url| normalize_mirror(id, url)),
            OverrideMode::Custom => {
                let url = item.url.trim();
                if url.is_empty() {
                    preset_for(id).map(|preset| normalize_mirror(id, preset))
                } else {
                    Some(normalize_mirror(id, url))
                }
            }
        };
    }

    if config.source.mode != SourceMode::Mirror {
        return None;
    }

    let prefix = normalize_prefix(&config.source.github_prefix);
    match id {
        "github" => (!prefix.is_empty()).then_some(prefix),
        "python" if !prefix.is_empty() => Some(prefix),
        _ => preset_for(id).map(|url| normalize_mirror(id, url)),
    }
}

fn preset_for(id: &str) -> Option<&'static str> {
    match id {
        "node" => Some(PRESET_NODE_MIRROR),
        "go" => Some(PRESET_GO_MIRROR),
        "python" => Some(PRESET_PYTHON_MIRROR),
        "rust" => Some(PRESET_RUST_DIST),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// 环境变量
// ---------------------------------------------------------------------------

pub const PROXY_VARS: [&str; 8] = [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
];

/// 注入给 mise 子进程的变量。纯函数：给定配置就有确定输出，便于单测。
///
/// 只使用 mise 官方支持的变量名（2026.12.4 实测）：
/// `MISE_NODE_MIRROR_URL`、`MISE_GO_DOWNLOAD_MIRROR`、`MISE_URL_REPLACEMENTS`、
/// `RUSTUP_DIST_SERVER`、`RUSTUP_UPDATE_ROOT`。
pub fn env_pairs(config: &NetworkConfig) -> Vec<(String, String)> {
    // 不按全局模式提前返回：用户可以把全局设成「直连」，只给某个工具单独开镜像。
    // 每个工具的最终地址由 `effective_url` 决定，这里只负责把结果翻译成变量。
    let mut pairs: Vec<(String, String)> = Vec::new();

    if let Some(url) = effective_url(config, "node") {
        pairs.push(("MISE_NODE_MIRROR_URL".to_string(), url));
    }
    if let Some(url) = effective_url(config, "go") {
        pairs.push(("MISE_GO_DOWNLOAD_MIRROR".to_string(), url));
    }
    if effective_url(config, "rust").is_some() {
        pairs.push((
            "RUSTUP_DIST_SERVER".to_string(),
            PRESET_RUST_DIST.to_string(),
        ));
        pairs.push((
            "RUSTUP_UPDATE_ROOT".to_string(),
            PRESET_RUST_UPDATE.to_string(),
        ));
    }

    // url_replacements 只放一条规则：两条规则可能命中同一个 URL，而 mise 只取第一条，
    // 顺序在 JSON 序列化后没有保证（见 SourceConfig::github_prefix）。
    // GitHub 规则只有一个来源，优先级：单工具自定义 > 全局前缀 > 关闭。
    // 全局直连时不应凭一个残留前缀就改写 GitHub 地址。
    let github_prefix = match override_for(config, "github").map(|item| item.mode) {
        Some(OverrideMode::Direct) => None,
        Some(OverrideMode::Custom) => {
            let url = normalize_prefix(&config.overrides["github"].url);
            (!url.is_empty()).then_some(url)
        }
        Some(OverrideMode::Mirror) => None, // 没有预设，校验会拒绝；这里防御性忽略
        _ => {
            if config.source.mode == SourceMode::Mirror {
                let prefix = normalize_prefix(&config.source.github_prefix);
                (!prefix.is_empty()).then_some(prefix)
            } else {
                None
            }
        }
    };

    if let Some(prefix) = github_prefix {
        pairs.push((
            "MISE_URL_REPLACEMENTS".to_string(),
            serde_json::json!({
                GITHUB_RELEASE_PREFIX: format!("{prefix}{GITHUB_RELEASE_PREFIX}"),
                GITHUB_API_PREFIX: format!("{prefix}{GITHUB_API_PREFIX}"),
            })
            .to_string(),
        ));
    } else if let Some(url) = effective_url(config, "python") {
        pairs.push((
            "MISE_URL_REPLACEMENTS".to_string(),
            serde_json::json!({ PYTHON_RELEASE_PREFIX: url }).to_string(),
        ));
    }

    pairs
}

/// 把代理与镜像写进一个子进程。`System` 模式不动任何变量，沿用父进程环境。
pub fn apply(command: &mut Command, config: &NetworkConfig) {
    match config.proxy.mode {
        ProxyMode::System => {}
        ProxyMode::None => {
            for key in PROXY_VARS {
                command.env_remove(key);
            }
        }
        ProxyMode::Custom => {
            let url = config.proxy.url.trim();
            for key in [
                "HTTP_PROXY",
                "HTTPS_PROXY",
                "ALL_PROXY",
                "http_proxy",
                "https_proxy",
                "all_proxy",
            ] {
                command.env(key, url);
            }
            let no_proxy = config.proxy.no_proxy.trim();
            for key in ["NO_PROXY", "no_proxy"] {
                if no_proxy.is_empty() {
                    command.env_remove(key);
                } else {
                    command.env(key, no_proxy);
                }
            }
        }
    }

    for (key, value) in env_pairs(config) {
        command.env(key, value);
    }
}

// ---------------------------------------------------------------------------
// 全局状态：命令层只读一次配置，执行时统一注入
// ---------------------------------------------------------------------------

static ACTIVE: OnceLock<RwLock<NetworkConfig>> = OnceLock::new();

fn store() -> &'static RwLock<NetworkConfig> {
    ACTIVE.get_or_init(|| RwLock::new(NetworkConfig::default()))
}

pub fn set_active(config: NetworkConfig) {
    if let Ok(mut guard) = store().write() {
        *guard = config;
    }
}

pub fn active() -> NetworkConfig {
    store()
        .read()
        .map(|guard| guard.clone())
        .unwrap_or_default()
}

/// 给子进程注入当前生效的配置。所有 `mise` 调用都必须经过这里。
pub fn apply_active(command: &mut Command) {
    apply(command, &active());
}

/// 本应用自己发起的 HTTP 请求用哪个代理。
///
/// - `Custom` → 配置里的地址；
/// - `None` → 不用代理（也不读环境变量）；
/// - `System` → 读进程环境，保持既有行为。
pub fn proxy_url() -> Option<String> {
    let config = active();
    match config.proxy.mode {
        ProxyMode::Custom => {
            let url = config.proxy.url.trim();
            (!url.is_empty()).then(|| url.to_string())
        }
        ProxyMode::None => None,
        ProxyMode::System => env_proxy_from_process(),
    }
}

pub fn env_proxy_from_process() -> Option<String> {
    for key in [
        "HTTPS_PROXY",
        "https_proxy",
        "ALL_PROXY",
        "all_proxy",
        "HTTP_PROXY",
        "http_proxy",
    ] {
        if let Ok(value) = std::env::var(key) {
            if !value.trim().is_empty() {
                return Some(value);
            }
        }
    }
    None
}

// ---------------------------------------------------------------------------
// 持久化
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Loaded {
    pub config: NetworkConfig,
    /// 文件存在但无法解析：按默认配置处理，**不覆盖原文件**。
    pub recovered: bool,
}

pub fn config_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("network.json")
}

pub fn load(path: &Path) -> Result<Loaded, Error> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Loaded {
                config: NetworkConfig::default(),
                recovered: false,
            })
        }
        Err(source) => {
            return Err(Error::Io {
                context: format!("could not read network config: {}", path.display()),
                source,
            })
        }
    };

    match serde_json::from_str::<NetworkConfig>(&text) {
        Ok(mut config) => {
            config.schema_version = SCHEMA_VERSION;
            Ok(Loaded {
                config,
                recovered: false,
            })
        }
        Err(_) => Ok(Loaded {
            config: NetworkConfig::default(),
            recovered: true,
        }),
    }
}

pub fn save(path: &Path, config: &NetworkConfig) -> Result<(), Error> {
    validate(config).map_err(|message| Error::InvalidArgument { message })?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|source| Error::Io {
            context: format!("创建配置目录 {}", parent.display()),
            source,
        })?;
    }
    let text = serde_json::to_string_pretty(config).map_err(|error| Error::Json {
        context: "序列化网络配置".to_string(),
        message: error.to_string(),
    })?;
    fs::write(path, format!("{text}\n")).map_err(|source| Error::Io {
        context: format!("写入 {}", path.display()),
        source,
    })
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

fn check_http_url(label: &str, value: &str) -> Result<(), String> {
    let lower = value.trim().to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return Ok(());
    }
    Err(format!("{label}必须以 http:// 或 https:// 开头"))
}

pub fn validate(config: &NetworkConfig) -> Result<(), String> {
    if config.proxy.mode == ProxyMode::Custom {
        let url = config.proxy.url.trim();
        if url.is_empty() {
            return Err("选择自定义代理时必须填写地址".to_string());
        }
        check_http_url("代理地址", url)?;
        if url.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err("代理地址不能包含空白或控制字符".to_string());
        }
    }

    let prefix = config.source.github_prefix.trim();
    if !prefix.is_empty() {
        check_http_url("GitHub 加速前缀", prefix)?;
        if prefix.contains("github.com") {
            return Err("GitHub 加速前缀应填写第三方代理地址，不是 github.com 本身".to_string());
        }
    }

    for (id, item) in &config.overrides {
        if tool_spec(id).is_none() {
            return Err(format!("未知工具：{id}"));
        }
        if item.mode == OverrideMode::Custom {
            let url = item.url.trim();
            if url.is_empty() {
                return Err(format!("{id} 选择了自定义镜像但没有填写地址"));
            }
            check_http_url(&format!("{id} 的镜像地址"), url)?;
        }
        if item.mode == OverrideMode::Mirror && preset_for(id).is_none() {
            return Err(format!("{id} 没有内置镜像，不能选择「国内镜像」"));
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// 界面用的「覆盖范围」表
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceRow {
    pub id: &'static str,
    pub label: &'static str,
    pub mechanism: &'static str,
    /// 该工具是否支持镜像；false 时界面显示「仅代理」且不给选择器。
    pub supported: bool,
    /// 人类可读的结论，例如「国内镜像 · npmmirror」「官方源」「已关闭镜像」。
    pub effective: String,
    /// 实际地址；官方源为 null。
    pub url: Option<String>,
    pub note: &'static str,
}

pub fn plan(config: &NetworkConfig) -> Vec<SourceRow> {
    TOOL_SPECS
        .iter()
        .map(|spec| {
            let over = override_for(config, spec.id);
            let global_mirror = config.source.mode == SourceMode::Mirror;
            let (effective, url) = match over.map(|item| item.mode) {
                Some(OverrideMode::Direct) => ("官方源（已关闭镜像）".to_string(), None),
                Some(OverrideMode::Custom) => {
                    ("自定义镜像".to_string(), effective_url(config, spec.id))
                }
                Some(OverrideMode::Mirror) => (
                    format!("国内镜像 · {}", spec.preset_label.unwrap_or("预设")),
                    effective_url(config, spec.id),
                ),
                _ if !spec.has_preset && spec.id != "github" => ("仅代理".to_string(), None),
                _ if global_mirror && spec.id == "github" => {
                    let prefix = normalize_prefix(&config.source.github_prefix);
                    if prefix.is_empty() {
                        ("未覆盖（可填写加速前缀）".to_string(), None)
                    } else {
                        ("GitHub 加速前缀".to_string(), Some(prefix))
                    }
                }
                _ if global_mirror
                    && spec.id == "python"
                    && !normalize_prefix(&config.source.github_prefix).is_empty() =>
                {
                    (
                        "GitHub 加速前缀".to_string(),
                        effective_url(config, spec.id),
                    )
                }
                _ if global_mirror => (
                    format!("国内镜像 · {}", spec.preset_label.unwrap_or("预设")),
                    effective_url(config, spec.id),
                ),
                _ => ("官方源".to_string(), None),
            };
            SourceRow {
                id: spec.id,
                label: spec.label,
                mechanism: spec.mechanism,
                supported: spec.has_preset || spec.id == "github",
                effective,
                url,
                note: spec.note,
            }
        })
        .collect()
}

// ---------------------------------------------------------------------------
// 连通性探测
// ---------------------------------------------------------------------------

/// 探测目标。`group` 区分「当前配置」与「国内镜像」，界面据此分两段展示：
/// 前者回答「现在能不能用」，后者回答「切过去会不会更好」。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeTarget {
    pub id: &'static str,
    pub label: String,
    pub url: String,
    pub group: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub id: &'static str,
    pub label: String,
    pub url: String,
    pub group: &'static str,
    pub ok: bool,
    pub status: Option<u16>,
    pub ms: u64,
    pub error: Option<String>,
}

const MISE_VERSION_PROBE: &str = "https://mise.jdx.dev/VERSION";
const GITHUB_PROBE: &str = "https://api.github.com/";

fn push_target(
    targets: &mut Vec<ProbeTarget>,
    id: &'static str,
    label: String,
    url: String,
    group: &'static str,
) {
    // 同一主机只探一次：node 与 python 都指向 npmmirror 时，重复探测只会给出两个
    // 相近的耗时，让「哪个源更快」更难判断。
    if targets.iter().any(|target| target.url == url) {
        return;
    }
    targets.push(ProbeTarget {
        id,
        label,
        url,
        group,
    });
}

/// 探测清单：当前配置里真正会访问的地址 + 尚未启用的国内镜像。
pub fn probe_targets(config: &NetworkConfig) -> Vec<ProbeTarget> {
    let mut targets: Vec<ProbeTarget> = Vec::new();
    push_target(
        &mut targets,
        "mise",
        "mise 本体".to_string(),
        MISE_VERSION_PROBE.to_string(),
        "current",
    );
    push_target(
        &mut targets,
        "github",
        "GitHub".to_string(),
        GITHUB_PROBE.to_string(),
        "current",
    );

    // 当前生效的镜像 / 自定义地址（官方源不重复列，已由上面两条覆盖）。
    for spec in TOOL_SPECS.iter() {
        if let Some(url) = effective_url(config, spec.id) {
            push_target(
                &mut targets,
                spec.id,
                format!("{}（当前）", spec.label),
                url,
                "current",
            );
        }
    }

    // 尚未启用的镜像预设：用于评估「切过去会不会更好」。
    for spec in TOOL_SPECS.iter() {
        if spec.has_preset && effective_url(config, spec.id).is_none() {
            if let Some(url) = preset_for(spec.id) {
                push_target(
                    &mut targets,
                    spec.id,
                    format!("{}（镜像）", spec.label),
                    url.to_string(),
                    "mirror",
                );
            }
        }
    }

    targets
}

/// 探测一次。同步执行，调用方负责放到线程池（Tauri 的 `async` 命令或独立线程）。
///
/// 用 `GET` + `Range: bytes=0-0` 而不是 `HEAD`：部分镜像对 HEAD 返回 403/405，
/// 那会把「能下载」误判成「不可用」。只读 1 字节，代价可以忽略。
#[cfg(windows)]
pub fn probe(config: &NetworkConfig) -> Vec<ProbeResult> {
    let client = match probe_client(config) {
        Ok(client) => client,
        Err(message) => {
            return probe_targets(config)
                .into_iter()
                .map(|target| ProbeResult {
                    id: target.id,
                    label: target.label.clone(),
                    url: target.url.clone(),
                    group: target.group,
                    ok: false,
                    status: None,
                    ms: 0,
                    error: Some(message.clone()),
                })
                .collect()
        }
    };

    let targets = probe_targets(config);
    // 并发探测：9 个地址串行、每个 8s 超时，最坏要等一分多钟；并发后总耗时取决于最慢的一个。
    // `scope` 保证线程在函数返回前结束，不需要 'static 或 Arc。
    std::thread::scope(|scope| {
        let handles: Vec<_> = targets
            .into_iter()
            .map(|target| {
                let client = client.clone();
                scope.spawn(move || probe_one(&client, target))
            })
            .collect();
        handles
            .into_iter()
            .map(|handle| {
                handle.join().unwrap_or_else(|_| ProbeResult {
                    id: "unknown",
                    label: "探测线程异常".to_string(),
                    url: String::new(),
                    group: "current",
                    ok: false,
                    status: None,
                    ms: 0,
                    error: Some("探测线程异常退出".to_string()),
                })
            })
            .collect()
    })
}

#[cfg(windows)]
fn probe_one(client: &reqwest::blocking::Client, target: ProbeTarget) -> ProbeResult {
    use std::time::Instant;

    let started = Instant::now();
    let response = client.get(&target.url).header("Range", "bytes=0-0").send();
    let ms = started.elapsed().as_millis() as u64;
    match response {
        Ok(response) => {
            let status = response.status().as_u16();
            ProbeResult {
                id: target.id,
                label: target.label,
                url: target.url,
                group: target.group,
                // 3xx 已由 reqwest 跟随；能拿到响应头就算可达。
                ok: status < 400,
                status: Some(status),
                ms,
                error: None,
            }
        }
        Err(error) => ProbeResult {
            id: target.id,
            label: target.label,
            url: target.url,
            group: target.group,
            ok: false,
            status: None,
            ms,
            error: Some(describe_probe_error(&error)),
        },
    }
}

#[cfg(not(windows))]
pub fn probe(_config: &NetworkConfig) -> Vec<ProbeResult> {
    Vec::new()
}

#[cfg(windows)]
fn probe_client(config: &NetworkConfig) -> Result<reqwest::blocking::Client, String> {
    use std::time::Duration;

    let mut builder = reqwest::blocking::Client::builder()
        .user_agent("mise-ui/0.1.0 (+https://github.com/emoyoung/mise-ui)")
        .timeout(Duration::from_secs(6))
        .http1_only();

    match config.proxy.mode {
        ProxyMode::Custom => {
            let url = config.proxy.url.trim();
            builder =
                builder.proxy(reqwest::Proxy::all(url).map_err(|error| format!("{url}: {error}"))?);
        }
        ProxyMode::None => {
            // 显式关掉：不能让环境变量里的代理影响「不使用代理」的探测结果。
            builder = builder.no_proxy();
        }
        ProxyMode::System => {
            if let Some(url) = env_proxy_from_process() {
                builder = builder
                    .proxy(reqwest::Proxy::all(&url).map_err(|error| format!("{url}: {error}"))?);
            }
        }
    }

    builder
        .build()
        .map_err(|error| format!("创建探测客户端失败：{error}"))
}

#[cfg(windows)]
fn describe_probe_error(error: &reqwest::Error) -> String {
    let mut text = error.to_string();
    let mut source = std::error::Error::source(error);
    while let Some(cause) = source {
        text.push_str(&format!(" <- {cause}"));
        source = cause.source();
    }
    text
}

// ---------------------------------------------------------------------------
// 测试
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn mirror_config() -> NetworkConfig {
        NetworkConfig {
            source: SourceConfig {
                mode: SourceMode::Mirror,
                github_prefix: String::new(),
            },
            ..NetworkConfig::default()
        }
    }

    fn env_value<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
        pairs
            .iter()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value.as_str())
    }

    #[test]
    fn default_is_direct_with_system_proxy() {
        let config = NetworkConfig::default();
        assert_eq!(config.proxy.mode, ProxyMode::System);
        assert_eq!(config.source.mode, SourceMode::Direct);
        assert!(env_pairs(&config).is_empty());
    }

    #[test]
    fn mirror_mode_sets_node_go_rust_and_python() {
        let pairs = env_pairs(&mirror_config());
        assert_eq!(
            env_value(&pairs, "MISE_NODE_MIRROR_URL"),
            Some(PRESET_NODE_MIRROR)
        );
        assert_eq!(
            env_value(&pairs, "MISE_GO_DOWNLOAD_MIRROR"),
            Some(PRESET_GO_MIRROR)
        );
        assert_eq!(
            env_value(&pairs, "RUSTUP_DIST_SERVER"),
            Some(PRESET_RUST_DIST)
        );
        assert_eq!(
            env_value(&pairs, "RUSTUP_UPDATE_ROOT"),
            Some(PRESET_RUST_UPDATE)
        );

        let rules = env_value(&pairs, "MISE_URL_REPLACEMENTS").expect("url replacements");
        let parsed: serde_json::Value = serde_json::from_str(rules).expect("json");
        assert_eq!(
            parsed[PYTHON_RELEASE_PREFIX],
            serde_json::json!(PRESET_PYTHON_MIRROR)
        );
    }

    #[test]
    fn direct_mode_injects_nothing() {
        let mut config = mirror_config();
        config.source.mode = SourceMode::Direct;
        assert!(env_pairs(&config).is_empty());
    }

    #[test]
    fn per_tool_direct_override_drops_that_mirror_only() {
        let mut config = mirror_config();
        config.overrides.insert(
            "node".to_string(),
            ToolOverride {
                mode: OverrideMode::Direct,
                url: String::new(),
            },
        );
        let pairs = env_pairs(&config);
        assert_eq!(env_value(&pairs, "MISE_NODE_MIRROR_URL"), None);
        assert_eq!(
            env_value(&pairs, "MISE_GO_DOWNLOAD_MIRROR"),
            Some(PRESET_GO_MIRROR)
        );
    }

    #[test]
    fn custom_override_wins_over_preset() {
        let mut config = mirror_config();
        config.overrides.insert(
            "go".to_string(),
            ToolOverride {
                mode: OverrideMode::Custom,
                url: "https://mirror.corp.example/golang".to_string(),
            },
        );
        let pairs = env_pairs(&config);
        assert_eq!(
            env_value(&pairs, "MISE_GO_DOWNLOAD_MIRROR"),
            Some("https://mirror.corp.example/golang")
        );
    }

    #[test]
    fn github_custom_override_works_in_direct_mode() {
        let mut config = NetworkConfig::default();
        config.overrides.insert(
            "github".to_string(),
            ToolOverride {
                mode: OverrideMode::Custom,
                url: "https://gh-proxy.com".to_string(),
            },
        );
        let pairs = env_pairs(&config);
        let rules = env_value(&pairs, "MISE_URL_REPLACEMENTS").expect("url replacements");
        let parsed: serde_json::Value = serde_json::from_str(rules).expect("json");
        assert_eq!(
            parsed[GITHUB_RELEASE_PREFIX],
            serde_json::json!("https://gh-proxy.com/https://github.com/")
        );
    }

    #[test]
    fn per_tool_mirror_works_even_when_global_is_direct() {
        let mut config = NetworkConfig::default();
        config.overrides.insert(
            "node".to_string(),
            ToolOverride {
                mode: OverrideMode::Mirror,
                url: String::new(),
            },
        );
        let pairs = env_pairs(&config);
        assert_eq!(
            env_value(&pairs, "MISE_NODE_MIRROR_URL"),
            Some(PRESET_NODE_MIRROR)
        );
        // 其他工具仍走官方源。
        assert_eq!(env_value(&pairs, "MISE_GO_DOWNLOAD_MIRROR"), None);
    }

    #[test]
    fn github_prefix_replaces_python_rule_instead_of_stacking() {
        let mut config = mirror_config();
        config.source.github_prefix = "https://gh-proxy.com".to_string();
        let pairs = env_pairs(&config);
        let rules = env_value(&pairs, "MISE_URL_REPLACEMENTS").expect("url replacements");
        let parsed: serde_json::Value = serde_json::from_str(rules).expect("json");

        // 只保留 GitHub 前缀规则：两条规则可能命中同一个 URL，而 mise 只取第一条。
        assert_eq!(
            parsed[GITHUB_RELEASE_PREFIX],
            serde_json::json!("https://gh-proxy.com/https://github.com/")
        );
        assert!(parsed.get(PYTHON_RELEASE_PREFIX).is_none());
    }

    #[test]
    fn custom_proxy_sets_upper_and_lower_case() {
        let mut config = NetworkConfig::default();
        config.proxy = ProxyConfig {
            mode: ProxyMode::Custom,
            url: "http://127.0.0.1:7890".to_string(),
            no_proxy: "localhost".to_string(),
        };
        let mut command = crate::process::hidden_command("mise");
        apply(&mut command, &config);
        let envs: Vec<(String, String)> = command
            .get_envs()
            .map(|(key, value)| {
                (
                    key.to_string_lossy().to_string(),
                    value
                        .map(|v| v.to_string_lossy().to_string())
                        .unwrap_or_default(),
                )
            })
            .collect();
        // Windows 的环境变量名不区分大小写，std 会把大小写变体合并成一条，
        // 因此这里按不区分大小写匹配，而不是要求两条都在。
        let has = |key: &str, value: &str| {
            envs.iter()
                .any(|(name, current)| name.eq_ignore_ascii_case(key) && current == value)
        };
        assert!(has("HTTPS_PROXY", "http://127.0.0.1:7890"));
        assert!(has("NO_PROXY", "localhost"));
    }

    #[test]
    fn proxy_none_removes_inherited_variables() {
        let mut config = NetworkConfig::default();
        config.proxy.mode = ProxyMode::None;
        let mut command = crate::process::hidden_command("mise");
        apply(&mut command, &config);
        let removed: Vec<String> = command
            .get_envs()
            .filter(|(_, value)| value.is_none())
            .map(|(key, _)| key.to_string_lossy().to_string())
            .collect();
        assert!(removed
            .iter()
            .any(|name| name.eq_ignore_ascii_case("HTTPS_PROXY")));
        assert!(removed
            .iter()
            .any(|name| name.eq_ignore_ascii_case("HTTP_PROXY")));
    }

    #[test]
    fn validate_rejects_non_http_proxy() {
        let mut config = NetworkConfig::default();
        config.proxy = ProxyConfig {
            mode: ProxyMode::Custom,
            url: "socks5://127.0.0.1:7891".to_string(),
            no_proxy: String::new(),
        };
        let error = validate(&config).expect_err("socks 不支持");
        assert!(error.contains("http://"));
    }

    #[test]
    fn validate_rejects_unknown_tool_override() {
        let mut config = NetworkConfig::default();
        config.overrides.insert(
            "cobol".to_string(),
            ToolOverride {
                mode: OverrideMode::Mirror,
                url: String::new(),
            },
        );
        assert!(validate(&config).is_err());
    }

    #[test]
    fn plan_marks_java_as_proxy_only() {
        let rows = plan(&mirror_config());
        let java = rows.iter().find(|row| row.id == "java").expect("java row");
        assert!(!java.supported);
        assert_eq!(java.effective, "仅代理");
        assert!(java.url.is_none());

        let node = rows.iter().find(|row| row.id == "node").expect("node row");
        assert!(node.supported);
        assert!(node.effective.contains("npmmirror"));
    }

    #[test]
    fn plan_reports_github_prefix_as_covering_python() {
        let mut config = mirror_config();
        config.source.github_prefix = "https://gh-proxy.com/".to_string();
        let rows = plan(&config);
        let python = rows
            .iter()
            .find(|row| row.id == "python")
            .expect("python row");
        assert_eq!(python.effective, "GitHub 加速前缀");
        let github = rows
            .iter()
            .find(|row| row.id == "github")
            .expect("github row");
        assert_eq!(github.url.as_deref(), Some("https://gh-proxy.com/"));
    }

    #[test]
    fn load_missing_file_returns_default() {
        let dir = std::env::temp_dir().join(format!("mise-ui-net-{}", std::process::id()));
        let path = dir.join("network.json");
        let loaded = load(&path).expect("load");
        assert_eq!(loaded.config, NetworkConfig::default());
        assert!(!loaded.recovered);
    }

    #[test]
    fn load_corrupt_file_recovers_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("mise-ui-net-corrupt-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("dir");
        let path = dir.join("network.json");
        fs::write(&path, "{not json").expect("write");
        let loaded = load(&path).expect("load");
        assert!(loaded.recovered);
        assert_eq!(fs::read_to_string(&path).expect("still there"), "{not json");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn probe_targets_cover_current_and_mirror_groups() {
        let targets = probe_targets(&NetworkConfig::default());
        assert!(targets
            .iter()
            .any(|t| t.id == "mise" && t.group == "current"));
        assert!(targets
            .iter()
            .any(|t| t.id == "node" && t.group == "mirror"));
        assert!(targets
            .iter()
            .any(|t| t.id == "rust" && t.group == "mirror"));
        // java 没有镜像，不应出现在探测表里。
        assert!(!targets.iter().any(|t| t.id == "java"));
    }

    #[test]
    fn probe_targets_do_not_duplicate_the_same_url() {
        let mut config = mirror_config();
        config.source.github_prefix = "https://gh-proxy.com/".to_string();
        let targets = probe_targets(&config);
        let mut urls: Vec<&str> = targets.iter().map(|t| t.url.as_str()).collect();
        let total = urls.len();
        urls.sort_unstable();
        urls.dedup();
        assert_eq!(urls.len(), total, "同一地址只应探测一次");
    }

    #[test]
    fn save_then_load_roundtrip() {
        let dir = std::env::temp_dir().join(format!("mise-ui-net-save-{}", std::process::id()));
        let path = dir.join("network.json");
        let config = mirror_config();
        save(&path, &config).expect("save");
        let loaded = load(&path).expect("load");
        assert_eq!(loaded.config, config);
        fs::remove_dir_all(&dir).ok();
    }
}
