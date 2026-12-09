use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use mise_core::network::{self, NetworkConfig, ProbeResult, SourceRow};

#[tauri::command]
fn detect_mise() -> Result<mise_core::MiseInfo, String> {
    mise_core::detect_mise().map_err(|error| error.to_string())
}

/// 安装方式检测（M4-01）：结论 + 证据链（路径 / doctor 字段 / 自更新可用性）。
///
/// 与 `detect_mise` 分开的理由：`MiseInfo` 只带一个结论，而证据链是「可解释」的独立产物，
/// 会随重新检测变化；单独一条命令让界面能只刷新证据、不必重读工具清单。
/// 只读：读一次可执行文件路径与 `mise doctor --json`，不调用 winget/scoop/brew，不联网。
#[tauri::command]
fn detect_install_method() -> Result<mise_core::InstallMethodReport, String> {
    mise_core::detect_install_method().map_err(|error| error.to_string())
}

/// shell 集成诊断（M4-04）：四态模式 + 证据链（activate / shims / paths 对照 / shell 名）。
///
/// 只读：读一次 `mise doctor --json`，**不**调用 `mise activate`、不写任何 shell profile、
/// 不联网。修复说明由界面以纯文本给出，命令层不执行任何写入。
#[tauri::command]
fn detect_shell_integration() -> Result<mise_core::ShellIntegrationReport, String> {
    mise_core::detect_shell_integration().map_err(|error| error.to_string())
}

#[tauri::command]
fn list_tools() -> Result<Vec<mise_core::ToolInstall>, String> {
    mise_core::list_tools().map_err(|error| error.to_string())
}

/// 只读的更新检查：调用 `mise outdated --json`，不执行任何升级。
/// 会访问 registry 网络端点，因此只能由前端用户操作触发。
#[tauri::command]
fn check_outdated() -> Result<Vec<mise_core::OutdatedTool>, String> {
    mise_core::list_outdated().map_err(|error| error.to_string())
}

/// 按需读取某个工具的可安装版本（`mise ls-remote --json <tool>`）。
///
/// 只读且会访问 registry/远端，必须由用户在工具详情里显式触发，不在启动时自动调用。
/// 失败直接把原因回传前端，由界面提供重试，不做静默降级。
#[tauri::command]
fn list_remote_versions(tool: String) -> Result<Vec<mise_core::RemoteVersion>, String> {
    mise_core::list_remote_versions(&tool).map_err(|error| error.to_string())
}

/// 清单草稿的读取结果：草稿路径 + 归一后的清单。
///
/// 路径一并返回，是为了让界面能说明「选择保存在哪里」，而不是静默写文件。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BasketDraft {
    path: String,
    basket: mise_core::Basket,
}

/// 草稿读写失败时的结构化错误。
///
/// `kind` 让前端区分「草稿损坏」与「读写失败」：损坏时必须提示并保留原文件，
/// 不能静默重置（ADR-0012），因此写入入口需要被阻断。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BasketFailure {
    path: String,
    kind: &'static str,
    message: String,
}

fn draft_path(app: &AppHandle) -> Result<PathBuf, BasketFailure> {
    app.path()
        .app_data_dir()
        .map(|dir| mise_core::basket::draft_path(&dir))
        .map_err(|error| BasketFailure {
            path: String::new(),
            kind: "path",
            message: format!("could not resolve the application data directory: {error}"),
        })
}

fn failure(path: &Path, error: mise_core::Error) -> BasketFailure {
    let kind = match &error {
        mise_core::Error::Json { .. } => "corrupt",
        mise_core::Error::Io { .. } => "io",
        mise_core::Error::InvalidArgument { .. } => "invalid",
        _ => "error",
    };
    BasketFailure {
        path: path.display().to_string(),
        kind,
        message: error.to_string(),
    }
}

/// 读取清单草稿。文件不存在视为首次使用（空清单）；损坏则报错并保留原文件。
#[tauri::command]
fn load_basket(app: AppHandle) -> Result<BasketDraft, BasketFailure> {
    let path = draft_path(&app)?;
    let basket = mise_core::basket::load_draft(&path).map_err(|error| failure(&path, error))?;
    Ok(BasketDraft {
        path: path.display().to_string(),
        basket,
    })
}

