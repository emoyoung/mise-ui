//! mise 自身的一键安装（M6-03 / ADR-0034）。
//!
//! **为什么不用 WinGet**：WinGet 装的 mise 只能靠 `winget upgrade` 更新，`mise
//! self-update` 不可用（ADR-0022 的分派表）。而 GitHub 官方 zip 解压到
//! `%LOCALAPPDATA%\mise\bin` 后就是 standalone 安装，`self_update_available = true`，
//! 用户此后可以用 `mise self-update` 自己升级。这就是把 WinGet 移出推荐位的理由。
//!
//! 安全边界（改动前先读）：
//! - 只从 `github.com/jdx/mise` 的官方 release 下载；哈希取自 GitHub Release API 的
//!   `digest` 字段，边下载边算 SHA-256，不匹配就删文件并报错，**不安装未校验的产物**。
//! - 目标位置已有 `mise.exe` 时**拒绝执行**，绝不覆盖用户已有的 mise。
//! - 不执行下载物；只解压出 `mise/bin/mise.exe` 与 `mise/bin/mise-shim.exe` 两个条目。
//! - PATH 只在**用户级**追加一次，不写系统级，不改其它环境变量。
//!
//! 纯逻辑（选资产、路径合并、路径规范化）与 IO 分开，前者可单测。

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::Error;

/// GitHub Release API：只取最新一条，不带分页。
#[cfg(windows)]
const RELEASE_API: &str = "https://api.github.com/repos/jdx/mise/releases/latest";
/// mise 官方 CDN。它同时提供 `VERSION`、`SHASUMS256.txt` 与 release 归档，
/// 因此国内网络可以完全绕开 GitHub（`mise.jdx.dev` 是官方第一方域名）。
#[cfg(windows)]
const CDN_BASE: &str = "https://mise.jdx.dev";
#[cfg(windows)]
const CDN_VERSION_URL: &str = "https://mise.jdx.dev/VERSION";
#[cfg(windows)]
const USER_AGENT: &str = "mise-ui/0.1.0 (+https://github.com/emoyoung/mise-ui)";

/// 安装后必须存在的两个可执行文件（zip 内的条目名）。
#[cfg(windows)]
const ENTRY_EXE: &str = "mise/bin/mise.exe";
#[cfg(windows)]
const ENTRY_SHIM: &str = "mise/bin/mise-shim.exe";

/// 一个可下载的官方产物。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAsset {
    pub name: String,
    pub url: String,
    /// 官方 `digest` 去掉 `sha256:` 前缀后的 64 位十六进制。
    pub sha256: String,
    pub bytes: u64,
}

/// 官方最新 release 的解析结果。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MiseRelease {
    /// 去掉前导 `v` 的版本号，例如 `2026.12.5`。
    pub version: String,
    pub assets: Vec<ReleaseAsset>,
}

/// 一键安装的计划。**先给用户看，再执行**（与其它写入类操作同一套规矩）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadPlan {
    pub version: String,
    pub asset: ReleaseAsset,
    /// `%LOCALAPPDATA%`：zip 内的 `mise/bin/...` 解压到这里。
    pub install_root: PathBuf,
    /// `%LOCALAPPDATA%\mise\bin`：要追加进 PATH 的目录。
    pub bin_dir: PathBuf,
    pub exe_path: PathBuf,
    /// 目标位置是否已有 mise.exe。为 true 时执行会被拒绝。
    pub already_installed: bool,
    /// 用户级 PATH 是否已经包含 bin_dir。
    pub path_contains_bin: bool,
    /// 用户级 PATH 的当前原文，用于界面展示与合并。
    pub current_path: String,
    /// 实际使用的下载通道：`cdn`（官方 CDN）或 `github`（GitHub Release）。
    /// 界面要显示它——「为什么这次没走 GitHub」是可解释性的一部分。
    pub source: &'static str,
    /// mise 默认数据目录（未自定义时显示给用户看）。
    pub default_data_dir: PathBuf,
    /// mise 默认配置目录（未自定义时显示给用户看）。
    pub default_config_dir: PathBuf,
}

impl DownloadPlan {
    /// 目标位置已有 mise 时的拒绝原因；可以执行时返回 None。
    pub fn blocked_reason(&self) -> Option<String> {
        if self.already_installed {
            Some(format!(
                "{} 已存在，不会覆盖已有安装。要重装请先自行移除。",
                self.exe_path.display()
            ))
        } else {
            None
        }
    }
}

/// 当前主机架构在 mise 产物命名里的写法。
pub fn host_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x64"
    }
}

/// 从 release 里挑出当前平台该用的 zip。
///
/// 只接受带 `sha256` 的资产：拿不到官方哈希就不装，宁可失败也不装未校验的二进制。
pub fn pick_asset(release: &MiseRelease, arch: &str) -> Option<ReleaseAsset> {
    let exact = format!("mise-v{}-windows-{arch}.zip", release.version);
    release
        .assets
        .iter()
        .find(|a| a.name == exact && !a.sha256.is_empty())
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.ends_with(&format!("windows-{arch}.zip")) && !a.sha256.is_empty())
        })
        .cloned()
}

