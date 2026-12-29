//! mise 可执行文件的定位与执行。
//!
//! 定位规则按产品约定：优先 `MISE_UI_MISE_BIN`（仅调试用），其次设置里指定的位置，
//! 否则在 PATH 中查找；非 Windows 平台在 PATH 未命中时再补查常规安装目录
//! （macOS 从 Finder 启动的 GUI 应用拿不到终端里的 Homebrew PATH）。
//! 各条路径都必须给出确定状态，不能静默回退到猜测。

use std::env;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::Stdio;

use crate::Error;

/// 调试用覆盖变量；出现在用户文档中时必须标注为「仅调试」。
pub(crate) const BINARY_OVERRIDE_ENV: &str = "MISE_UI_MISE_BIN";

#[derive(Debug)]
pub(crate) struct Output {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
    pub success: bool,
}

pub(crate) fn resolve_binary() -> Result<PathBuf, Error> {
    // 1. 调试覆盖最优先：它必须能强制指定任意一个二进制。
    if let Some(candidate) = env::var_os(BINARY_OVERRIDE_ENV).filter(|value| !value.is_empty()) {
        // 覆盖变量必须决定结果：指向不存在的文件时报错，不落到 PATH 或回退目录。
        return resolve_binary_from(Some(candidate), None, None, &[]);
    }
    // 2. 用户在本应用里指定的安装位置。既然装了，就应该优先用它——
    //    否则「设置里指定了位置」和「实际用的那个」可能不是一回事。
    //    只在文件确实存在时命中，配置指向已删除的目录时继续找 PATH。
    if let Some(path) = crate::location::installed_binary() {
        return Ok(path);
    }
    // 3. PATH，未命中时补查平台常规安装目录（见 `fallback_dirs`）。
    resolve_binary_from(
        None,
        env::var_os("PATH"),
        env::var_os("PATHEXT"),
        &fallback_dirs(),
    )
}

pub(crate) fn resolve_binary_from(
    override_value: Option<OsString>,
    path_value: Option<OsString>,
    pathext: Option<OsString>,
    fallback_dirs: &[PathBuf],
) -> Result<PathBuf, Error> {
    if let Some(candidate) = override_value.filter(|value| !value.is_empty()) {
        let path = PathBuf::from(candidate);
        if path.is_file() {
            return Ok(path);
        }
        return Err(Error::Io {
            context: format!(
                "{BINARY_OVERRIDE_ENV} does not point to a file: {}",
                path.display()
            ),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, "not a file"),
        });
    }

    find_on_path(
        path_value.as_deref(),
        pathext.as_deref(),
        "mise",
        fallback_dirs,
    )
    .ok_or(Error::MiseNotFound)
}

/// 在**当前进程**的 PATH（含平台常规安装目录）里找任意程序
/// （`winget` / `scoop` / `brew` / `mise`）。
///
/// 只读、不执行：M4-03 的「包管理器可用性探测」必须先确认命令存在，再决定给不给。
/// 与 `resolve_binary` 共用回退目录：GUI 启动时 `brew` 同样不在最小 PATH 里。
pub(crate) fn find_program(name: &str) -> Option<PathBuf> {
    find_on_path(
        env::var_os("PATH").as_deref(),
        env::var_os("PATHEXT").as_deref(),
        name,
        &fallback_dirs(),
    )
}

/// 指定 PATH 的探测：单测用，不碰真实环境，也不补查平台回退目录。
pub(crate) fn find_program_in(
    path_value: Option<&OsStr>,
    pathext: Option<&OsStr>,
    name: &str,
) -> Option<PathBuf> {
    find_on_path(path_value, pathext, name, &[])
}

/// 进程 PATH 之外还要补查的常规安装目录。
///
/// macOS 经 Finder/Dock 启动的应用（launchd）只拿到
/// `/usr/bin:/bin:/usr/sbin:/sbin` 这类最小 PATH，终端里能用的
/// `/opt/homebrew/bin`（Apple Silicon）、`/usr/local/bin`（Intel Homebrew）
/// 与 `~/.local/bin`（官方安装脚本）都不在其中。这里作为**兜底**追加在进程 PATH
/// 之后：用户自己 PATH 里的顺序与优先级不变，只在没命中时才轮到它们。
pub(crate) fn fallback_dirs() -> Vec<PathBuf> {
    let home = env::var_os("HOME");
    platform_fallback_dirs(home.as_deref())
}