/// 保存清单草稿（原子写入），并回传磁盘上的归一结果，避免前端与草稿出现两套事实。
///
/// 只写应用数据目录下的草稿文件，不触碰 mise 配置，也不执行任何 mise 命令。
#[tauri::command]
fn save_basket(app: AppHandle, basket: mise_core::Basket) -> Result<BasketDraft, BasketFailure> {
    let path = draft_path(&app)?;
    mise_core::basket::save_draft(&path, &basket).map_err(|error| failure(&path, error))?;
    let saved = mise_core::basket::load_draft(&path).map_err(|error| failure(&path, error))?;
    Ok(BasketDraft {
        path: path.display().to_string(),
        basket: saved,
    })
}

/// 首启状态：路径 + 状态 + 是否从损坏文件恢复。
///
/// `recovered` 用于界面如实说明「记录读不出来，按首次启动处理」，
/// 而不是假装用户从没看过引导（ADR-0020）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct UiStateDraft {
    path: String,
    state: mise_core::UiState,
    recovered: bool,
}

fn ui_state_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| mise_core::ui_state::state_path(&dir))
        .map_err(|error| format!("could not resolve the application data directory: {error}"))
}

/// 读取首启状态。文件不存在或损坏都按「未完成引导」返回，不阻塞应用。
#[tauri::command]
fn load_ui_state(app: AppHandle) -> Result<UiStateDraft, String> {
    let path = ui_state_path(&app)?;
    let loaded = mise_core::ui_state::load_state(&path).map_err(|error| error.to_string())?;
    Ok(UiStateDraft {
        path: path.display().to_string(),
        state: loaded.state,
        recovered: loaded.recovered,
    })
}

/// 记录「已看过引导」。只写应用数据目录下的 `ui-state.json`，不改 mise 配置。
#[tauri::command]
fn mark_onboarding_done(app: AppHandle) -> Result<UiStateDraft, String> {
    let path = ui_state_path(&app)?;
    let state =
        mise_core::ui_state::mark_onboarding_done(&path).map_err(|error| error.to_string())?;
    Ok(UiStateDraft {
        path: path.display().to_string(),
        state,
        recovered: false,
    })
}

/// 读取 registry 快照（`mise registry --json`），用于工具搜索。
///
/// 只读；结果可能较大（上千条），由界面按需过滤，不在启动时调用。
#[tauri::command]
fn list_registry() -> Result<Vec<mise_core::RegistryTool>, String> {
    mise_core::list_registry().map_err(|error| error.to_string())
}

/// 推荐组合：内置数据 + 结构校验结果。
///
/// 组合是数据不是页面（M3-01）。校验只做结构与格式，**不**联网核对版本是否存在：
/// 版本可用性在加入清单后的预检阶段暴露（ADR-0017）。工具存在性校验需要 registry
/// 快照，本命令刻意不主动拉取，遵守 ADR-0011 的按需约束。
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PresetCatalogDraft {
    catalog: mise_core::PresetCatalog,
    issues: Vec<mise_core::PresetIssue>,
}

#[tauri::command]
fn list_presets() -> Result<PresetCatalogDraft, String> {
    let catalog = mise_core::presets::catalog().map_err(|error| error.to_string())?;
    let issues = mise_core::presets::validate(&catalog, None);
    Ok(PresetCatalogDraft { catalog, issues })
}

/// 预检：把清单项与本机 `mise ls` 快照对照，算出复用 / 新装 / 升级 / 需确认。
///
/// M2-03 的边界是**只计算与展示**：本命令不调用任何 mise 子命令（快照由前端把启动或
/// 上次「重新检测」读到的工具列表传入），不联网，也不写任何文件（ADR-0017）。
#[tauri::command]
fn preflight_basket(
    basket: mise_core::Basket,
    tools: Vec<mise_core::ToolInstall>,
) -> mise_core::PreflightReport {
    mise_core::preflight::classify(&basket, &tools)
}

/// 生成安装计划（不执行）：命令、范围、目标配置文件与执行前预检。
///
/// 只读：读 doctor 与 `mise ls` 快照，不写配置、不装工具。
#[tauri::command]
fn plan_install(item: mise_core::BasketItem) -> Result<mise_core::InstallPlan, String> {
    mise_core::plan_install(item).map_err(|error| error.to_string())
}