/// 解析 GitHub Release API 的 JSON。缺少 `tag_name` 或没有任何带哈希的资产即报错。
pub fn parse_release(json: &serde_json::Value) -> Result<MiseRelease, Error> {
    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| Error::Download {
            context: "解析 mise release".to_string(),
            message: "响应里没有 tag_name".to_string(),
        })?;
    let version = tag.trim_start_matches('v').to_string();

    let mut assets = Vec::new();
    for asset in json
        .get("assets")
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or(&[])
    {
        let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let url = asset
            .get("browser_download_url")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let digest = asset.get("digest").and_then(|v| v.as_str()).unwrap_or("");
        let bytes = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        // GitHub 的 digest 形如 `sha256:<hex>`；没有它就无法校验，直接跳过。
        let sha256 = match digest.strip_prefix("sha256:") {
            Some(hex) if hex.len() == 64 => hex.to_ascii_lowercase(),
            _ => continue,
        };
        if name.is_empty() || url.is_empty() {
            continue;
        }
        assets.push(ReleaseAsset {
            name: name.to_string(),
            url: url.to_string(),
            sha256,
            bytes,
        });
    }

    if assets.is_empty() {
        return Err(Error::Download {
            context: "解析 mise release".to_string(),
            message: "没有任何带 sha256 的资产，拒绝安装未校验的产物".to_string(),
        });
    }
    Ok(MiseRelease { version, assets })
}

/// zip 内的 `mise/bin/...` 解压到给定根目录，因此 bin 目录是它的子路径。
/// 默认根是 `%LOCALAPPDATA%`，用户可在设置里换成任意绝对路径（M10-02）。
pub fn paths_for(install_root: &Path) -> (PathBuf, PathBuf, PathBuf) {
    let bin_dir = install_root.join("mise").join("bin");
    let exe_path = bin_dir.join("mise.exe");
    (install_root.to_path_buf(), bin_dir, exe_path)
}

/// 把 bin_dir 合并进 PATH 原文。
///
/// - 已包含（大小写不敏感、忽略首尾空白与末尾分号）→ 返回 `None`，调用方据此跳过写注册表。
/// - 否则返回追加后的完整字符串，保留原有顺序与写法。
pub fn merge_path(existing: &str, bin_dir: &str) -> Option<String> {
    let wanted = normalize(bin_dir);
    let has = existing
        .split(';')
        .map(|part| normalize(part))
        .any(|part| !part.is_empty() && part == wanted);
    if has {
        return None;
    }
    let trimmed = existing.trim_end_matches(';').trim_end();
    if trimmed.is_empty() {
        Some(bin_dir.to_string())
    } else {
        Some(format!("{trimmed};{bin_dir}"))
    }
}

