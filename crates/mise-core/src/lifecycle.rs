//! mise 自身的安装与更新（M4-02 / M4-03）：**计划 → 确认 → 执行 → 复检**。
//!
//! 边界（ADR-0006 / ADR-0018 / ADR-0022 / ADR-0029）：
//! - **按安装方式分派**：`standalone` + 可自更新 → `mise self-update`；`winget` / `scoop` /
//!   `homebrew` 各自用包管理器；`unknown` 只给手动说明，**不给命令**；
//! - **先探测再给命令**：执行前确认包管理器在 PATH，不在就降级为手动说明 + 文档链接，
//!   绝不展示一条跑不通的命令；
//! - **只动 mise 自己**：不改用户已装的工具版本，不写 `config.toml`；
//! - **执行前重新探测**：计划里的程序路径可能已失效，执行时按名字重新解析，解析不到就拒绝；
//! - **失败原样回传**：非零退出码属于结果，不是 `Err`；执行后重跑检测，版本变化如实展示，
//!   仍找不到 mise 时也要说「仍找不到」，不假装成功。
//!
//! 文案分工沿用 ADR-0017：核心层陈述事实（命令、影响、权限、回滚、风险），
//! 中文摘要与按钮语气在前端 `viewModel.ts`。

use std::ffi::OsStr;
use std::path::PathBuf;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::binary;
use crate::install_method::InstallMethodKind;
use crate::model::InstallMethod;
use crate::stream::{Runner, StreamOutcome};
use crate::Error;

/// 安装还是更新。两者共用同一套计划/确认/执行语义，只是分派规则不同。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LifecycleAction {
    Install,
    Update,
}

impl LifecycleAction {
    pub fn label(self) -> &'static str {
        match self {
            LifecycleAction::Install => "安装",
            LifecycleAction::Update => "更新",
        }
    }
}

/// 执行策略。`manual` 表示「没有可执行命令」，界面只给说明。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LifecycleStrategy {
    SelfUpdate,
    Winget,
    Scoop,
    Homebrew,
    Manual,
}

impl LifecycleStrategy {
    pub fn label(self) -> &'static str {
        match self {
            LifecycleStrategy::SelfUpdate => "mise self-update",
            LifecycleStrategy::Winget => "WinGet",
            LifecycleStrategy::Scoop => "Scoop",
            LifecycleStrategy::Homebrew => "Homebrew",
            LifecycleStrategy::Manual => "手动处理",
        }
    }
}

/// 是否需要提权。`maybe` 表示「由系统决定」，不能承诺「一定不弹 UAC」。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Elevation {
    None,
    Maybe,
    Unknown,
}

/// 平台只用于选择安装指引，不参与任何能力判断。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Platform {
    Windows,
    Macos,
    Linux,
    Unknown,
}

impl Platform {
    /// 前端传的是 `platformFamily()` 的结果；无法识别一律按 `unknown`，不猜平台。
    pub fn parse(value: &str) -> Self {
        match value.trim().to_lowercase().as_str() {
            "windows" => Platform::Windows,
            "macos" => Platform::Macos,
            "linux" => Platform::Linux,
            _ => Platform::Unknown,
        }
    }
}

/// 包管理器探测结果：程序名 → 绝对路径。缺项就是「不在 PATH」。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Probe {
    pub mise: Option<String>,
    pub winget: Option<String>,
    pub scoop: Option<String>,
    pub brew: Option<String>,
}

impl Probe {
    /// 读当前进程的 PATH。`mise` 优先用 `resolve_binary`（尊重调试覆盖变量）。
    pub fn current() -> Self {
        Self {
            mise: binary::resolve_binary()
                .ok()
                .or_else(|| binary::find_program("mise"))
                .map(|path| path.display().to_string()),
            winget: path_of("winget"),
            scoop: path_of("scoop"),
            brew: path_of("brew"),
        }
    }

    /// 指定 PATH 的探测（单测用）：不碰真实环境，也不解析 `mise`。
    pub fn from_path(path: Option<&OsStr>, pathext: Option<&OsStr>) -> Self {
        let find = |name: &str| {
            binary::find_program_in(path, pathext, name).map(|path| path.display().to_string())
        };
        Self {
            mise: find("mise"),
            winget: find("winget"),
            scoop: find("scoop"),
            brew: find("brew"),
        }
    }

    fn get(&self, program: &str) -> Option<&str> {
        match program {
            "mise" => self.mise.as_deref(),
            "winget" => self.winget.as_deref(),
            "scoop" => self.scoop.as_deref(),
            "brew" => self.brew.as_deref(),
            _ => None,
        }
    }
}