fn platform_fallback_dirs(home: Option<&OsStr>) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if cfg!(target_os = "macos") {
        dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"].map(PathBuf::from));
    } else if cfg!(target_os = "linux") {
        dirs.extend(["/home/linuxbrew/.linuxbrew/bin", "/usr/local/bin"].map(PathBuf::from));
    }
    if !cfg!(windows) {
        if let Some(home) = home.filter(|value| !value.is_empty()) {
            dirs.push(PathBuf::from(home).join(".local").join("bin"));
        }
    }
    dirs
}

/// `MISE_UI_MISE_BIN` 是否生效（仅调试）。生效时检测不看 PATH，界面必须避免误导。
pub(crate) fn override_active() -> bool {
    env::var_os(BINARY_OVERRIDE_ENV).is_some_and(|value| !value.is_empty())
}

fn find_on_path(
    path_value: Option<&OsStr>,
    pathext: Option<&OsStr>,
    name: &str,
    fallback_dirs: &[PathBuf],
) -> Option<PathBuf> {
    let extensions = extensions(pathext);

    let from_path = path_value
        .map(env::split_paths)
        .into_iter()
        .flatten()
        .filter(|directory| !directory.as_os_str().is_empty());

    from_path
        .chain(fallback_dirs.iter().cloned())
        .find_map(|directory| find_in_directory(&directory, &extensions, name))
}