/// 比较用的规范形式：去空白、反斜杠统一、小写、去末尾分隔符。
fn normalize(path: &str) -> String {
    path.trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

/// 本应用自己的下载请求使用哪个代理。
///
/// reqwest 0.13 不再自动读 `HTTP(S)_PROXY`，必须显式配置。这里改为读网络配置：
/// 「不使用代理」时不能再偷偷用系统变量，否则用户关不掉一个坏代理。
#[cfg(windows)]
fn env_proxy() -> Option<String> {
    crate::network::proxy_url()
}

/// 把 reqwest 的错误连同底层原因串成一行——只写「error sending request」等于没写。
#[cfg(windows)]
fn describe(error: &reqwest::Error) -> String {
    let mut text = error.to_string();
    let mut source = std::error::Error::source(error);
    while let Some(cause) = source {
        text.push_str(&format!(" <- {cause}"));
        source = cause.source();
    }
    text
}

/// 统一的客户端构造：带 UA、超时，并在环境变量给了代理时显式使用。
#[cfg(windows)]
fn build_client(timeout: std::time::Duration) -> Result<reqwest::blocking::Client, Error> {
    let mut builder = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        // 走 HTTP/1.1：经 HTTP 代理 CONNECT 隧道时，部分代理对 h2 的 ALPN 协商处理不当，
        // 表现为「connection closed before message completed」。curl 默认 HTTP/1.1 可正常下载。
        .http1_only();
    if let Some(proxy) = env_proxy() {
        builder = builder.proxy(reqwest::Proxy::all(&proxy).map_err(|e| Error::Download {
            context: "配置代理".to_string(),
            message: format!("{proxy}: {e}"),
        })?);
    } else if crate::network::active().proxy.mode == crate::network::ProxyMode::None {
        // 用户显式关掉代理时，不能让底层客户端再去环境里捡一个。
        builder = builder.no_proxy();
    }
    builder.build().map_err(|e| Error::Download {
        context: "创建下载客户端".to_string(),
        message: e.to_string(),
    })
}

/// GitHub 加速前缀（仅在国内镜像模式下生效）。空串表示不使用。
#[cfg(windows)]
fn github_prefix() -> String {
    let config = crate::network::active();
    if config.source.mode != crate::network::SourceMode::Mirror {
        return String::new();
    }
    let prefix = config.source.github_prefix.trim();
    if prefix.is_empty() {
        String::new()
    } else if prefix.ends_with('/') {
        prefix.to_string()
    } else {
        format!("{prefix}/")
    }
}

/// 给 GitHub 地址套上加速前缀。前缀为空时原样返回。
#[cfg(windows)]
fn via_prefix(url: &str, prefix: &str) -> String {
    if prefix.is_empty() {
        url.to_string()
    } else {
        format!("{prefix}{url}")
    }
}

/// 解析 `SHASUMS256.txt`：格式是 `{64 位十六进制}  ./{文件名}`。
///
/// 官方 CDN 的校验文件不带 `sha256:` 前缀，与 GitHub API 的 `digest` 字段不同，
/// 因此不能复用同一套解析。
pub fn parse_shasums(text: &str, file_name: &str) -> Option<String> {
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next().unwrap_or("").trim_start_matches("./");
        if name == file_name && hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

/// 从官方 CDN 取最新版本：`VERSION` → `SHASUMS256.txt` → 组装资产。
///
/// 这条通道不需要 GitHub API，也不需要 GitHub 下载；校验和仍来自官方域名。
#[cfg(windows)]
pub fn fetch_cdn_release(timeout_secs: u64) -> Result<MiseRelease, Error> {
    let client = build_client(std::time::Duration::from_secs(timeout_secs))?;

    let response = client
        .get(CDN_VERSION_URL)
        .send()
        .map_err(|e| Error::Download {
            context: "查询 mise 最新版本（官方 CDN）".to_string(),
            message: describe(&e),
        })?;
    if !response.status().is_success() {
        return Err(Error::Download {
            context: "查询 mise 最新版本（官方 CDN）".to_string(),
            message: format!("HTTP {}", response.status().as_u16()),
        });
    }
    let version = response.text().unwrap_or_default().trim().to_string();
    if version.is_empty()
        || !version.chars().all(|c| c.is_ascii_digit() || c == '.')
        || !version.contains('.')
    {
        return Err(Error::Download {
            context: "查询 mise 最新版本（官方 CDN）".to_string(),
            message: format!("VERSION 返回了无法识别的版本号：{version:?}"),
        });
    }

    let arch = host_arch();
    let name = format!("mise-v{version}-windows-{arch}.zip");
    let sha_url = format!("{CDN_BASE}/v{version}/SHASUMS256.txt");
    let sha_response = client.get(&sha_url).send().map_err(|e| Error::Download {
        context: "读取 mise 校验和".to_string(),
        message: describe(&e),
    })?;
    if !sha_response.status().is_success() {
        return Err(Error::Download {
            context: "读取 mise 校验和".to_string(),
            message: format!("HTTP {}", sha_response.status().as_u16()),
        });
    }
    let text = sha_response.text().unwrap_or_default();
    let sha256 = parse_shasums(&text, &name).ok_or_else(|| Error::Download {
        context: "读取 mise 校验和".to_string(),
        message: format!("SHASUMS256.txt 里没有 {name}"),
    })?;

    let url = format!("{CDN_BASE}/v{version}/{name}");
    // 体积只用于计划里的「下载 xx MB」；拿不到就退回 0，界面不显示体积而不是显示 0 B。
    let bytes = client
        .head(&url)
        .send()
        .ok()
        .and_then(|response| response.content_length())
        .unwrap_or(0);

    Ok(MiseRelease {
        version: version.clone(),
        assets: vec![ReleaseAsset {
            name: name.clone(),
            url,
            sha256,
            bytes,
        }],
    })
}

/// 拉取官方最新 release（GitHub 通道，CDN 不可用时的回退）。
#[cfg(windows)]
pub fn fetch_latest_release(timeout_secs: u64) -> Result<MiseRelease, Error> {
    let client = build_client(std::time::Duration::from_secs(timeout_secs))?;
    let prefix = github_prefix();
    let api = via_prefix(RELEASE_API, &prefix);

    let response = client.get(&api).send().map_err(|e| Error::Download {
        context: "查询 mise 最新版本".to_string(),
        message: format!(
            "{}（若本机访问 github.com 需代理，请在「设置 → 网络」配置代理或国内镜像）",
            describe(&e)
        ),
    })?;

    let status = response.status();
    if !status.is_success() {
        return Err(Error::Download {
            context: "查询 mise 最新版本".to_string(),
            message: format!("GitHub 返回 HTTP {}", status.as_u16()),
        });
    }

    let json: serde_json::Value = response.json().map_err(|e| Error::Download {
        context: "解析 mise release".to_string(),
        message: e.to_string(),
    })?;
    let mut release = parse_release(&json)?;
    // 资产地址也指向 github.com，前缀必须一并套上，否则「查询走了代理、下载没走」。
    if !prefix.is_empty() {
        for asset in &mut release.assets {
            asset.url = via_prefix(&asset.url, &prefix);
        }
    }
    Ok(release)
}

/// 组装计划：官方 CDN 优先 → GitHub 回退 → 选资产 → 算路径。
///
/// 先 CDN 的理由：`mise.jdx.dev` 是官方域名，不依赖 GitHub API 的可用性；
/// 两条通道都返回官方校验和，回退不降低安全性。
#[cfg(windows)]
pub fn plan(local_appdata: &Path, current_path: &str) -> Result<DownloadPlan, Error> {
    plan_in(local_appdata, None, current_path)
}

/// 与 `plan` 相同，但可以指定解压根目录（M10-02）。
///
/// `install_root` 为空时用平台默认（`local_appdata`）。zip 内固定是
/// `mise/bin/...`，所以换根目录只是换解压目标，bin 目录仍由 `paths_for` 推导。
#[cfg(windows)]
pub fn plan_in(
    local_appdata: &Path,
    install_root: Option<&Path>,
    current_path: &str,
) -> Result<DownloadPlan, Error> {
    let (release, source) = match fetch_cdn_release(30) {
        Ok(release) => (release, "cdn"),
        Err(cdn_error) => match fetch_latest_release(30) {
            Ok(release) => (release, "github"),
            Err(github_error) => {
                return Err(Error::Download {
                    context: "查询 mise 最新版本".to_string(),
                    message: format!("官方 CDN 失败：{cdn_error}；GitHub 也失败：{github_error}"),
                })
            }
        },
    };

    let asset = pick_asset(&release, host_arch()).ok_or_else(|| Error::Download {
        context: "选择 mise 产物".to_string(),
        message: format!(
            "{} 没有适用于 windows-{} 的 zip 产物",
            release.version,
            host_arch()
        ),
    })?;
    let (install_root, bin_dir, exe_path) = paths_for(install_root.unwrap_or(local_appdata));
    let already_installed = exe_path.exists();
    let path_contains_bin = merge_path(current_path, &bin_dir.to_string_lossy()).is_none();
    // 平台默认值：只用于界面展示「不自定义时会落在哪」，不写进配置。
    let default_data_dir = local_appdata.join("mise");
    let default_config_dir = local_appdata
        .parent()
        .and_then(Path::parent)
        .map(|home| home.join(".config").join("mise"))
        .unwrap_or_else(|| PathBuf::from(".config").join("mise"));

    Ok(DownloadPlan {
        version: release.version,
        asset,
        install_root,
        bin_dir,
        exe_path,
        already_installed,
        path_contains_bin,
        current_path: current_path.to_string(),
        source,
        default_data_dir,
        default_config_dir,
    })
}

/// 下载并校验 SHA-256。校验失败会删除文件。
///
/// 两条传输通道：优先 `reqwest`（能给出字节级进度，并使用系统代理设置），失败时
/// 回退到 Windows 自带的 `curl.exe`。回退不是防御性代码，是实测结论：在经 HTTP
/// 代理访问 github.com 的环境里，reqwest 会在拿到响应头之前被代理断连
/// （`connection closed before message completed`），而同一代理下 `curl.exe` 能正常
/// 下完 91 MB。两条通道都走同一套 SHA-256 校验，回退不降低安全性。
///
/// `on_progress(已接收字节, 总字节)`；走 curl 时只在结束时回调一次。
#[cfg(windows)]
pub fn download_and_verify(
    asset: &ReleaseAsset,
    dest: &Path,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<(), Error> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| Error::Io {
            context: format!("创建下载目录 {}", parent.display()),
            source: e,
        })?;
    }

    match fetch_with_reqwest(asset, dest, on_progress) {
        Ok(()) => {}
        Err(primary) => {
            fetch_with_curl(asset, dest, on_progress).map_err(|fallback| Error::Download {
                context: format!("下载 {}", asset.name),
                message: format!("{primary}；回退 curl 也失败：{fallback}"),
            })?;
        }
    }

    verify_file(asset, dest)
}