fn path_of(name: &str) -> Option<String> {
    binary::find_program(name).map(|path| path.display().to_string())
}

/// 计划：只描述「跑什么、会改什么、有什么风险」，本身不执行。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LifecyclePlan {
    pub action: LifecycleAction,
    pub strategy: LifecycleStrategy,
    /// 程序名（`winget` / `scoop` / `brew` / `mise`）；手动策略为 `None`。
    pub program: Option<String>,
    /// 探测到的绝对路径；`None` = 不在 PATH。
    pub program_path: Option<String>,
    /// 传给程序的参数数组（不含程序自身）。
    pub args: Vec<String>,
    /// 给人看的命令文本。手动策略下可能为空——**空就是不给命令**。
    pub display: String,
    /// 是否具备执行条件（程序在 PATH 且策略可执行）。
    pub available: bool,
    /// 不可执行的原因；`available = true` 时为 `None`。
    pub blocked_reason: Option<String>,
    /// 会改什么（逐条）。必须说清「只动 mise，不动用户工具」。
    pub effects: Vec<String>,
    pub elevation: Elevation,
    pub elevation_note: String,
    /// 安装是否可能改 PATH（WinGet 会加用户 PATH）。
    pub modifies_path: bool,
    /// 回滚办法；包管理器不一定能装回旧版本，这一点要写出来。
    pub rollback: String,
    /// 失败的可能原因。
    pub risks: Vec<String>,
    pub doc_url: String,
    /// 手动说明（策略为 `manual` 或需要额外步骤时）。
    pub manual_note: Option<String>,
    /// 计划时的 mise 版本，用于展示「更新前后」。
    pub current_version: Option<String>,
    /// 当前进程使用 `MISE_UI_MISE_BIN` 调试覆盖：检测不看 PATH，安装结果本进程看不到。
    pub debug_override: bool,
}

/// 执行结果：退出码、输出尾部、用时，以及执行前后重新检测到的版本。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LifecycleOutcome {
    pub status: LifecycleStatus,
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
    /// 执行后是否检测到 mise。安装失败或 PATH 未刷新时为 false。
    pub detected: bool,
    pub version_before: Option<String>,
    pub version_after: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LifecycleResult {
    pub plan: LifecyclePlan,
    pub outcome: LifecycleOutcome,
}

/// 执行状态。取消不是失败（沿用 ADR-0019 的记账方式）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LifecycleStatus {
    Succeeded,
    Failed,
    Cancelled,
}

const INSTALL_DOC: &str = "https://mise.jdx.dev/getting-started.html";
const UPDATE_DOC: &str = "https://mise.jdx.dev/";

// ---------------------------------------------------------------------------
// M4-02：安装指引
// ---------------------------------------------------------------------------