fn find_in_directory(directory: &Path, extensions: &[OsString], name: &str) -> Option<PathBuf> {
    for extension in extensions {
        let candidate = directory.join(format!("{name}{}", extension.to_string_lossy()));
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    let raw = directory.join(name);
    raw.is_file().then_some(raw)
}

fn extensions(pathext: Option<&OsStr>) -> Vec<OsString> {
    if !cfg!(windows) {
        return vec![OsString::new()];
    }
    pathext
        .map(|value| {
            value
                .to_string_lossy()
                .split(';')
                .filter(|extension| !extension.is_empty())
                .map(OsString::from)
                .collect()
        })
        .unwrap_or_else(|| {
            [".EXE", ".CMD", ".BAT", ".COM"]
                .iter()
                .map(OsString::from)
                .collect()
        })
}

pub(crate) fn run(binary: &Path, args: &[&str]) -> Result<Output, Error> {
    let mut command = crate::process::hidden_command(binary);
    // 代理、镜像与数据目录统一在这里注入：所有 mise 调用都走 run()，漏一处就会让
    // 「设置里配了、实际却没生效」变成难查的问题。
    crate::network::apply_active(&mut command);
    crate::location::apply_active(&mut command);
    let output = command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("NO_COLOR", "1")
        .output()
        .map_err(|source| Error::Io {
            context: format!("could not run {}", binary.display()),
            source,
        })?;

    Ok(Output {
        stdout: String::from_utf8_lossy(&output.stdout)
            .trim()
            .trim_start_matches('\u{feff}')
            .to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        code: output.status.code(),
        success: output.status.success(),
    })
}

pub(crate) fn run_text(binary: &Path, args: &[&str]) -> Result<String, Error> {
    let output = run(binary, args)?;
    let command = format!("{} {}", binary.display(), args.join(" "));

    if !output.success {
        return Err(Error::Command {
            command,
            code: output.code,
            stderr: output.stderr,
        });
    }
    if output.stdout.is_empty() {
        return Err(Error::EmptyOutput { command });
    }
    Ok(output.stdout)
}

pub(crate) fn run_json(binary: &Path, args: &[&str]) -> Result<String, Error> {
    let output = run(binary, args)?;
    let command = format!("{} {}", binary.display(), args.join(" "));
    check_json_output(&output, &command)
}

/// 判定一次 JSON 命令的输出是否可用。
///
/// mise 的 `doctor` 在存在告警时会以非零码退出，但 stdout 仍是完整 JSON；
/// 只要输出能被解析成 JSON 就接受，否则把 stderr 作为失败原因暴露出来。
/// 这里只做「是否为合法 JSON」的判断，具体契约交给 `parse` 模块，便于夹具测试。
pub(crate) fn check_json_output(output: &Output, command: &str) -> Result<String, Error> {
    if output.stdout.trim().is_empty() {
        if output.success {
            return Err(Error::EmptyOutput {
                command: command.to_string(),
            });
        }
        return Err(Error::Command {
            command: command.to_string(),
            code: output.code,
            stderr: output.stderr.clone(),
        });
    }

    if !output.success && serde_json::from_str::<serde_json::Value>(&output.stdout).is_err() {
        return Err(Error::Command {
            command: command.to_string(),
            code: output.code,
            stderr: output.stderr.clone(),
        });
    }

    Ok(output.stdout.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!(
            "mise-ui-{tag}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn output(stdout: &str, stderr: &str, code: Option<i32>, success: bool) -> Output {
        Output {
            stdout: stdout.to_string(),
            stderr: stderr.to_string(),
            code,
            success,
        }
    }

    #[test]
    fn finds_binary_in_path() {
        let dir = temp_dir("path");
        // Windows 依赖 PATHEXT 解析扩展名，Unix 直接命中无扩展名的文件。
        let name = if cfg!(windows) { "mise.cmd" } else { "mise" };
        let binary = dir.join(name);
        fs::write(&binary, b"stub\n").expect("write stub");

        let found = find_on_path(
            Some(dir.as_os_str()),
            Some(OsStr::new(".EXE;.CMD;.BAT")),
            "mise",
            &[],
        )
        .expect("binary should be found");

        // 命中路径可能因 PATHEXT 大小写不同，但必须指向同一个文件。
        assert_eq!(
            found.to_string_lossy().to_lowercase(),
            binary.to_string_lossy().to_lowercase()
        );
        assert!(found.is_file());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn reports_missing_binary_when_path_has_no_match() {
        let dir = temp_dir("empty");
        let result = resolve_binary_from(
            None,
            Some(dir.clone().into_os_string()),
            Some(OsString::from(".EXE")),
            &[],
        );

        assert!(matches!(result, Err(Error::MiseNotFound)));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn finds_binary_in_fallback_directory_when_path_misses() {
        // 复现 macOS GUI 场景：进程 PATH 是干净的系统目录，mise 在 Homebrew 目录。
        let empty_path_dir = temp_dir("gui-path");
        let homebrew_dir = temp_dir("homebrew-bin");
        let name = if cfg!(windows) { "mise.cmd" } else { "mise" };
        let binary = homebrew_dir.join(name);
        fs::write(&binary, b"stub\n").expect("write stub");

        let result = resolve_binary_from(
            None,
            Some(empty_path_dir.clone().into_os_string()),
            Some(OsString::from(".EXE;.CMD;.BAT")),
            &[homebrew_dir.clone()],
        )
        .expect("fallback directory should be searched");

        assert_eq!(result, binary);
        assert!(result.is_file());
        fs::remove_dir_all(&empty_path_dir).ok();
        fs::remove_dir_all(&homebrew_dir).ok();
    }

    #[test]
    fn path_takes_priority_over_fallback_directories() {
        let path_dir = temp_dir("path-first");
        let fallback_dir = temp_dir("fallback-second");
        let name = if cfg!(windows) { "mise.cmd" } else { "mise" };
        let from_path = path_dir.join(name);
        let from_fallback = fallback_dir.join(name);
        fs::write(&from_path, b"path\n").expect("write stub");
        fs::write(&from_fallback, b"fallback\n").expect("write stub");

        let found = find_on_path(
            Some(path_dir.as_os_str()),
            Some(OsStr::new(".EXE;.CMD;.BAT")),
            "mise",
            &[fallback_dir.clone()],
        )
        .expect("should find on PATH");

        assert_eq!(found, from_path);
        fs::remove_dir_all(&path_dir).ok();
        fs::remove_dir_all(&fallback_dir).ok();
    }

    #[test]
    fn find_program_also_searches_fallback_directories() {
        // brew 等包管理器探测与 mise 定位共用同一套回退目录。
        let fallback_dir = temp_dir("find-program-fallback");
        let name = if cfg!(windows) { "brew.cmd" } else { "brew" };
        let brew = fallback_dir.join(name);
        fs::write(&brew, b"stub\n").expect("write stub");

        let found = find_on_path(Some(OsStr::new("")), None, "brew", &[fallback_dir.clone()])
            .expect("fallback directory should be searched");

        assert_eq!(found, brew);
        fs::remove_dir_all(&fallback_dir).ok();
    }

    #[test]
    fn fallback_ignores_missing_or_empty_path() {
        let dir = temp_dir("no-path");
        let name = if cfg!(windows) { "mise.cmd" } else { "mise" };
        let binary = dir.join(name);
        fs::write(&binary, b"stub\n").expect("write stub");

        // PATH 未设置时仍应补查回退目录。
        let found = find_on_path(None, None, "mise", std::slice::from_ref(&dir))
            .expect("fallback works without PATH");

        assert_eq!(found, binary);
        fs::remove_dir_all(&dir).ok();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_falls_back_to_homebrew_and_user_local_dirs() {
        let dirs = platform_fallback_dirs(Some(OsStr::new("/Users/tester")));
        let texts: Vec<String> = dirs.iter().map(|dir| dir.display().to_string()).collect();

        assert!(
            texts.iter().any(|text| text == "/opt/homebrew/bin"),
            "{texts:?}"
        );
        assert!(
            texts.iter().any(|text| text == "/usr/local/bin"),
            "{texts:?}"
        );
        assert!(
            texts.iter().any(|text| text == "/Users/tester/.local/bin"),
            "{texts:?}"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_falls_back_to_linuxbrew_and_user_local_dirs() {
        let dirs = platform_fallback_dirs(Some(OsStr::new("/home/tester")));
        let texts: Vec<String> = dirs.iter().map(|dir| dir.display().to_string()).collect();

        assert!(
            texts
                .iter()
                .any(|text| text == "/home/linuxbrew/.linuxbrew/bin"),
            "{texts:?}"
        );
        assert!(
            texts.iter().any(|text| text == "/home/tester/.local/bin"),
            "{texts:?}"
        );
    }

    #[test]
    fn override_wins_even_when_path_has_leftovers() {
        let dir = temp_dir("override");
        let binary = dir.join("mise.exe");
        fs::write(&binary, b"stub").expect("write stub");

        let resolved = resolve_binary_from(
            Some(binary.clone().into_os_string()),
            Some(OsString::from("C:\\definitely\\missing")),
            None,
            &[],
        )
        .expect("override should be used");

        assert_eq!(resolved, binary);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn override_pointing_to_missing_file_is_an_error_not_a_fallback() {
        let missing = env::temp_dir().join("mise-ui-missing-mise.exe");
        fs::remove_file(&missing).ok();

        let result = resolve_binary_from(
            Some(missing.clone().into_os_string()),
            Some(OsString::from("C:\\Windows")),
            None,
            &[],
        );

        match result {
            Err(Error::Io { context, .. }) => {
                assert!(context.contains(BINARY_OVERRIDE_ENV), "{context}");
            }
            other => panic!("expected override error, got {other:?}"),
        }
    }

    #[test]
    fn doctor_warnings_with_nonzero_exit_are_accepted() {
        let accepted = check_json_output(
            &output(
                r#"{"warnings":["mise shims are shadowed"]}"#,
                "warning: shims shadowed",
                Some(1),
                false,
            ),
            "mise doctor --json",
        )
        .expect("valid json with nonzero exit should be accepted");

        assert!(accepted.contains("shims are shadowed"));
    }

    #[test]
    fn broken_command_reports_stderr_instead_of_empty_json() {
        let result = check_json_output(
            &output("", "error: config file is invalid", Some(2), false),
            "mise ls --json",
        );

        match result {
            Err(Error::Command { stderr, code, .. }) => {
                assert_eq!(code, Some(2));
                assert!(stderr.contains("config file is invalid"), "{stderr}");
            }
            other => panic!("expected command error, got {other:?}"),
        }
    }

    #[test]
    fn non_json_failure_keeps_command_context() {
        let result = check_json_output(
            &output("thread 'main' panicked", "boom", Some(101), false),
            "mise registry --json",
        );

        assert!(matches!(
            result,
            Err(Error::Command {
                code: Some(101),
                ..
            })
        ));
    }

    #[test]
    fn successful_exit_with_invalid_json_bubbles_up_to_parse_layer() {
        let accepted = check_json_output(&output("not json", "", Some(0), true), "mise ls --json")
            .expect("exit status is fine; contract errors belong to the parser");

        assert_eq!(accepted, "not json");
    }
}