/// 主通道：reqwest 流式下载，边下边报进度（不在这里校验）。
#[cfg(windows)]
fn fetch_with_reqwest(
    asset: &ReleaseAsset,
    dest: &Path,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<(), Error> {
    use std::io::{Read, Write};

    let client = build_client(std::time::Duration::from_secs(600))?;
    let mut response = client.get(&asset.url).send().map_err(|e| Error::Download {
        context: format!("下载 {}", asset.name),
        message: format!(
            "{}（若本机访问 github.com 需代理，请设置 HTTPS_PROXY）",
            describe(&e)
        ),
    })?;

    let status = response.status();
    if !status.is_success() {
        return Err(Error::Download {
            context: format!("下载 {}", asset.name),
            message: format!("HTTP {}", status.as_u16()),
        });
    }

    let total = response.content_length().unwrap_or(asset.bytes);
    let mut file = std::fs::File::create(dest).map_err(|e| Error::Io {
        context: format!("创建 {}", dest.display()),
        source: e,
    })?;
    let mut received: u64 = 0;
    let mut buffer = vec![0u8; 64 * 1024];

    loop {
        let read = response.read(&mut buffer).map_err(|e| Error::Download {
            context: format!("读取 {}", asset.name),
            message: describe_io(&e),
        })?;
        if read == 0 {
            break;
        }
        file.write_all(&buffer[..read]).map_err(|e| Error::Io {
            context: format!("写入 {}", dest.display()),
            source: e,
        })?;
        received += read as u64;
        on_progress(received, total);
    }
    Ok(())
}

/// 回退通道：系统自带 `curl.exe`。参数用数组传递，不拼 shell 字符串。
#[cfg(windows)]
fn fetch_with_curl(
    asset: &ReleaseAsset,
    dest: &Path,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<(), Error> {
    let curl = curl_exe().ok_or_else(|| Error::Download {
        context: format!("下载 {}", asset.name),
        message: "系统没有 curl.exe，无法回退下载".to_string(),
    })?;

    let mut command = crate::process::hidden_command(curl);
    command
        .arg("--silent")
        .arg("--show-error")
        .arg("--location")
        .arg("--fail")
        .arg("--retry")
        .arg("2")
        .arg("--output")
        .arg(dest)
        .arg(&asset.url);
    if let Some(proxy) = env_proxy() {
        command.arg("--proxy").arg(proxy);
    }

    // 与 reqwest 通道使用同一套代理/镜像配置；`ProxyMode::None` 时这里会移除
    // 继承来的代理变量，避免 curl 悄悄走一个用户已经关掉的代理。
    crate::network::apply_active(&mut command);

    let output = command.output().map_err(|e| Error::Io {
        context: "运行 curl".to_string(),
        source: e,
    })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(Error::Download {
            context: format!("下载 {}", asset.name),
            message: format!("curl 退出码 {:?}：{}", output.status.code(), stderr.trim()),
        });
    }

    let size = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
    on_progress(size, asset.bytes.max(size));
    Ok(())
}

#[cfg(windows)]
fn curl_exe() -> Option<PathBuf> {
    // Windows 10 1803+ 自带；优先用系统目录，避免 PATH 上出现同名的其它实现。
    let system = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
    let candidate = Path::new(&system).join("System32").join("curl.exe");
    if candidate.exists() {
        Some(candidate)
    } else {
        None
    }
}

/// 校验文件哈希；不匹配时删除，避免留下未校验的产物。
#[cfg(windows)]
fn verify_file(asset: &ReleaseAsset, dest: &Path) -> Result<(), Error> {
    use sha2::{Digest, Sha256};
    use std::io::Read;

    let mut file = std::fs::File::open(dest).map_err(|e| Error::Io {
        context: format!("打开 {}", dest.display()),
        source: e,
    })?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|e| Error::Io {
            context: format!("读取 {}", dest.display()),
            source: e,
        })?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let actual = hex::encode(hasher.finalize());

    if actual != asset.sha256.to_ascii_lowercase() {
        let _ = std::fs::remove_file(dest);
        return Err(Error::Download {
            context: format!("校验 {}", asset.name),
            message: format!(
                "SHA-256 不匹配（期望 {}，实际 {actual}），已删除下载文件",
                asset.sha256
            ),
        });
    }
    Ok(())
}