/// Windows 一键安装计划；其它平台只给可复制的手动说明（不执行远程脚本）。
pub fn plan_install(platform: Platform, probe: &Probe, debug_override: bool) -> LifecyclePlan {
    let mut risks = vec![
        "安装成功后当前进程的 PATH 不会自动刷新，重新检测可能仍找不到 mise；需要重启应用或新开终端"
            .to_string(),
        "无法访问下载源（网络/代理）时安装会中断".to_string(),
    ];

    let (strategy, program, args, display, available, blocked, manual_note) = match platform {
        Platform::Windows => match probe.winget.as_deref() {
            Some(_) => (
                LifecycleStrategy::Winget,
                Some("winget".to_string()),
                vec!["install".to_string(), "--id".to_string(), "jdx.mise".to_string(), "-e".to_string()],
                "winget install --id jdx.mise -e".to_string(),
                true,
                None,
                None,
            ),
            None => (
                LifecycleStrategy::Manual,
                None,
                Vec::new(),
                String::new(),
                false,
                Some("PATH 里没有 winget（Windows 的「应用安装程序」），WinGet 安装无法执行".to_string()),
                Some(format!(
                    "先安装或修复「应用安装程序」(App Installer)，再重新打开本应用；也可以按官方文档手动安装：{INSTALL_DOC}。本应用不执行远程安装脚本。"
                )),
            ),
        },
        Platform::Macos => (
            LifecycleStrategy::Manual,
            None,
            Vec::new(),
            "brew install mise".to_string(),
            false,
            Some("本版本只在 Windows 提供一键安装；macOS 未验证".to_string()),
            Some(format!(
                "在终端手动执行上面的命令；由 Homebrew 安装后，后续更新也走 Homebrew。安装说明：{INSTALL_DOC}"
            )),
        ),
        Platform::Linux => (
            LifecycleStrategy::Manual,
            None,
            Vec::new(),
            "curl https://mise.run | sh".to_string(),
            false,
            Some("远程安装脚本不在应用内执行".to_string()),
            Some(format!(
                "这是官方安装脚本，请自己检查后手动执行；本应用不下载、也不执行远程脚本。安装说明：{INSTALL_DOC}"
            )),
        ),
        Platform::Unknown => (
            LifecycleStrategy::Manual,
            None,
            Vec::new(),
            String::new(),
            false,
            Some("没有识别出当前平台，不猜测安装命令".to_string()),
            Some(format!("请参考 mise 官方安装文档：{INSTALL_DOC}")),
        ),
    };

    if available {
        risks.push(
            "已有其它方式安装的 mise 时，PATH 上可能出现两个 mise，需要你自己清理".to_string(),
        );
        risks.push("WinGet 的包版本可能落后于 mise 官方发布".to_string());
        risks.push("首次使用 WinGet 可能要求同意源协议，安装器需要提权时会弹 UAC".to_string());
    }

    let elevation = match (platform, available) {
        (Platform::Windows, true) => Elevation::Maybe,
        _ => Elevation::None,
    };

    if debug_override {
        risks.push(
            "当前进程设置了 MISE_UI_MISE_BIN（仅调试用）：检测结果来自这个变量而不是 PATH，安装完成后本进程仍可能显示「未检测到」"
                .to_string(),
        );
    }

    // 影响范围必须与「能不能执行」一致：手动计划说「本应用不会执行任何命令」，
    // 不能一边说不可执行、一边又说「会把目录加入 PATH」。
    let mut effects = if available {
        vec![
            "安装 mise 本身；不会安装任何开发工具".to_string(),
            "WinGet 会把 mise 的链接目录加入当前用户 PATH（新开的终端才生效）".to_string(),
        ]
    } else {
        vec!["本应用不会执行任何命令；下面的安装由你手动完成".to_string()]
    };
    effects.push("不改 mise 的配置文件 config.toml".to_string());

    LifecyclePlan {
        action: LifecycleAction::Install,
        strategy,
        program,
        program_path: probe.winget.clone(),
        args,
        display,
        available,
        blocked_reason: blocked,
        effects,
        elevation,
        elevation_note: if elevation == Elevation::Maybe {
            "通常不需要管理员：WinGet 以当前用户身份安装；若安装器需要提权，系统会弹 UAC 由你决定。"
                .to_string()
        } else {
            "不需要管理员权限".to_string()
        },
        modifies_path: available,
        rollback:
            "回滚：`winget uninstall --id jdx.mise -e`，或删除 mise 数据目录后按原方式重装旧版本。"
                .to_string(),
        risks,
        doc_url: INSTALL_DOC.to_string(),
        manual_note,
        current_version: None,
        debug_override,
    }
}

// ---------------------------------------------------------------------------
// M4-03：按方式更新
// ---------------------------------------------------------------------------