/// 执行单个清单项。核心层会在执行前重新读快照并重算预检，
/// 并在 `confirmed = false` 时拒绝「需确认」的项（ADR-0018）。
///
/// 执行结束后写一条操作历史（M4-05）。历史写入失败**不影响**安装结果：
/// 用户要的是安装是否成功，历史只是事后回溯，失败的记录会在诊断页显示「历史不可用」。
#[tauri::command]
fn install_item(
    app: AppHandle,
    item: mise_core::BasketItem,
    confirmed: bool,
) -> Result<mise_core::InstallResult, String> {
    let result = mise_core::install_item(item, confirmed).map_err(|error| error.to_string())?;
    record_history(&app, mise_core::history::event_for_install(&result));
    Ok(result)
}

/// 批量预检 + 逐项计划（只读）：界面在确认前展示项数、需确认数、写配置次数。
#[tauri::command]
fn plan_batch(items: Vec<mise_core::BasketItem>) -> Result<mise_core::BatchPlan, String> {
    mise_core::plan_batch(items).map_err(|error| error.to_string())
}

/// 当前批次的状态：同一时间只允许一个批次，避免两个 mise 进程抢同一份配置。
#[derive(Default)]
struct BatchRunner(std::sync::Mutex<Option<mise_core::Runner>>);

/// 启动批量安装。命令立刻返回，进度通过 `install://batch` 事件推送。
///
/// 事件由后台线程发出（`started` / `line` / `finished` / `done` / `failed`）；
/// 取消走 `cancel_batch`，核心层会终止整棵进程树（ADR-0019）。
#[tauri::command]
fn start_batch(
    app: AppHandle,
    batch: State<'_, BatchRunner>,
    items: Vec<mise_core::BasketItem>,
    confirmed: bool,
) -> Result<(), String> {
    let runner = {
        let mut slot = batch
            .0
            .lock()
            .map_err(|_| "batch state poisoned".to_string())?;
        if slot.is_some() {
            return Err("已有一个安装批次正在执行".to_string());
        }
        let runner = mise_core::Runner::new();
        *slot = Some(runner.clone());
        runner
    };

    let history_items = items.clone();
    let history_app = app.clone();

    std::thread::spawn(move || {
        let emit_app = app.clone();
        let mut emit = move |event: mise_core::BatchEvent| {
            // 批量写入点：每一项的 `finished` 事件落一条历史（ADR-0030）。
            // 记录失败不影响执行与界面。
            if let mise_core::BatchEvent::Finished {
                index,
                status,
                exit_code,
                ..
            } = &event
            {
                if let Some(item) = history_items.get(*index) {
                    record_history(
                        &history_app,
                        mise_core::history::event_for_batch(item, *status, *exit_code),
                    );
                }
            }
            let _ = emit_app.emit("install://batch", event);
        };

        if let Err(error) = mise_core::install_batch(items, confirmed, &runner, &mut emit) {
            emit(mise_core::BatchEvent::Failed {
                message: error.to_string(),
            });
        }

        if let Ok(mut slot) = app.state::<BatchRunner>().0.lock() {
            *slot = None;
        }
    });

    Ok(())
}

/// 取消当前批次：置位信号并终止进程树；没有批次时返回 false。
#[tauri::command]
fn cancel_batch(batch: State<'_, BatchRunner>) -> Result<bool, String> {
    let slot = batch
        .0
        .lock()
        .map_err(|_| "batch state poisoned".to_string())?;
    match slot.as_ref() {
        Some(runner) => {
            runner.cancel();
            Ok(true)
        }
        None => Ok(false),
    }
}

/// 操作历史（M4-05）：最近 N 条 + 总条数 + 库文件路径。
///
/// 只读本机 `history.sqlite3`（应用数据目录，ADR-0026）。库打不开或表结构损坏时返回
/// 结构化错误，界面显示「历史不可用」并停用清空/导出——**不删库、不重建**（ADR-0012）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryView {
    path: String,
    total: u64,
    events: Vec<mise_core::HistoryEvent>,
}