/// `std::io::Error` 的错误链，用于让「读取失败」也有可诊断的原文。
#[cfg(windows)]
fn describe_io(error: &std::io::Error) -> String {
    format!("{error}")
}

/// 解压 `mise/bin/mise.exe` 与 `mise/bin/mise-shim.exe`。
///
/// 只认这两个条目名，不按目录整体解压，避免 zip 里出现意外路径时写到别处。
#[cfg(windows)]
pub fn extract_bin(zip_path: &Path, plan: &DownloadPlan) -> Result<(), Error> {
    if plan.exe_path.exists() {
        return Err(Error::InvalidArgument {
            message: format!("{} 已存在，拒绝覆盖", plan.exe_path.display()),
        });
    }

    let file = std::fs::File::open(zip_path).map_err(|e| Error::Io {
        context: format!("打开 {}", zip_path.display()),
        source: e,
    })?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| Error::Download {
        context: "读取 zip".to_string(),
        message: e.to_string(),
    })?;

    std::fs::create_dir_all(&plan.bin_dir).map_err(|e| Error::Io {
        context: format!("创建 {}", plan.bin_dir.display()),
        source: e,
    })?;

    let mut wrote_exe = false;
    for entry_name in [ENTRY_EXE, ENTRY_SHIM] {
        let mut entry = match archive.by_name(entry_name) {
            Ok(entry) => entry,
            // shim 缺失不算失败：老版本 zip 可能没有它。
            Err(_) if entry_name == ENTRY_SHIM => continue,
            Err(_) => {
                return Err(Error::Download {
                    context: "解压 mise".to_string(),
                    message: format!("zip 里没有 {entry_name}"),
                })
            }
        };
        let target = if entry_name == ENTRY_EXE {
            plan.exe_path.clone()
        } else {
            plan.bin_dir.join("mise-shim.exe")
        };
        let mut out = std::fs::File::create(&target).map_err(|e| Error::Io {
            context: format!("创建 {}", target.display()),
            source: e,
        })?;
        std::io::copy(&mut entry, &mut out).map_err(|e| Error::Io {
            context: format!("写入 {}", target.display()),
            source: e,
        })?;
        if entry_name == ENTRY_EXE {
            wrote_exe = true;
        }
    }

    if !wrote_exe {
        return Err(Error::Download {
            context: "解压 mise".to_string(),
            message: "没有写出 mise.exe".to_string(),
        });
    }
    Ok(())
}