/// 更新计划。分派规则见 ADR-0006；探测不到包管理器时降级为手动说明。
pub fn plan_update(
    kind: InstallMethodKind,
    self_update_available: bool,
    current_version: Option<&str>,
    probe: &Probe,
    debug_override: bool,
) -> LifecyclePlan {
    let manager = match kind {
        InstallMethodKind::Standalone => "mise",
        InstallMethodKind::Winget => "winget",
        InstallMethodKind::Scoop => "scoop",
        InstallMethodKind::Homebrew => "brew",
        InstallMethodKind::Unknown => "",
    };

    let (strategy, program, args, display, available, blocked, manual_note) = match kind {
        InstallMethodKind::Standalone if self_update_available => match probe.mise.as_deref() {
            Some(_) => (
                LifecycleStrategy::SelfUpdate,
                Some("mise".to_string()),
                vec!["self-update".to_string()],
                "mise self-update".to_string(),
                true,
                None,
                None,
            ),
            None => manual_update(
                "检测到独立安装，但 PATH 里找不到 mise，无法执行自更新",
                UPDATE_DOC,
            ),
        },
        InstallMethodKind::Standalone => manual_update(
            "独立安装，但 mise 报告 self_update_available = false，不使用 mise self-update",
            UPDATE_DOC,
        ),
        InstallMethodKind::Winget => match probe.winget.as_deref() {
            Some(_) => (
                LifecycleStrategy::Winget,
                Some("winget".to_string()),
                vec![
                    "upgrade".to_string(),
                    "--id".to_string(),
                    "jdx.mise".to_string(),
                    "-e".to_string(),
                ],
                "winget upgrade --id jdx.mise -e".to_string(),
                true,
                None,
                None,
            ),
            None => manual_update(
                "检测到由 WinGet 安装，但 PATH 里没有 winget，因此不给出跑不通的命令",
                UPDATE_DOC,
            ),
        },
        InstallMethodKind::Scoop => match probe.scoop.as_deref() {
            Some(_) => (
                LifecycleStrategy::Scoop,
                Some("scoop".to_string()),
                vec!["update".to_string(), "mise".to_string()],
                "scoop update mise".to_string(),
                true,
                None,
                None,
            ),
            None => manual_update(
                "检测到由 Scoop 安装，但 PATH 里没有 scoop，因此不给出跑不通的命令",
                UPDATE_DOC,
            ),
        },
        InstallMethodKind::Homebrew => match probe.brew.as_deref() {
            Some(_) => (
                LifecycleStrategy::Homebrew,
                Some("brew".to_string()),
                vec!["upgrade".to_string(), "mise".to_string()],
                "brew upgrade mise".to_string(),
                true,
                None,
                None,
            ),
            None => manual_update(
                "检测到由 Homebrew 安装，但 PATH 里没有 brew，因此不给出跑不通的命令",
                UPDATE_DOC,
            ),
        },
        InstallMethodKind::Unknown => {
            manual_update("安装方式不确定，不猜测更新命令（ADR-0006）", UPDATE_DOC)
        }
    };

    let elevation = match strategy {
        // 自更新写自己的安装目录；WinGet 由系统决定是否提权。
        LifecycleStrategy::Winget => Elevation::Maybe,
        LifecycleStrategy::SelfUpdate | LifecycleStrategy::Scoop => Elevation::None,
        LifecycleStrategy::Homebrew => Elevation::Maybe,
        LifecycleStrategy::Manual => Elevation::Unknown,
    };

    let mut effects = if strategy == LifecycleStrategy::Manual {
        vec!["本应用不会执行任何更新命令；请按下面的说明手动处理".to_string()]
    } else {
        vec![
            format!("只更新 mise 自身（{}）；已安装的工具版本不变", kind.label()),
            "更新的是当前 PATH 上被检测到的那个 mise".to_string(),
        ]
    };
    effects.push("不改 mise 的配置文件 config.toml".to_string());

    let mut risks = vec![
        "网络不可达（GitHub / 包管理器源）时更新会失败".to_string(),
        "更新后需要重新检测才能看到新版本".to_string(),
    ];
    if strategy == LifecycleStrategy::SelfUpdate {
        risks.push("mise 的安装目录不可写（例如装在系统目录）时会报权限错误".to_string());
    }
    if strategy == LifecycleStrategy::Winget {
        risks.push("WinGet 的包版本可能落后于 mise 官方发布".to_string());
    }
    if debug_override {
        risks.push(
            "当前进程设置了 MISE_UI_MISE_BIN（仅调试用）：更新的可能是这个变量指向的 mise，而不是 PATH 上的那个"
                .to_string(),
        );
    }

    LifecyclePlan {
        action: LifecycleAction::Update,
        strategy,
        program,
        program_path: if manager.is_empty() {
            None
        } else {
            probe.get(manager).map(str::to_string)
        },
        args,
        display,
        available,
        blocked_reason: blocked,
        effects,
        elevation,
        elevation_note: match elevation {
            Elevation::None => "不需要管理员权限".to_string(),
            Elevation::Maybe => "可能需要提权：由系统或包管理器决定，必要时会弹 UAC".to_string(),
            Elevation::Unknown => "无法确定：安装方式未识别，本应用不执行更新".to_string(),
        },
        modifies_path: false,
        rollback: rollback_for(strategy),
        risks,
        doc_url: UPDATE_DOC.to_string(),
        manual_note,
        current_version: current_version.map(str::to_string),
        debug_override,
    }
}

fn manual_update(
    reason: &str,
    doc_url: &str,
) -> (
    LifecycleStrategy,
    Option<String>,
    Vec<String>,
    String,
    bool,
    Option<String>,
    Option<String>,
) {
    (
        LifecycleStrategy::Manual,
        None,
        Vec::new(),
        // 手动策略**不给命令**：给了就等于让人去跑一条我们没验证过的命令。
        String::new(),
        false,
        Some(reason.to_string()),
        Some(format!(
            "请按你当初安装 mise 的方式更新（重新运行安装器或对应包管理器的升级），或参考官方文档：{doc_url}"
        )),
    )
}

