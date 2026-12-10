//! 子进程的统一入口（M7-25）。
//!
//! Windows 上 GUI 进程启动控制台子进程会弹一个黑框；`CREATE_NO_WINDOW` 让子进程
//! 不分配控制台。所有 `mise` / `curl` / `taskkill` 调用都走这里——漏掉一处，
//! 那条路径就又开始闪窗。

use std::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 构造一个不会弹控制台窗口的子进程命令。
///
/// Windows 下还统一注入「当前 PATH + 注册表用户 PATH」：刚把 shims 写进 HKCU 后，
/// 进程环境不会自动刷新，不注入的话重新检测仍会看到旧 PATH（M7-29）。
pub fn hidden_command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
        command.env("PATH", crate::paths::effective_path());
    }
    command
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 隐藏窗口不能改变 stdout/stderr 的捕获能力，否则所有 JSON 解析都会失效。
    #[test]
    fn hidden_command_still_runs_and_captures_output() {
        #[cfg(windows)]
        let mut command = hidden_command("cmd");
        #[cfg(windows)]
        command.args(["/C", "echo", "ok"]);
        #[cfg(unix)]
        let mut command = hidden_command("sh");
        #[cfg(unix)]
        command.args(["-c", "echo ok"]);

        let output = command.output().expect("spawn");
        assert!(output.status.success());
        assert!(String::from_utf8_lossy(&output.stdout).contains("ok"));
    }
}
