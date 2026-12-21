//! 流式执行与取消（M2-05）。
//!
//! 与 `binary::run` 的区别：这里**不等待进程结束后才拿输出**，而是逐行回调，
//! 让界面能看到进度；同时提供取消能力（Windows 用 `taskkill /T /F` 终止进程树，
//! 因为 mise 会再起下载子进程，只杀父进程会留下孤儿）。
//!
//! 边界：
//! - 只读/短命令仍走 `binary::run*`；这里只服务安装与「会变慢」的远端查询；
//! - 取消信号由 `Runner` 传递：`run_collect` / `run_streaming` 取消时返回
//!   `Error::Cancelled`，上层（批量/升级/生命周期）据此把该项标为 `cancelled`，
//!   不要算作失败（ADR-0019）；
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

    /// 只终止当前已登记的进程树，不置位取消信号（看门狗超时用：超时不是用户取消）。
    fn terminate_current(&self) {
        // 先释放 pid 锁再执行外部命令，避免 terminate_tree 期间阻塞 spawn/release。
        let pid = *self.pid.lock().expect("pid lock");
        if let Some(pid) = pid {
            terminate_tree(pid);
        }
    }

    /// 取消：先置位（阻止队列继续下一项），再终止当前进程树。
    pub fn cancel(&self) {
        self.flag.cancel();
        self.terminate_current();
    }

    fn spawn(&self, binary: &Path, args: &[String]) -> Result<Child, Error> {
        let command_line = command_line(binary, args);
        if self.flag.is_cancelled() {
            return Err(Error::Cancelled {
                context: command_line,
            });
        }
        let mut command = crate::process::hidden_command(binary);
        crate::network::apply_active(&mut command);
        crate::location::apply_active(&mut command);
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // 让子进程成为新进程组的组长（组 id = 子进程 pid），terminate_tree 才能按组杀掉它起的子进程。
            command.process_group(0);
        }
        let mut child = command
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
        let pid = child.id();
        // 与 `cancel()` 握手：cancel 先置位 flag 再读 pid；这里持 pid 锁读 flag。
        // 若 flag 已置位就不登记 pid，直接终止并回收，消除 cancel 落在 spawn 与登记之间的窗口。
        let cancelled = {
            let mut slot = self.pid.lock().expect("pid lock");
            if self.flag.is_cancelled() {
                true
            } else {
                *slot = Some(pid);
                false
            }
        };
        if cancelled {
            terminate_tree(pid);
            let _ = child.kill();
            let _ = child.wait();
            return Err(Error::Cancelled {
                context: command_line,
            });
        }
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
    let command = command_line(binary, args);
    let started = Instant::now();
    let mut child = runner.spawn(binary, args)?;
    let release = RunnerRelease(runner);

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
    let mut cancelled = false;
    loop {
        if runner.flag.is_cancelled() {
            cancelled = true;
            break;
        }
        match receiver.recv_timeout(Duration::from_millis(20)) {
            Ok((stream, line, transient)) => {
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
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    if runner.flag.is_cancelled() {
        // 可能是子进程先退出后、收尾前才收到取消：仍需终止进程树并回收。
        cancelled = true;
    }
    if cancelled {
        runner.cancel();
    }

    // reader 线程在 EOF 后自然退出；join 只是确保不留悬挂线程。
    if let Some(handle) = stdout_reader {
        let _ = handle.join();
    }
    if let Some(handle) = stderr_reader {
        let _ = handle.join();
    }

    let wait_result = child.wait();
    drop(release);
    let status = wait_result.map_err(|source| Error::Io {
        context: format!("could not wait for {}", binary.display()),
        source,
    })?;
    if cancelled || runner.flag.is_cancelled() {
        return Err(Error::Cancelled { context: command });
    }

    Ok(StreamOutcome {
        success: status.success(),
        cancelled: false,
        exit_code: status.code(),
        stdout_tail: stdout_tail.into_iter().collect::<Vec<_>>().join("\n"),
        stderr_tail: stderr_tail.into_iter().collect::<Vec<_>>().join("\n"),
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// 收集完整 stdout（用于 `ls` / `outdated` / `ls-remote --json` 这类需要整段 JSON 的命令），
/// 带超时与取消。stdout 与 stderr 必须并行排空：只读 stdout 时，子进程写满 stderr
/// 管道会卡到超时（假死）。
pub fn run_collect(
    binary: &Path,
    args: &[String],
    timeout: Duration,
    runner: &Runner,
) -> Result<String, Error> {
    let command = command_line(binary, args);

    let mut child = runner.spawn(binary, args)?;
    // 进程启动成功后才创建看门狗：spawn 失败时直接返回，不会漏一个永不回收的线程。
    let release = RunnerRelease(runner);
    let stdout = child.stdout.take().ok_or_else(|| Error::InvalidArgument {
        message: format!("{command}: stdout is not piped"),
    })?;
    let stderr = child.stderr.take();

    let timed_out = Arc::new(AtomicBool::new(false));
    let watchdog = Watchdog::spawn(runner.clone(), timeout, timed_out.clone());

    let stdout_handle = thread::spawn(move || {
        let mut text = String::new();
        let mut reader = BufReader::new(stdout);
        let mut buffer = String::new();
        while reader.read_line(&mut buffer).unwrap_or(0) > 0 {
            text.push_str(&buffer);
            buffer.clear();
        }
        text
    });
    let stderr_handle = stderr.map(|stream| {
        thread::spawn(move || {
            // stderr 只留尾部用于报错，避免大段诊断占内存。
            let mut tail: VecDeque<String> = VecDeque::new();
            let reader = BufReader::new(stream);
            for line in reader.lines().map_while(Result::ok) {
                push_tail(&mut tail, &line);
            }
            tail
        })
    });

    let text = stdout_handle.join().unwrap_or_default();
    let stderr_tail: VecDeque<String> = stderr_handle
        .and_then(|handle| handle.join().ok())
        .unwrap_or_default();
    let wait_result = child.wait();
    // 先停看门狗（置位并回收线程），再释放 pid 记录。
    drop(watchdog);
    drop(release);
    let status = wait_result.map_err(|source| Error::Io {
        context: format!("could not wait for {}", binary.display()),
        source,
    })?;

    if runner.flag.is_cancelled() {
        return Err(Error::Cancelled { context: command });
    }
    if timed_out.load(Ordering::SeqCst) {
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

/// 看门狗线程：超时后终止进程树；正常退出或 panic 时 Drop 置位并 join，避免线程悬挂。
struct Watchdog {
    finished: Arc<AtomicBool>,
    handle: Option<thread::JoinHandle<()>>,
}

impl Watchdog {
    fn spawn(runner: Runner, timeout: Duration, timed_out: Arc<AtomicBool>) -> Self {
        let finished = Arc::new(AtomicBool::new(false));
        let watchdog_finished = finished.clone();
        let handle = thread::spawn(move || {
            let deadline = Instant::now() + timeout;
            loop {
                if watchdog_finished.load(Ordering::SeqCst) {
                    return;
                }
                // 外部取消（或 cancel 落在 spawn 登记前的竞态）也要立即终止子进程，
                // 不能只等 timeout——否则用户取消会表现成超时。
                if runner.flag.is_cancelled() {
                    runner.cancel();
                    return;
                }
                if Instant::now() >= deadline {
                    if !watchdog_finished.load(Ordering::SeqCst) {
                        timed_out.store(true, Ordering::SeqCst);
                        runner.terminate_current();
                    }
                    return;
                }
                thread::sleep(Duration::from_millis(20));
            }
        });
        Self {
            finished,
            handle: Some(handle),
        }
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        self.finished.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn command_line(binary: &Path, args: &[String]) -> String {
    format!(
        "{} {}",
        binary.display(),
        args.iter().cloned().collect::<Vec<_>>().join(" ")
    )
}

/// 保证无论正常返回、错误返回还是 panic，pid 记录都会被清除。
struct RunnerRelease<'a>(&'a Runner);

impl Drop for RunnerRelease<'_> {
    fn drop(&mut self) {
        self.0.release();
    }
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
        // 子进程在 spawn 时以 process_group(0) 成为新组长（组 id = 子进程 pid）。
        // 只杀 pid 杀不到 sh 起的子进程，管道被占住会让调用方卡到子进程自然结束。
        let group = format!("-{pid}");
        let _ = crate::process::hidden_command("kill")
            .args(["-TERM", "--", &group])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        let _ = crate::process::hidden_command("kill")
            .args(["-KILL", "--", &group])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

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

    fn args(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_string()).collect()
    }

    #[cfg(windows)]
    fn shell_and_args(script: &str) -> (PathBuf, Vec<String>) {
        let shell = std::env::var_os("COMSPEC")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("cmd.exe"));
        (shell, args(&["/C", script]))
    }

    #[cfg(unix)]
    fn shell_and_args(script: &str) -> (PathBuf, Vec<String>) {
        (PathBuf::from("/bin/sh"), args(&["-c", script]))
    }

    /// stderr 输出超过管道缓冲量时也必须正常返回：stdout 与 stderr 必须并行排空。
    #[test]
    fn run_collect_drains_large_stderr_without_deadlock() {
        #[cfg(windows)]
        let script = "(for /L %i in (1,1,2000) do @echo 0123456789012345678901234567890123456789012345678901234567890123456789 1>&2) & echo done";
        #[cfg(unix)]
        let script = "i=0; while [ $i -lt 2000 ]; do echo 0123456789012345678901234567890123456789012345678901234567890123456789 >&2; i=$((i+1)); done; echo done";
        let (shell, args) = shell_and_args(script);
        let runner = Runner::new();
        let started = Instant::now();
        let text = run_collect(&shell, &args, Duration::from_secs(5), &runner)
            .expect("large stderr must not deadlock run_collect");
        assert_eq!(text.trim(), "done");
        assert!(
            started.elapsed() < Duration::from_secs(4),
            "took {:?}",
            started.elapsed()
        );
    }

    fn hang_script() -> String {
        #[cfg(windows)]
        {
            format!(
                r"{}\System32\ping.exe -n 30 127.0.0.1 >NUL",
                std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string())
            )
        }
        #[cfg(unix)]
        {
            "sleep 30".to_string()
        }
    }

    /// 卡住的子进程在超时后必须被终止并返回 Timeout，而不是永久等待。
    #[test]
    fn run_collect_times_out_and_kills_the_process() {
        let (shell, args) = shell_and_args(&hang_script());
        let runner = Runner::new();
        let started = Instant::now();
        let result = run_collect(&shell, &args, Duration::from_millis(250), &runner);
        assert!(matches!(result, Err(Error::Timeout { .. })), "{result:?}");
        assert!(
            !runner.flag().is_cancelled(),
            "timeout must not set the shared cancel flag"
        );
        assert!(
            started.elapsed() < Duration::from_secs(4),
            "timeout took too long: {:?}",
            started.elapsed()
        );
    }

    fn wait_for_pid(runner: &Runner) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while runner.pid.lock().expect("pid lock").is_none() {
            assert!(
                Instant::now() < deadline,
                "process was not registered in time"
            );
            thread::sleep(Duration::from_millis(2));
        }
    }

    /// 取消落在 spawn 之前：确定性复现原竞态，不能启动进程或等满 timeout。
    #[test]
    fn run_collect_pre_cancelled_returns_cancelled_immediately() {
        let (shell, args) = shell_and_args(&hang_script());
        let runner = Runner::new();
        runner.cancel();
        let started = Instant::now();
        let result = run_collect(&shell, &args, Duration::from_secs(10), &runner);
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "pre-cancel took too long: {:?}",
            started.elapsed()
        );
        assert!(runner.pid.lock().expect("pid lock").is_none());
    }

    /// 取消落在 spawn 之前：run_streaming 同样立刻返回 Cancelled。
    #[test]
    fn run_streaming_pre_cancelled_returns_cancelled_immediately() {
        let (shell, args) = shell_and_args(&hang_script());
        let runner = Runner::new();
        runner.cancel();
        let started = Instant::now();
        let result = run_streaming(&runner, &shell, &args, &mut |_, _, _| {});
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "pre-cancel took too long: {:?}",
            started.elapsed()
        );
    }

    /// 规划阶段取消：等待子进程登记 pid 后立即取消，不依赖固定 sleep 时序。
    #[test]
    fn run_collect_external_cancel_stops_the_process() {
        let (shell, args) = shell_and_args(&hang_script());
        let runner = Runner::new();
        let trigger = runner.clone();
        let stopper = thread::spawn(move || {
            wait_for_pid(&trigger);
            let cancelled_at = Instant::now();
            trigger.cancel();
            cancelled_at
        });
        let result = run_collect(&shell, &args, Duration::from_secs(10), &runner);
        let finished_at = Instant::now();
        let cancelled_at = stopper.join().expect("cancel thread");
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        let after_cancel = finished_at.saturating_duration_since(cancelled_at);
        assert!(
            after_cancel < Duration::from_secs(3),
            "cancel took too long: {after_cancel:?}"
        );
    }

    /// 只置位 CancelFlag（不直接调用 Runner::cancel）：看门狗必须周期性检查并终止进程。
    #[test]
    fn run_collect_watchdog_detects_flag_only_cancel() {
        let (shell, args) = shell_and_args(&hang_script());
        let runner = Runner::new();
        let trigger = runner.clone();
        let stopper = thread::spawn(move || {
            wait_for_pid(&trigger);
            let cancelled_at = Instant::now();
            trigger.flag().cancel();
            cancelled_at
        });
        let result = run_collect(&shell, &args, Duration::from_secs(10), &runner);
        let finished_at = Instant::now();
        let cancelled_at = stopper.join().expect("cancel thread");
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        let after_cancel = finished_at.saturating_duration_since(cancelled_at);
        assert!(
            after_cancel < Duration::from_secs(3),
            "watchdog cancel took too long: {after_cancel:?}"
        );
    }

    /// run_streaming 的等待循环同样必须周期性检查 flag，取消后立刻终止子进程并返回。
    #[test]
    fn run_streaming_flag_only_cancel_stops_promptly() {
        let (shell, args) = shell_and_args(&hang_script());
        let runner = Runner::new();
        let (sender, receiver) = mpsc::channel();
        let worker_runner = runner.clone();
        let handle = thread::spawn(move || {
            let result = run_streaming(&worker_runner, &shell, &args, &mut |_, _, _| {});
            let _ = sender.send(result);
        });
        wait_for_pid(&runner);
        let started = Instant::now();
        runner.flag().cancel();
        let result = receiver
            .recv_timeout(Duration::from_secs(4))
            .expect("run_streaming must stop promptly after cancel");
        let _ = handle.join();
        assert!(matches!(result, Err(Error::Cancelled { .. })), "{result:?}");
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "streaming cancel took too long: {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn run_collect_spawn_failure_returns_immediately() {
        let runner = Runner::new();
        let missing = std::env::temp_dir().join("mise-ui-no-such-binary-collect.exe");
        let started = Instant::now();
        let result = run_collect(&missing, &[], Duration::from_secs(5), &runner);
        assert!(matches!(result, Err(Error::Io { .. })), "{result:?}");
        assert!(started.elapsed() < Duration::from_secs(2));
    }
}