/// 导出结果：人可读 Markdown 的落点与条数（不返回数据库文件）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryExport {
    path: String,
    count: usize,
}

/// 历史不可用时的结构化错误；`kind` 让界面区分「库损坏」与「读写失败」。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryFailure {
    path: String,
    kind: &'static str,
    message: String,
}

fn history_path(app: &AppHandle) -> Result<PathBuf, HistoryFailure> {
    app.path()
        .app_data_dir()
        .map(|dir| mise_core::history::library_path(&dir))
        .map_err(|error| HistoryFailure {
            path: String::new(),
            kind: "path",
            message: format!("could not resolve the application data directory: {error}"),
        })
}

fn history_failure(path: &Path, error: mise_core::Error) -> HistoryFailure {
    let kind = match &error {
        mise_core::Error::History { .. } => "corrupt",
        mise_core::Error::Io { .. } => "io",
        _ => "error",
    };
    HistoryFailure {
        path: path.display().to_string(),
        kind,
        message: error.to_string(),
    }
}

/// 写一条历史。失败就跳过：安装结果比历史记录重要，诊断页会如实显示库为什么不可用。
fn record_history(app: &AppHandle, event: mise_core::HistoryEvent) {
    let Ok(path) = history_path(app) else {
        return;
    };
    let Ok(history) = mise_core::History::open(&path) else {
        return;
    };
    let _ = history.record(&event);
}

/// 读取最近 `limit` 条历史（新的在前）与总条数。
#[tauri::command]
fn list_history(app: AppHandle, limit: u32) -> Result<HistoryView, HistoryFailure> {
    let path = history_path(&app)?;
    let history = mise_core::History::open(&path).map_err(|error| history_failure(&path, error))?;
    let total = history
        .total()
        .map_err(|error| history_failure(&path, error))?;
    let events = history
        .recent(limit)
        .map_err(|error| history_failure(&path, error))?;
    Ok(HistoryView {
        path: path.display().to_string(),
        total,
        events,
    })
}

/// 清空操作历史（用户显式动作，界面负责二次确认）。只删记录，不删库文件。
#[tauri::command]
fn clear_history(app: AppHandle) -> Result<HistoryView, HistoryFailure> {
    let path = history_path(&app)?;
    let history = mise_core::History::open(&path).map_err(|error| history_failure(&path, error))?;
    history
        .clear()
        .map_err(|error| history_failure(&path, error))?;
    Ok(HistoryView {
        path: path.display().to_string(),
        total: 0,
        events: Vec::new(),
    })
}

/// 导出操作历史为 Markdown，返回导出路径。**不弹系统对话框**，固定落在应用数据目录。
///
/// 内容含本机工具名与版本，界面在导出前必须提示「请自行检查」（ADR-0030）。
#[tauri::command]
fn export_history(app: AppHandle) -> Result<HistoryExport, HistoryFailure> {
    let path = history_path(&app)?;
    let history = mise_core::History::open(&path).map_err(|error| history_failure(&path, error))?;
    let export_path = app
        .path()
        .app_data_dir()
        .map(|dir| dir.join("history-export.md"))
        .map_err(|error| HistoryFailure {
            path: String::new(),
            kind: "path",
            message: format!("could not resolve the application data directory: {error}"),
        })?;
    let count = history
        .export_markdown(&export_path)
        .map_err(|error| history_failure(&export_path, error))?;
    Ok(HistoryExport {
        path: export_path.display().to_string(),
        count,
    })
}

/// mise 安装指引的计划（M4-02）：**只读**，不执行任何命令。
///
/// 探测 `winget` 是否在 PATH，按平台返回可执行的一键安装计划或手动说明。
/// 只在「检测不到 mise」时由界面调用；已装 mise 时不得出现安装入口（ADR-0020）。
#[tauri::command]
fn plan_mise_install(platform: String) -> mise_core::LifecyclePlan {
    mise_core::plan_mise_install(&platform)
}

/// mise 更新计划（M4-03）：按安装方式分派 + 探测包管理器是否在 PATH。
///
/// 只读：一次 doctor（拿安装方式与 `self_update_available`）+ 一次版本读取，不执行更新。
/// 必须由用户显式触发，不在页面加载时自动运行（ADR-0011）。
#[tauri::command]
fn plan_mise_update() -> Result<mise_core::LifecyclePlan, String> {
    mise_core::plan_mise_update().map_err(|error| error.to_string())
}