fn rollback_for(strategy: LifecycleStrategy) -> String {
    match strategy {
        LifecycleStrategy::SelfUpdate => {
            "回滚：用原安装方式重新装回旧版本；已装的工具版本不受影响。".to_string()
        }
        LifecycleStrategy::Winget => {
            "回滚：`winget install --id jdx.mise -e --version <旧版本>`（WinGet 支持指定版本），或从 mise 发布页下载旧版。"
                .to_string()
        }
        LifecycleStrategy::Scoop => {
            "回滚：`scoop install mise@<旧版本>`；`scoop hold mise` 可以暂时阻止升级。".to_string()
        }
        LifecycleStrategy::Homebrew => {
            "回滚：`brew pin mise` 只能阻止升级；装回旧版需要旧 formula 或官方安装包。".to_string()
        }
        LifecycleStrategy::Manual => "回滚：安装方式未识别，本应用不执行更新，也不提供回滚命令。".to_string(),
    }
}

// ---------------------------------------------------------------------------
// 执行与复检
// ---------------------------------------------------------------------------

/// 执行计划。执行前按程序名**重新探测**，探测不到就拒绝——计划可能已经过期。
pub fn execute(
    plan: &LifecyclePlan,
    confirmed: bool,
    runner: &Runner,
) -> Result<LifecycleOutcome, Error> {
    execute_with(plan, confirmed, &|name| live_program(name), runner)
}

fn live_program(name: &str) -> Option<PathBuf> {
    if name == "mise" {
        // 自更新要更新「本应用实际在用的那个 mise」：优先尊重调试覆盖变量。
        return binary::resolve_binary()
            .ok()
            .or_else(|| binary::find_program(name));
    }
    binary::find_program(name)
}

fn execute_with(
    plan: &LifecyclePlan,
    confirmed: bool,
    probe: &dyn Fn(&str) -> Option<PathBuf>,
    runner: &Runner,
) -> Result<LifecycleOutcome, Error> {
    // 计划先行：没有确认就不执行（ADR-0018 的同一原则）。
    if !confirmed {
        return Err(Error::InvalidArgument {
            message: format!("{} mise 必须先确认计划再执行", plan.action.label()),
        });
    }
    if plan.strategy == LifecycleStrategy::Manual || !plan.available {
        return Err(Error::InvalidArgument {
            message: plan
                .blocked_reason
                .clone()
                .unwrap_or_else(|| "没有可执行的命令".to_string()),
        });
    }
    let program = plan
        .program
        .as_deref()
        .ok_or_else(|| Error::InvalidArgument {
            message: "计划缺少可执行程序".to_string(),
        })?;
    let binary_path = probe(program).ok_or_else(|| Error::InvalidArgument {
        message: format!("PATH 里找不到 {program}（生成计划后环境可能已变化），没有执行任何命令"),
    })?;

    let version_before = detect_version();
    let started = Instant::now();
    let outcome =
        match crate::stream::run_streaming(runner, &binary_path, &plan.args, &mut |_, _, _| {}) {
            Ok(outcome) => outcome,
            Err(Error::Cancelled { .. }) => StreamOutcome {
                success: false,
                cancelled: true,
                exit_code: None,
                stdout_tail: String::new(),
                stderr_tail: String::new(),
                duration_ms: 0,
            },
            Err(error) => return Err(error),
        };
    let duration_ms = started.elapsed().as_millis() as u64;
    let version_after = detect_version();

    Ok(outcome_from(
        outcome,
        duration_ms,
        version_before,
        version_after,
    ))
}

fn outcome_from(
    stream: StreamOutcome,
    duration_ms: u64,
    version_before: Option<String>,
    version_after: Option<String>,
) -> LifecycleOutcome {
    let status = if stream.cancelled {
        LifecycleStatus::Cancelled
    } else if stream.success {
        LifecycleStatus::Succeeded
    } else {
        LifecycleStatus::Failed
    };
    LifecycleOutcome {
        status,
        exit_code: stream.exit_code,
        stdout: stream.stdout_tail,
        stderr: stream.stderr_tail,
        duration_ms,
        detected: version_after.is_some(),
        version_before,
        version_after,
    }
}

/// 复检用：读一次真实 mise 版本。检测失败就是 `None`，不编造版本号。
fn detect_version() -> Option<String> {
    crate::detect_mise().ok().map(|info| info.version)
}

