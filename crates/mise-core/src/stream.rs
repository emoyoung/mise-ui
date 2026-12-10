//! 流式执行与取消（M2-05）。
//!
//! 与 `binary::run` 的区别：这里**不等待进程结束后才拿输出**，而是逐行回调，
//! 让界面能看到进度；同时提供取消能力（Windows 用 `taskkill /T /F` 终止进程树，
//! 因为 mise 会再起下载子进程，只杀父进程会留下孤儿）。
//!
//! 边界：
//! - 只读/短命令仍走 `binary::run*`；这里只服务安装与「会变慢」的远端查询；
//! - 取消不是错误：调用方据此把项标为 `cancelled`，不要报失败（ADR-0019）；
//! - 输出行有上限（`MAX_LINE_CHARS`）与尾部缓冲（`MAX_TAIL_LINES`），避免进度条刷爆内存。

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::Error;

/// 单行最大长度：mise 的进度条会用 `\r` 原地刷新，超长行没有信息价值。
const MAX_LINE_CHARS: usize = 2_000;
/// 每个流保留的尾部行数。
const MAX_TAIL_LINES: usize = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamKind {
    Stdout,
    Stderr,
}

impl StreamKind {
    pub fn as_str(self) -> &'static str {
        match self {
            StreamKind::Stdout => "stdout",
            StreamKind::Stderr => "stderr",
        }
    }
}

/// 取消信号。置位后由持有进程的一方终止进程树。
#[derive(Debug, Clone, Default)]
pub struct CancelFlag(Arc<AtomicBool>);

impl CancelFlag {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// 执行器：记录当前子进程 pid，`cancel()` 会置位信号并终止整棵进程树。
#[derive(Debug, Clone, Default)]
pub struct Runner {
    flag: CancelFlag,
    pid: Arc<Mutex<Option<u32>>>,
}

impl Runner {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn flag(&self) -> CancelFlag {
        self.flag.clone()
    }

    /// 取消：先置位（阻止队列继续下一项），再终止当前进程树。
    pub fn cancel(&self) {
        self.flag.cancel();
        if let Some(pid) = *self.pid.lock().expect("pid lock") {
            terminate_tree(pid);
        }
    }

    fn spawn(&self, binary: &Path, args: &[String]) -> Result<Child, Error> {
        let mut command = crate::process::hidden_command(binary);
        crate::network::apply_active(&mut command);
        crate::location::apply_active(&mut command);
        let child = command
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("NO_COLOR", "1")
            .spawn()
            .map_err(|source| Error::Io {
                context: format!("could not run {}", binary.display()),
                source,
            })?;
        *self.pid.lock().expect("pid lock") = Some(child.id());
        Ok(child)
    }