/// 当前安装/更新任务的执行器：同一时间只允许一个，避免两个包管理器抢同一份安装目录。
#[derive(Default)]
struct LifecycleRunner(std::sync::Mutex<Option<mise_core::Runner>>);

/// 执行安装/更新计划。命令**自己重新出计划**再执行，不接受前端传来的命令文本。
///
/// 用 `#[tauri::command(async)]` 放到线程池：执行可能持续数十秒，
/// 且必须让并发的 `cancel_lifecycle` 能被处理（Windows 用 `taskkill /T /F` 终止进程树）。
/// 失败不是 `Err`：非零退出码属于结果，原样回传（ADR-0018 / ADR-0029）。
#[tauri::command(async)]
fn execute_lifecycle(
    lifecycle: State<'_, LifecycleRunner>,
    action: mise_core::LifecycleAction,
    platform: String,
    confirmed: bool,
) -> Result<mise_core::LifecycleResult, String> {
    let runner = {
        let mut slot = lifecycle
            .0
            .lock()
            .map_err(|_| "lifecycle state poisoned".to_string())?;
        if slot.is_some() {
            return Err("已有一个安装或更新任务正在执行".to_string());
        }
        let runner = mise_core::Runner::new();
        *slot = Some(runner.clone());
        runner
    };

    let result = mise_core::run_lifecycle(action, &platform, confirmed, &runner);

    if let Ok(mut slot) = lifecycle.0.lock() {
        *slot = None;
    }

    let result = result.map_err(|error| error.to_string())?;

    // ------------------------------------------------------------------
    // M4-05 操作历史写入点（ADR-0026：本机 SQLite，可清理、导出前提示）。
    //
    // 这里是唯一「一次安装/更新真正结束」的位置，记录所需字段已经齐了，
    // 不需要再从界面或 plan 里二次拼装：
    //   action            = result.plan.action            （install / update）
    //   strategy          = result.plan.strategy          （selfUpdate / winget / scoop / homebrew / manual）
    //   command           = result.plan.display / result.plan.args
    //   status            = result.outcome.status         （succeeded / failed / cancelled）
    //   exit_code         = result.outcome.exit_code
    //   duration_ms       = result.outcome.duration_ms
    //   version_before/after = result.outcome.version_*
    //   detected          = result.outcome.detected      （安装后是否真的检测到 mise）
    //
    // 约束：写历史失败只记录日志，不改变本次结果；取消的记录也要落库（不算失败）。
    // 计划阶段不写历史——「看过计划但没执行」不是一次操作。
    // ------------------------------------------------------------------
    Ok(result)
}

/// 取消当前安装/更新：置位信号并终止进程树；没有任务时返回 false。
#[tauri::command]
fn cancel_lifecycle(lifecycle: State<'_, LifecycleRunner>) -> Result<bool, String> {
    let slot = lifecycle
        .0
        .lock()
        .map_err(|_| "lifecycle state poisoned".to_string())?;
    match slot.as_ref() {
        Some(runner) => {
            runner.cancel();
            Ok(true)
        }
        None => Ok(false),
    }
}

/// 项目扫描（M5-01）：从界面传入的目录向上找项目根，解析 `mise.toml` / `.tool-versions`，
/// 再与传入的 `mise ls` 快照对照出「已满足 / 有差异 / 缺失 / 不确定」。
///
/// **严格只读**：只读这两个配置文件，不调用任何 mise 子命令、不联网、不写任何文件；
/// 路径由界面给出（命令层不猜目录），快照与预检同样由前端传入（ADR-0017 / ADR-0023）。
/// 找不到配置时返回 `None`，由界面说明「这个目录不是项目根」。
#[tauri::command]
fn scan_project(
    path: String,
    tools: Vec<mise_core::ToolInstall>,
) -> Result<Option<mise_core::ProjectScan>, String> {
    mise_core::project::scan(Path::new(&path), &tools).map_err(|error| error.to_string())
}