/// 把共享枚举映射回检测枚举，保证 `MiseInfo.install_method` 与分派规则同源。
pub fn kind_of(method: InstallMethod) -> InstallMethodKind {
    match method {
        InstallMethod::Winget => InstallMethodKind::Winget,
        InstallMethod::Scoop => InstallMethodKind::Scoop,
        InstallMethod::Homebrew => InstallMethodKind::Homebrew,
        InstallMethod::Standalone => InstallMethodKind::Standalone,
        InstallMethod::Unknown => InstallMethodKind::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::fs;

    fn probe_with(winget: bool, scoop: bool, brew: bool, mise: bool) -> Probe {
        let path = |on: bool, name: &str| {
            if on {
                Some(format!(r"C:\stub\{name}\{name}.exe"))
            } else {
                None
            }
        };
        Probe {
            mise: path(mise, "mise"),
            winget: path(winget, "winget"),
            scoop: path(scoop, "scoop"),
            brew: path(brew, "brew"),
        }
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!(
            "mise-ui-lifecycle-{tag}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn windows_install_plans_winget_with_args_not_shell() {
        let plan = plan_install(
            Platform::Windows,
            &probe_with(true, false, false, false),
            false,
        );

        assert_eq!(plan.action, LifecycleAction::Install);
        assert_eq!(plan.strategy, LifecycleStrategy::Winget);
        assert_eq!(plan.program.as_deref(), Some("winget"));
        assert_eq!(plan.args, vec!["install", "--id", "jdx.mise", "-e"]);
        assert_eq!(plan.display, "winget install --id jdx.mise -e");
        assert!(plan.available);
        assert!(plan.blocked_reason.is_none());
        assert!(plan.modifies_path, "WinGet 会改用户 PATH，必须说明");
        assert_eq!(plan.elevation, Elevation::Maybe);
        assert!(plan
            .effects
            .iter()
            .any(|item| item.contains("不会安装任何开发工具")));
        assert!(plan
            .risks
            .iter()
            .any(|item| item.contains("PATH 不会自动刷新")));
    }

    #[test]
    fn windows_install_without_winget_gives_manual_and_no_command() {
        let plan = plan_install(
            Platform::Windows,
            &probe_with(false, false, false, false),
            false,
        );

        assert_eq!(plan.strategy, LifecycleStrategy::Manual);
        assert!(!plan.available);
        // 关键：不给命令，避免用户去跑一条本机跑不通的命令。
        assert_eq!(plan.display, "");
        assert!(plan.args.is_empty());
        assert!(plan
            .blocked_reason
            .as_deref()
            .unwrap_or_default()
            .contains("winget"));
        assert!(plan
            .manual_note
            .as_deref()
            .unwrap_or_default()
            .contains("App Installer"));
        // 不可执行时影响范围不能说「会把目录加入 PATH」。
        assert!(plan
            .effects
            .iter()
            .any(|item| item.contains("不会执行任何命令")));
        assert!(!plan
            .effects
            .iter()
            .any(|item| item.contains("加入当前用户 PATH")));
    }

    #[test]
    fn non_windows_install_never_plans_execution() {
        for (platform, expected) in [
            (Platform::Macos, "brew install mise"),
            (Platform::Linux, "curl https://mise.run | sh"),
        ] {
            // 即使 PATH 里有 winget，也不在非 Windows 上一键安装。
            let plan = plan_install(platform, &probe_with(true, false, false, false), false);
            assert_eq!(plan.strategy, LifecycleStrategy::Manual, "{platform:?}");
            assert!(!plan.available, "{platform:?}");
            assert_eq!(plan.display, expected, "{platform:?}");
            assert!(plan.blocked_reason.is_some());
        }
    }

    #[test]
    fn unknown_platform_gives_no_command() {
        let plan = plan_install(
            Platform::Unknown,
            &probe_with(true, false, false, false),
            false,
        );
        assert_eq!(plan.strategy, LifecycleStrategy::Manual);
        assert_eq!(plan.display, "");
        assert!(plan.doc_url.contains("mise.jdx.dev"));
    }

    #[test]
    fn standalone_with_self_update_plans_self_update() {
        let plan = plan_update(
            InstallMethodKind::Standalone,
            true,
            Some("2026.12.4 windows-x64"),
            &probe_with(true, false, false, true),
            false,
        );

        assert_eq!(plan.action, LifecycleAction::Update);
        assert_eq!(plan.strategy, LifecycleStrategy::SelfUpdate);
        assert_eq!(plan.program.as_deref(), Some("mise"));
        assert_eq!(plan.args, vec!["self-update"]);
        assert_eq!(plan.display, "mise self-update");
        assert!(plan.available);
        assert_eq!(plan.elevation, Elevation::None);
        assert_eq!(
            plan.current_version.as_deref(),
            Some("2026.12.4 windows-x64")
        );
    }

    #[test]
    fn standalone_without_self_update_does_not_offer_self_update() {
        let plan = plan_update(
            InstallMethodKind::Standalone,
            false,
            None,
            &probe_with(false, false, false, true),
            false,
        );

        assert_eq!(plan.strategy, LifecycleStrategy::Manual);
        assert!(!plan.available);
        assert_eq!(plan.display, "");
        assert!(plan
            .blocked_reason
            .as_deref()
            .unwrap_or_default()
            .contains("self_update_available"));
    }

    #[test]
    fn winget_install_dispatches_to_winget_upgrade() {
        let plan = plan_update(
            InstallMethodKind::Winget,
            false,
            None,
            &probe_with(true, false, false, true),
            false,
        );

        assert_eq!(plan.strategy, LifecycleStrategy::Winget);
        assert_eq!(plan.args, vec!["upgrade", "--id", "jdx.mise", "-e"]);
        assert_eq!(plan.display, "winget upgrade --id jdx.mise -e");
        assert!(plan.available);
        assert_eq!(plan.elevation, Elevation::Maybe);
        assert!(!plan.modifies_path);
    }

    #[test]
    fn winget_kind_without_winget_on_path_never_shows_a_broken_command() {
        let plan = plan_update(
            InstallMethodKind::Winget,
            false,
            None,
            &probe_with(false, false, false, true),
            false,
        );

        assert_eq!(plan.strategy, LifecycleStrategy::Manual);
        assert!(!plan.available);
        assert_eq!(plan.display, "");
        assert!(plan.args.is_empty());
        assert!(plan
            .blocked_reason
            .as_deref()
            .unwrap_or_default()
            .contains("跑不通"));
    }

    #[test]
    fn scoop_and_homebrew_dispatch_by_manager() {
        let scoop = plan_update(
            InstallMethodKind::Scoop,
            false,
            None,
            &probe_with(false, true, false, true),
            false,
        );
        assert_eq!(scoop.strategy, LifecycleStrategy::Scoop);
        assert_eq!(scoop.args, vec!["update", "mise"]);
        assert_eq!(scoop.elevation, Elevation::None);

        let brew = plan_update(
            InstallMethodKind::Homebrew,
            false,
            None,
            &probe_with(false, false, true, true),
            false,
        );
        assert_eq!(brew.strategy, LifecycleStrategy::Homebrew);
        assert_eq!(brew.args, vec!["upgrade", "mise"]);
    }

    #[test]
    fn scoop_missing_on_path_downgrades_to_manual() {
        let plan = plan_update(
            InstallMethodKind::Scoop,
            false,
            None,
            &probe_with(true, false, false, true),
            false,
        );
        assert_eq!(plan.strategy, LifecycleStrategy::Manual);
        assert!(!plan.available);
        assert_eq!(plan.display, "");
    }

    #[test]
    fn unknown_kind_never_gives_a_command() {
        let plan = plan_update(
            InstallMethodKind::Unknown,
            true,
            None,
            &probe_with(true, true, true, true),
            false,
        );

        assert_eq!(plan.strategy, LifecycleStrategy::Manual);
        assert!(!plan.available);
        assert_eq!(plan.display, "");
        assert!(plan.args.is_empty());
        assert!(plan
            .blocked_reason
            .as_deref()
            .unwrap_or_default()
            .contains("安装方式"));
    }

    #[test]
    fn every_plan_states_effects_rollback_and_risks() {
        let plans = [
            plan_install(
                Platform::Windows,
                &probe_with(true, false, false, false),
                false,
            ),
            plan_install(
                Platform::Windows,
                &probe_with(false, false, false, false),
                false,
            ),
            plan_update(
                InstallMethodKind::Standalone,
                true,
                None,
                &probe_with(false, false, false, true),
                false,
            ),
            plan_update(
                InstallMethodKind::Winget,
                false,
                None,
                &probe_with(true, false, false, true),
                false,
            ),
        ];

        for plan in plans {
            assert!(!plan.effects.is_empty(), "{plan:?}");
            assert!(!plan.rollback.is_empty(), "{plan:?}");
            assert!(!plan.risks.is_empty(), "{plan:?}");
            assert!(!plan.elevation_note.is_empty(), "{plan:?}");
            assert!(!plan.doc_url.is_empty(), "{plan:?}");
            // 无论哪种方式，都必须说清「不动用户的工具」。
            assert!(
                plan.effects
                    .iter()
                    .any(|item| item.contains("不改 mise 的配置文件")),
                "{plan:?}"
            );
        }
    }

    #[test]
    fn debug_override_is_surfaced_as_a_risk() {
        let plan = plan_install(
            Platform::Windows,
            &probe_with(true, false, false, false),
            true,
        );
        assert!(plan.debug_override);
        assert!(plan
            .risks
            .iter()
            .any(|item| item.contains("MISE_UI_MISE_BIN")));
    }

    #[test]
    fn execute_refuses_without_confirmation() {
        let plan = plan_install(
            Platform::Windows,
            &probe_with(true, false, false, false),
            false,
        );
        let runner = Runner::new();
        let result = execute_with(&plan, false, &|_| None, &runner);
        assert!(matches!(result, Err(Error::InvalidArgument { .. })));
    }

    #[test]
    fn execute_refuses_manual_plans() {
        let plan = plan_update(
            InstallMethodKind::Unknown,
            true,
            None,
            &probe_with(true, false, false, true),
            false,
        );
        let runner = Runner::new();
        let result = execute_with(&plan, true, &|_| None, &runner);
        assert!(matches!(result, Err(Error::InvalidArgument { .. })));
    }

    /// 计划可用但程序已消失（探测桩返回 None）：必须拒绝，且不产生任何执行。
    #[test]
    fn execute_refuses_when_the_program_vanished_after_planning() {
        let plan = plan_update(
            InstallMethodKind::Winget,
            false,
            None,
            &probe_with(true, false, false, true),
            false,
        );
        let runner = Runner::new();
        let result = execute_with(&plan, true, &|_| None, &runner);
        match result {
            Err(Error::InvalidArgument { message }) => {
                assert!(message.contains("没有执行任何命令"), "{message}");
            }
            other => panic!("expected refusal, got {other:?}"),
        }
    }

    /// 探测到的程序路径不可执行：报错而不是假装成功。
    #[test]
    fn execute_reports_io_error_for_an_unexecutable_stub() {
        let plan = plan_update(
            InstallMethodKind::Winget,
            false,
            None,
            &probe_with(true, false, false, true),
            false,
        );
        let stub = env::temp_dir().join("mise-ui-no-such-winget.exe");
        fs::remove_file(&stub).ok();
        let runner = Runner::new();
        let result = execute_with(&plan, true, &|_| Some(stub.clone()), &runner);
        assert!(matches!(result, Err(Error::Io { .. })), "{result:?}");
    }

    #[test]
    fn probe_finds_a_stub_on_the_given_path() {
        let dir = temp_dir("probe-hit");
        let name = if cfg!(windows) {
            "winget.cmd"
        } else {
            "winget"
        };
        fs::write(dir.join(name), b"stub").expect("write stub");

        let probe = Probe::from_path(Some(dir.as_os_str()), Some(OsStr::new(".EXE;.CMD;.BAT")));
        assert!(probe.winget.is_some());
        assert!(probe.scoop.is_none());
        assert!(probe.brew.is_none());

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn probe_reports_missing_programs_on_an_empty_path() {
        let dir = temp_dir("probe-miss");
        let probe = Probe::from_path(Some(dir.as_os_str()), Some(OsStr::new(".EXE")));
        assert_eq!(probe, Probe::default());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn platform_parse_never_guesses() {
        assert_eq!(Platform::parse("Windows"), Platform::Windows);
        assert_eq!(Platform::parse("macos"), Platform::Macos);
        assert_eq!(Platform::parse("linux"), Platform::Linux);
        assert_eq!(Platform::parse("freebsd"), Platform::Unknown);
        assert_eq!(Platform::parse(""), Platform::Unknown);
    }

    #[test]
    fn shared_install_method_maps_back_to_the_detected_kind() {
        for (kind, method) in [
            (InstallMethodKind::Winget, InstallMethod::Winget),
            (InstallMethodKind::Scoop, InstallMethod::Scoop),
            (InstallMethodKind::Homebrew, InstallMethod::Homebrew),
            (InstallMethodKind::Standalone, InstallMethod::Standalone),
            (InstallMethodKind::Unknown, InstallMethod::Unknown),
        ] {
            assert_eq!(kind_of(method), kind);
        }
    }
}