    fn release(&self) {
        *self.pid.lock().expect("pid lock") = None;
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamOutcome {
    pub success: bool,
    /// 被取消时为真：这是「用户中止」，不是失败。
    pub cancelled: bool,
    pub exit_code: Option<i32>,
    pub stdout_tail: String,
    pub stderr_tail: String,
    pub duration_ms: u64,
}

/// 逐行执行。`on_line` 在读到每一行时立刻回调（界面据此滚动日志）。
///
/// `transient = true` 表示这是一条会被下一次刷新替换的进度行（含合并后的
/// 「主行 + 字节/速度」），界面应替换同任务的上一条而不是追加。
pub fn run_streaming(
    runner: &Runner,
    binary: &Path,
    args: &[String],
    on_line: &mut dyn FnMut(StreamKind, String, bool),
) -> Result<StreamOutcome, Error> {
    let started = Instant::now();
    let mut child = runner.spawn(binary, args)?;

    let (sender, receiver) = mpsc::channel::<(StreamKind, String, bool)>();
    let stdout_reader = child
        .stdout
        .take()
        .map(|stream| read_lines(stream, StreamKind::Stdout, sender.clone()));
    let stderr_reader = child
        .stderr
        .take()
        .map(|stream| read_lines(stream, StreamKind::Stderr, sender.clone()));
    drop(sender);

    let mut stdout_tail: VecDeque<String> = VecDeque::new();
    let mut stderr_tail: VecDeque<String> = VecDeque::new();
    for (stream, line, transient) in receiver {
        // 进度行不进 tail：报错时要看到的是最后几条真实输出，不是几十条下载百分比。
        if !transient {
            let tail = match stream {
                StreamKind::Stdout => &mut stdout_tail,
                StreamKind::Stderr => &mut stderr_tail,
            };
            push_tail(tail, &line);
        }
        on_line(stream, line, transient);
    }

    // reader 线程在 EOF 后自然退出；join 只是确保不留悬挂线程。
    if let Some(handle) = stdout_reader {
        let _ = handle.join();
    }
    if let Some(handle) = stderr_reader {
        let _ = handle.join();
    }

    let status = child.wait().map_err(|source| Error::Io {
        context: format!("could not wait for {}", binary.display()),
        source,
    })?;
    runner.release();

    Ok(StreamOutcome {
        success: status.success(),
        cancelled: runner.flag.is_cancelled(),
        exit_code: status.code(),
        stdout_tail: stdout_tail.into_iter().collect::<Vec<_>>().join("\n"),
        stderr_tail: stderr_tail.into_iter().collect::<Vec<_>>().join("\n"),
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// 收集完整 stdout（用于 `ls-remote --json` 这类需要整段 JSON 的命令），带超时与取消。
pub fn run_collect(
    binary: &Path,
    args: &[String],
    timeout: Duration,
    runner: &Runner,
) -> Result<String, Error> {
    let command = format!(
        "{} {}",
        binary.display(),
        args.iter().cloned().collect::<Vec<_>>().join(" ")
    );

    // 看门狗：超时后终止进程树；`finished` 由正常路径置位，避免误杀后续进程。
    let finished = Arc::new(AtomicBool::new(false));
    let watchdog_runner = runner.clone();
    let watchdog_finished = finished.clone();
    let handle = thread::spawn(move || {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if watchdog_finished.load(Ordering::SeqCst) {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        if !watchdog_finished.load(Ordering::SeqCst) {
            watchdog_runner.cancel();
        }
    });

    let mut child = runner.spawn(binary, args)?;
    let stdout = child.stdout.take().ok_or_else(|| Error::InvalidArgument {
        message: format!("{command}: stdout is not piped"),
    })?;
    let stderr = child.stderr.take();

    let mut text = String::new();
    let mut reader = BufReader::new(stdout);
    let mut buffer = String::new();
    while reader.read_line(&mut buffer).unwrap_or(0) > 0 {
        text.push_str(&buffer);
        buffer.clear();
    }

    // stderr 只留尾部用于报错，避免大段诊断占内存。
    let mut stderr_tail: VecDeque<String> = VecDeque::new();
    if let Some(stream) = stderr {
        let err_reader = BufReader::new(stream);
        for line in err_reader.lines().map_while(Result::ok) {
            push_tail(&mut stderr_tail, &line);
        }
    }

    let status = child.wait().map_err(|source| Error::Io {
        context: format!("could not wait for {}", binary.display()),
        source,
    })?;
    finished.store(true, Ordering::SeqCst);
    let _ = handle.join();
    runner.release();

    if runner.flag.is_cancelled() {
        return Err(Error::Timeout {
            command,
            timeout_ms: timeout.as_millis() as u64,
        });
    }
    if !status.success() {
        return Err(Error::Command {
            command,
            code: status.code(),
            stderr: stderr_tail.into_iter().collect::<Vec<_>>().join("\n"),
        });
    }
    if text.trim().is_empty() {
        return Err(Error::EmptyOutput { command });
    }
    Ok(text)
}

fn read_lines(
    stream: impl Read + Send + 'static,
    kind: StreamKind,
    sender: mpsc::Sender<(StreamKind, String, bool)>,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut reader = BufReader::new(stream);
        let mut buffer = Vec::new();
        // 进度主行暂存：mise 的「工具 downloading」与紧随其后的
        // 「1.6/141.3 MB · 116 kB/s」是同一帧；分两条发出去，界面只能替换其中一条，
        // 另一条会留下来变成「刷屏日志」。
        let mut pending: Option<String> = None;
        loop {
            buffer.clear();
            match reader.read_until(b'\n', &mut buffer) {
                Ok(0) => break,
                Ok(_) => {}
                Err(_) => break,
            }
            let raw = String::from_utf8_lossy(&buffer);
            let ended = raw.ends_with('\n');
            let parts: Vec<&str> = raw
                .trim_end_matches(['\r', '\n'])
                .split('\r')
                .map(str::trim)
                .filter(|part| !part.is_empty())
                .collect();
            let last = parts.len().saturating_sub(1);

            for (index, part) in parts.iter().enumerate() {
                if is_progress_detail(part) {
                    if let Some(main) = pending.take() {
                        if !send_line(&sender, kind, format!("{main}\n{part}"), true) {
                            return;
                        }
                        continue;
                    }
                }
                if is_progress_main(part) {
                    if let Some(main) = pending.take() {
                        if !send_line(&sender, kind, main, true) {
                            return;
                        }
                    }
                    pending = Some((*part).to_string());
                    continue;
                }
                if let Some(main) = pending.take() {
                    if !send_line(&sender, kind, main, true) {
                        return;
                    }
                }
                let transient = !ended || index < last;
                if !send_line(&sender, kind, (*part).to_string(), transient) {
                    return;
                }
            }
        }
        // 进程结束时最后一条进度还没有配对的字节行：照常发出去，不吞掉信息。
        if let Some(main) = pending {
            let _ = send_line(&sender, kind, main, true);
        }
    })
}

/// 一条会被下一次刷新替换的进度主行。
fn is_progress_main(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains("downloading")
        || (lower.starts_with("mise ") && lower.contains('/') && lower.ends_with('s'))
        || (line.starts_with('[') && (line.contains('#') || line.contains('=')))
}

/// 进度主行后面的「字节 / 速度」行；本身没有任务名，不能单独判断归属。
fn is_progress_detail(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains("kb/s")
        || lower.contains("mb/s")
        || (lower.contains(" mb") && lower.contains('/'))
}

fn send_line(
    sender: &mpsc::Sender<(StreamKind, String, bool)>,
    kind: StreamKind,
    text: String,
    transient: bool,
) -> bool {
    let text = if text.chars().count() > MAX_LINE_CHARS {
        text.chars().take(MAX_LINE_CHARS).collect()
    } else {
        text
    };
    sender.send((kind, text, transient)).is_ok()
}

fn push_tail(tail: &mut VecDeque<String>, line: &str) {
    if tail.len() == MAX_TAIL_LINES {
        tail.pop_front();
    }
    tail.push_back(line.to_string());
}

/// 终止整棵进程树。Windows 用 `taskkill /T /F`：mise 的下载子进程是独立进程，
/// 只 `kill()` 父进程会留下孤儿进程继续下载（实测）。
fn terminate_tree(pid: u32) {
    #[cfg(windows)]
    {
        let _ = crate::process::hidden_command("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(unix)]
    {
        // 没有独立的进程组，先温和再强硬；macOS/Linux 的支持随 M5-02 一起验证。
        let _ = crate::process::hidden_command("kill")
            .args(["-TERM", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        let _ = crate::process::hidden_command("kill")
            .args(["-KILL", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_flag_is_sticky() {
        let flag = CancelFlag::new();
        assert!(!flag.is_cancelled());
        flag.cancel();
        assert!(flag.is_cancelled());
        flag.cancel();
        assert!(flag.is_cancelled());
    }

    #[test]
    fn tail_keeps_only_the_last_lines() {
        let mut tail: VecDeque<String> = VecDeque::new();
        for index in 0..(MAX_TAIL_LINES + 5) {
            push_tail(&mut tail, &format!("line {index}"));
        }
        assert_eq!(tail.len(), MAX_TAIL_LINES);
        assert_eq!(tail.front().map(String::as_str), Some("line 5"));
        assert_eq!(
            tail.back().map(String::as_str),
            Some(format!("line {}", MAX_TAIL_LINES + 4).as_str())
        );
    }

    /// 取消信号跨线程可见：界面点「取消」后，队列必须能立刻停下。
    #[test]
    fn cancel_flag_is_visible_from_another_thread() {
        let runner = Runner::new();
        let flag = runner.flag();
        let handle = thread::spawn(move || {
            while !flag.is_cancelled() {
                thread::sleep(Duration::from_millis(5));
            }
            true
        });
        runner.cancel();
        assert!(handle.join().expect("watcher thread"));
    }
}