/// 一键安装 mise（M6-03 / ADR-0034）：生成计划。
///
/// 会访问 GitHub 取最新版本，因此在阻塞线程上跑，不占 IPC 线程。
#[tauri::command]
async fn plan_mise_download() -> Result<mise_core::mise_install::DownloadPlan, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let local_appdata = std::env::var("LOCALAPPDATA")
            .map_err(|_| "读不到 LOCALAPPDATA：一键安装目前只支持 Windows".to_string())?;
        let current_path = mise_core::mise_install::read_user_path().map_err(|e| e.to_string())?;
        mise_core::mise_install::plan(std::path::Path::new(&local_appdata), &current_path)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("计划任务失败：{e}"))?
}

/// 一键安装 mise（M6-03 / ADR-0034）：下载 → 校验 → 解压 → 追加用户级 PATH。
///
/// 进度事件 `mise-install://progress`：
/// `{ "phase": "download" | "extract" | "path" | "done" | "failed", ... }`。
/// 必须显式 `confirmed`：这是会写用户环境变量的操作，与其它写入类操作同一套规矩。
#[tauri::command]
fn install_mise_from_github(app: AppHandle, confirmed: bool) -> Result<(), String> {
    if !confirmed {
        return Err("需要显式确认后才能安装".to_string());
    }

    std::thread::spawn(move || {
        let emit = {
            let app = app.clone();
            move |payload: serde_json::Value| {
                let _ = app.emit("mise-install://progress", payload);
            }
        };

        let result = (|| -> Result<serde_json::Value, String> {
            let local_appdata = std::env::var("LOCALAPPDATA")
                .map_err(|_| "读不到 LOCALAPPDATA：一键安装目前只支持 Windows".to_string())?;
            let current_path =
                mise_core::mise_install::read_user_path().map_err(|e| e.to_string())?;
            let plan =
                mise_core::mise_install::plan(std::path::Path::new(&local_appdata), &current_path)
                    .map_err(|e| e.to_string())?;

            if let Some(reason) = plan.blocked_reason() {
                return Err(reason);
            }

            let zip_path = std::env::temp_dir().join("mise-ui-mise.zip");
            mise_core::mise_install::download_and_verify(
                &plan.asset,
                &zip_path,
                &mut |done, total| {
                    emit(serde_json::json!({
                        "phase": "download",
                        "received": done,
                        "total": total,
                    }));
                },
            )
            .map_err(|e| e.to_string())?;

            emit(serde_json::json!({ "phase": "extract" }));
            mise_core::mise_install::extract_bin(&zip_path, &plan).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&zip_path);

            emit(serde_json::json!({ "phase": "path" }));
            let path_changed = mise_core::mise_install::append_user_path(&plan.bin_dir)
                .map_err(|e| e.to_string())?;

            Ok(serde_json::json!({
                "version": plan.version,
                "exePath": plan.exe_path.to_string_lossy(),
                "binDir": plan.bin_dir.to_string_lossy(),
                "pathChanged": path_changed,
            }))
        })();

        match result {
            Ok(done) => emit(serde_json::json!({ "phase": "done", "result": done })),
            Err(message) => emit(serde_json::json!({ "phase": "failed", "message": message })),
        }
    });

    Ok(())
}

// ---------------------------------------------------------------------------
// 卸载（M9-01）
// ---------------------------------------------------------------------------

/// 生成卸载计划。只读：读一次 `mise ls` 与 `mise doctor`，不执行删除。
#[tauri::command]
fn plan_uninstall(
    tool: String,
    version: Option<String>,
    remove_config: bool,
) -> Result<mise_core::UninstallPlan, String> {
    let info = mise_core::detect_mise().map_err(|error| error.to_string())?;
    let tools = mise_core::list_tools().map_err(|error| error.to_string())?;
    mise_core::uninstall::plan(&tool, version.as_deref(), &tools, &info, remove_config)
        .map_err(|error| error.to_string())
}

/// 执行卸载。必须显式确认；执行前重新取快照并重算计划，不信任界面上的旧路径。
#[tauri::command]
fn execute_uninstall(
    plan: mise_core::UninstallPlan,
    confirmed: bool,
) -> Result<mise_core::UninstallResult, String> {
    if !confirmed {
        return Err("卸载需要显式确认".to_string());
    }
    let info = mise_core::detect_mise().map_err(|error| error.to_string())?;
    let tools = mise_core::list_tools().map_err(|error| error.to_string())?;
    let fresh = mise_core::uninstall::plan(
        &plan.tool,
        plan.version.as_deref(),
        &tools,
        &info,
        plan.remove_config,
    )
    .map_err(|error| error.to_string())?;
    mise_core::uninstall::execute(&fresh, true).map_err(|error| error.to_string())
}