/// 非 Windows 平台的占位：一键安装只支持 Windows（要写用户级 PATH）。
/// 保留同名函数是为了让调用方与测试在 Linux/macOS 上仍能编译。
#[cfg(not(windows))]
mod unsupported {
    use super::{DownloadPlan, Error, MiseRelease, ReleaseAsset};
    use std::path::Path;

    fn reason() -> Error {
        Error::InvalidArgument {
            message: "一键安装目前只支持 Windows".to_string(),
        }
    }

    pub fn fetch_latest_release(_timeout_secs: u64) -> Result<MiseRelease, Error> {
        Err(reason())
    }

    pub fn plan(_local_appdata: &Path, _current_path: &str) -> Result<DownloadPlan, Error> {
        Err(reason())
    }

    pub fn plan_in(
        _local_appdata: &Path,
        _install_root: Option<&Path>,
        _current_path: &str,
    ) -> Result<DownloadPlan, Error> {
        Err(reason())
    }

    pub fn download_and_verify(
        _asset: &ReleaseAsset,
        _dest: &Path,
        _on_progress: &mut dyn FnMut(u64, u64),
    ) -> Result<(), Error> {
        Err(reason())
    }

    pub fn extract_bin(_zip_path: &Path, _plan: &DownloadPlan) -> Result<(), Error> {
        Err(reason())
    }
}

#[cfg(not(windows))]
pub use unsupported::{download_and_verify, extract_bin, fetch_latest_release, plan, plan_in};

/// 读取用户级 PATH（`HKCU\Environment\Path`）。
pub fn read_user_path() -> Result<String, Error> {
    platform_path::read_user_path()
}

/// 把 bin_dir 追加进用户级 PATH。返回是否真的改动过。
pub fn append_user_path(bin_dir: &Path) -> Result<bool, Error> {
    platform_path::append_user_path(&bin_dir.to_string_lossy())
}

/// 写一个用户级环境变量（`HKCU\Environment`），用于让终端与应用看到同一份 mise 数据。
/// 返回是否真的改动过。空值不写。
pub fn set_user_env(name: &str, value: &str) -> Result<bool, Error> {
    platform_path::set_user_env(name, value)
}

#[cfg(windows)]
mod platform_path {
    use super::{merge_path, Error};
    use winreg::enums::{RegType, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::{RegKey, RegValue};

    const ENV_KEY: &str = "Environment";
    const PATH_VALUE: &str = "Path";

    pub fn read_user_path() -> Result<String, Error> {
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(ENV_KEY, KEY_READ)
            .map_err(|e| Error::Io {
                context: "读取用户环境变量".to_string(),
                source: e,
            })?;
        match key.get_raw_value(PATH_VALUE) {
            Ok(value) => Ok(decode(&value.bytes)),
            Err(_) => Ok(String::new()),
        }
    }

    pub fn append_user_path(bin_dir: &str) -> Result<bool, Error> {
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(ENV_KEY, KEY_READ | KEY_WRITE)
            .map_err(|e| Error::Io {
                context: "打开用户环境变量".to_string(),
                source: e,
            })?;

        let (current, vtype) = match key.get_raw_value(PATH_VALUE) {
            Ok(value) => (decode(&value.bytes), value.vtype),
            Err(_) => (String::new(), RegType::REG_EXPAND_SZ),
        };

        let Some(merged) = merge_path(&current, bin_dir) else {
            return Ok(false);
        };

        let value = RegValue {
            bytes: encode(&merged).into(),
            vtype,
        };
        key.set_raw_value(PATH_VALUE, &value)
            .map_err(|e| Error::Io {
                context: "写入用户 PATH".to_string(),
                source: e,
            })?;
        // 不广播的话，资源管理器仍缓存旧环境块，新开的 cmd 也看不到新 PATH。
        broadcast_environment_change();
        Ok(true)
    }

    /// 写一个用户级环境变量（`HKCU\Environment`），用于让终端与应用看到同一份数据。
    pub fn set_user_env(name: &str, value: &str) -> Result<bool, Error> {
        let value = value.trim();
        if value.is_empty() {
            return Ok(false);
        }
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(ENV_KEY, KEY_READ | KEY_WRITE)
            .map_err(|e| Error::Io {
                context: "打开用户环境变量".to_string(),
                source: e,
            })?;
        let current = match key.get_raw_value(name) {
            Ok(existing) => decode(&existing.bytes),
            Err(_) => String::new(),
        };
        if current == value {
            return Ok(false);
        }
        let value = RegValue {
            bytes: encode(value).into(),
            vtype: RegType::REG_EXPAND_SZ,
        };
        key.set_raw_value(name, &value).map_err(|e| Error::Io {
            context: format!("写入用户环境变量 {name}"),
            source: e,
        })?;
        broadcast_environment_change();
        Ok(true)
    }

    /// 通知资源管理器与其他顶层窗口：环境变量变了（M7-29）。
    fn broadcast_environment_change() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
        };
        let target: Vec<u16> = "Environment\0".encode_utf16().collect();
        let mut result: usize = 0;
        // 广播可能遇到无响应的窗口；超时后放弃，不影响变量已经写入的事实。
        unsafe {
            SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                0,
                target.as_ptr() as isize,
                SMTO_ABORTIFHUNG,
                5_000,
                &mut result,
            );
        }
    }

    fn decode(bytes: &[u8]) -> String {
        let mut units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        if units.last() == Some(&0) {
            units.pop();
        }
        String::from_utf16_lossy(&units)
    }

    fn encode(text: &str) -> Vec<u8> {
        let mut bytes: Vec<u8> = text.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        bytes.extend_from_slice(&[0, 0]);
        bytes
    }
}