// ---------------------------------------------------------------------------
// 网络配置（M8-01）
// ---------------------------------------------------------------------------

/// 设置页需要的全部事实：配置、每个工具的覆盖结论、文件路径、是否从损坏中恢复。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NetworkView {
    config: NetworkConfig,
    rows: Vec<SourceRow>,
    path: String,
    recovered: bool,
}

fn network_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))
}

fn network_view(
    app: &AppHandle,
    config: &NetworkConfig,
    recovered: bool,
) -> Result<NetworkView, String> {
    let dir = network_dir(app)?;
    Ok(NetworkView {
        config: config.clone(),
        rows: network::plan(config),
        path: network::config_path(&dir).to_string_lossy().to_string(),
        recovered,
    })
}

#[tauri::command]
fn get_network_config(app: AppHandle) -> Result<NetworkView, String> {
    let dir = network_dir(&app)?;
    let loaded = network::load(&network::config_path(&dir)).map_err(|error| error.to_string())?;
    network_view(&app, &loaded.config, loaded.recovered)
}

/// 只算不存：界面在用户改选项时实时预览「每个工具会走哪个源」。
#[tauri::command]
fn preview_network(config: NetworkConfig) -> Result<Vec<SourceRow>, String> {
    network::validate(&config)?;
    Ok(network::plan(&config))
}

#[tauri::command]
fn save_network_config(app: AppHandle, config: NetworkConfig) -> Result<NetworkView, String> {
    let dir = network_dir(&app)?;
    let path = network::config_path(&dir);
    network::save(&path, &config).map_err(|error| error.to_string())?;
    // 立刻生效：后续的 mise 调用都会读到新配置，不需要重启应用。
    network::set_active(config.clone());
    network_view(&app, &config, false)
}

/// 连通性探测。会访问网络，只能由用户点击触发；探测用的是**草稿**配置，
/// 这样「先测再保存」和「保存后测」结论一致。
#[tauri::command]
async fn probe_network(config: NetworkConfig) -> Vec<ProbeResult> {
    // reqwest 的 blocking 客户端会自建 runtime，直接在 async 上下文里用会卡死
    // （Tauri 的 async 命令就跑在 async runtime 上）。放到 blocking 线程池里执行。
    tauri::async_runtime::spawn_blocking(move || network::probe(&config))
        .await
        .unwrap_or_default()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 应用自身的更新（M5-03）：只在用户点击后检查，不自动下载（ADR-0006）。
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(BatchRunner::default())
        .manage(LifecycleRunner::default())
        .setup(|app| {
            // 网络配置在启动时读一次并放进全局状态：所有 mise 子进程都从这里取代理与镜像。
            // 读失败不阻塞启动——最坏情况是「设置没生效」，用户仍能在设置页里看到并重存。
            if let Ok(dir) = app.path().app_data_dir() {
                match network::load(&network::config_path(&dir)) {
                    Ok(loaded) => network::set_active(loaded.config),
                    Err(error) => eprintln!("could not load network config: {error}"),
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            detect_mise,
            list_tools,
            list_remote_versions,
            check_outdated,
            list_registry,
            list_presets,
            load_basket,
            save_basket,
            load_ui_state,
            mark_onboarding_done,
            preflight_basket,
            plan_install,
            install_item,
            plan_batch,
            start_batch,
            cancel_batch,
            detect_install_method,
            detect_shell_integration,
            scan_project,
            list_history,
            clear_history,
            export_history,
            plan_mise_install,
            plan_mise_update,
            execute_lifecycle,
            cancel_lifecycle,
            plan_mise_download,
            install_mise_from_github,
            get_network_config,
            preview_network,
            save_network_config,
            probe_network,
            plan_uninstall,
            execute_uninstall
        ])
        .run(tauri::generate_context!())
        .expect("error while running mise-ui");
}