#[cfg(not(windows))]
mod platform_path {
    use super::Error;

    pub fn read_user_path() -> Result<String, Error> {
        Ok(std::env::var("PATH").unwrap_or_default())
    }

    pub fn append_user_path(_bin_dir: &str) -> Result<bool, Error> {
        Err(Error::InvalidArgument {
            message: "一键安装目前只支持 Windows".to_string(),
        })
    }

    pub fn set_user_env(_name: &str, _value: &str) -> Result<bool, Error> {
        Err(Error::InvalidArgument {
            message: "写入用户环境变量目前只支持 Windows".to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset(name: &str, sha: &str) -> ReleaseAsset {
        ReleaseAsset {
            name: name.to_string(),
            url: format!("https://example.invalid/{name}"),
            sha256: sha.to_string(),
            bytes: 10,
        }
    }

    fn release(assets: Vec<ReleaseAsset>) -> MiseRelease {
        MiseRelease {
            version: "2026.12.5".to_string(),
            assets,
        }
    }

    #[test]
    fn picks_the_windows_zip_not_the_exe() {
        let r = release(vec![
            asset("mise-v2026.12.5-windows-x64.exe", &"a".repeat(64)),
            asset("mise-v2026.12.5-windows-x64.zip", &"b".repeat(64)),
            asset("mise-v2026.12.5-windows-arm64.zip", &"c".repeat(64)),
        ]);
        let picked = pick_asset(&r, "x64").expect("应选中 x64 zip");
        assert_eq!(picked.name, "mise-v2026.12.5-windows-x64.zip");
    }

    #[test]
    fn picks_arm64_when_asked() {
        let r = release(vec![
            asset("mise-v2026.12.5-windows-x64.zip", &"b".repeat(64)),
            asset("mise-v2026.12.5-windows-arm64.zip", &"c".repeat(64)),
        ]);
        assert_eq!(
            pick_asset(&r, "arm64").unwrap().name,
            "mise-v2026.12.5-windows-arm64.zip"
        );
    }

    #[test]
    fn refuses_assets_without_a_digest() {
        let r = release(vec![
            asset("mise-v2026.12.5-windows-x64.zip", ""),
            asset("mise-v2026.12.5-windows-x64.exe", &"d".repeat(64)),
        ]);
        assert!(
            pick_asset(&r, "x64").is_none(),
            "没有官方哈希时不能给出计划"
        );
    }

    #[test]
    fn parses_tag_and_digest() {
        let json = serde_json::json!({
            "tag_name": "v2026.12.5",
            "assets": [
                {
                    "name": "mise-v2026.12.5-windows-x64.zip",
                    "browser_download_url": "https://github.com/jdx/mise/releases/download/v2026.12.5/x.zip",
                    "digest": "sha256:57E7F70BAB97A67AFD7DD599283EFF5782B52F7934E6C4D5912621D955B63D6E",
                    "size": 96267123u64
                },
                { "name": "notes.txt", "browser_download_url": "https://x", "size": 1u64 }
            ]
        });
        let r = parse_release(&json).expect("应解析成功");
        assert_eq!(r.version, "2026.12.5");
        assert_eq!(r.assets.len(), 1, "没有 digest 的资产应被跳过");
        assert_eq!(
            r.assets[0].sha256, "57e7f70bab97a67afd7dd599283eff5782b52f7934e6c4d5912621d955b63d6e",
            "digest 应去掉 sha256: 前缀并转小写"
        );
    }

    #[test]
    fn rejects_release_without_tag() {
        let json = serde_json::json!({ "assets": [] });
        assert!(parse_release(&json).is_err());
    }

    #[test]
    fn bin_dir_lives_under_local_appdata() {
        // 用 Path::join 组合期望值，不写死分隔符——CI 会在 Linux 上跑同一份测试。
        let root = Path::new("C:\\Users\\x\\AppData\\Local");
        let (install_root, bin, exe) = paths_for(root);
        assert_eq!(install_root, root);
        assert_eq!(bin, root.join("mise").join("bin"));
        assert_eq!(exe, root.join("mise").join("bin").join("mise.exe"));
    }

    #[test]
    fn merge_path_appends_once() {
        let bin = "C:\\Users\\x\\AppData\\Local\\mise\\bin";
        assert_eq!(
            merge_path("C:\\Windows", bin),
            Some(format!("C:\\Windows;{bin}"))
        );
    }

    #[test]
    fn merge_path_is_idempotent_and_case_insensitive() {
        let bin = "C:\\Users\\x\\AppData\\Local\\mise\\bin";
        let existing = format!("C:\\Windows;c:/users/x/appdata/local/MISE/bin\\");
        assert_eq!(
            merge_path(&existing, bin),
            None,
            "大小写与分隔符差异不应重复追加"
        );
    }

    #[test]
    fn merge_path_handles_empty_and_trailing_separator() {
        let bin = "C:\\mise\\bin";
        assert_eq!(merge_path("", bin), Some(bin.to_string()));
        assert_eq!(
            merge_path("C:\\Windows;", bin),
            Some(format!("C:\\Windows;{bin}"))
        );
    }

    #[test]
    fn plan_is_blocked_when_mise_already_exists() {
        let plan = DownloadPlan {
            version: "2026.12.5".to_string(),
            asset: asset("mise-v2026.12.5-windows-x64.zip", &"a".repeat(64)),
            install_root: PathBuf::from("C:\\Local"),
            bin_dir: PathBuf::from("C:\\Local\\mise\\bin"),
            exe_path: PathBuf::from("C:\\Local\\mise\\bin\\mise.exe"),
            already_installed: true,
            path_contains_bin: false,
            current_path: String::new(),
            source: "github",
            default_data_dir: PathBuf::from("C:\\Local\\mise"),
            default_config_dir: PathBuf::from("C:\\Users\\dev\\.config\\mise"),
        };
        assert!(plan.blocked_reason().is_some());
    }

    #[test]
    fn parses_official_shasums_file() {
        // 真实格式：`{hash}  ./mise-v2026.12.4-windows-x64.zip`
        let text = "4b031adf70667c5f4bb331bd28d590195ec6a07a693bb602782f9ce3a3187d87  ./mise-v2026.12.4-windows-x64.zip\n\
                     aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  ./mise-v2026.12.4-linux-x64.tar.gz\n";
        assert_eq!(
            parse_shasums(text, "mise-v2026.12.4-windows-x64.zip").as_deref(),
            Some("4b031adf70667c5f4bb331bd28d590195ec6a07a693bb602782f9ce3a3187d87")
        );
    }

    #[test]
    fn shasums_rejects_short_or_missing_entries() {
        let text = "abc  ./mise-v1-windows-x64.zip\n";
        assert!(parse_shasums(text, "mise-v1-windows-x64.zip").is_none());
        assert!(parse_shasums(text, "mise-v2-windows-x64.zip").is_none());
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "需要网络"]
    fn cdn_release_exposes_version_and_checksum() {
        let release = fetch_cdn_release(30).expect("官方 CDN 应返回版本");
        assert!(release.version.split('.').count() >= 2);
        let asset = pick_asset(&release, host_arch()).expect("应选中 windows zip");
        assert_eq!(asset.sha256.len(), 64);
        assert!(asset.url.starts_with("https://mise.jdx.dev/"));
    }

    /// 真实链路：查 release → 选 zip → 下载并校验 → 解压。
    ///
    /// 默认不跑（约 92 MB 下载）。只在**临时目录**里解压，不碰 %LOCALAPPDATA%，
    /// 也不写 PATH——用于验证实现本身，不是安装。
    #[test]
    #[ignore = "需要网络与约 92 MB 下载"]
    fn downloads_and_extracts_the_official_zip() {
        let release = fetch_latest_release(60).expect("查询 mise 最新版本");
        let asset = pick_asset(&release, host_arch()).expect("选中 windows zip");

        let root = std::env::temp_dir().join(format!("mise-ui-verify-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let zip_path = root.join("mise.zip");
        let (install_root, bin_dir, exe_path) = paths_for(&root);
        let plan = DownloadPlan {
            version: release.version.clone(),
            asset: asset.clone(),
            install_root,
            bin_dir,
            exe_path: exe_path.clone(),
            already_installed: false,
            path_contains_bin: false,
            current_path: String::new(),
            source: "github",
            default_data_dir: PathBuf::from("C:\\Local\\mise"),
            default_config_dir: PathBuf::from("C:\\Users\\dev\\.config\\mise"),
        };

        let mut received = 0u64;
        download_and_verify(&asset, &zip_path, &mut |done, _total| received = done)
            .expect("下载并校验 SHA-256");
        assert_eq!(received, asset.bytes, "接收字节数应与官方 size 一致");

        extract_bin(&zip_path, &plan).expect("解压 mise.exe");
        let size = std::fs::metadata(&exe_path).expect("mise.exe 应存在").len();
        assert!(
            size > 100 * 1024 * 1024,
            "解压出的 mise.exe 体积异常：{size} 字节"
        );

        let _ = std::fs::remove_dir_all(&root);
    }
}
