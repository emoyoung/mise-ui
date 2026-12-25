use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use mise_core::location::{self, MiseLocation};
use mise_core::network::{self, NetworkConfig, ProbeResult, SourceRow};
use mise_core::paths::AppPaths;

/// 应用数据根：所有持久化文件的唯一入口（M10-01）。
///
/// 目录由 Tauri 按 `identifier` 解析，三平台各有默认值且升级不变：
/// Windows `%APPDATA%\dev.miseui.app`、macOS `~/Library/Application Support/dev.miseui.app`、
/// Linux `~/.local/share/dev.miseui.app`。
fn app_paths(app: &AppHandle) -> Result<AppPaths, String> {
    app.path()
        .app_data_dir()
        .map(AppPaths::new)
        .map_err(|error| format!("无法定位应用数据目录：{error}"))
}

#[tauri::command]
fn detect_mise() -> Result<mise_core::MiseInfo, String> {
    mise_core::detect_mise().map_err(|error| error.to_string())
}

/// 把 shims 加入用户 PATH 的结果（M7-29）。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ShimsPathOutcome {
    shims: String,
    changed: bool,
}

/// 同步到用户环境的结果（M7-30）。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct EnvSyncOutcome {
    bin_dir: String,
    data_dir: Option<String>,
    config_dir: Option<String>,
    path_changed: bool,
    data_changed: bool,
    config_changed: bool,
    /// 旧配置被复制到新目录时的来源路径。
    config_copied: Option<String>,
}

/// 把应用正在使用的 mise 位置与数据目录同步到**用户级环境变量**（M7-30）。
///
/// 只注入子进程时，终端里的 mise 看不到同一份数据：PowerShell 的 `mise list`
/// 会报 `(missing)`，cmd 甚至找不到 mise。这里写 HKCU 的 PATH 与 `MISE_DATA_DIR`，
/// 并广播环境变更；已打开的终端仍需新开。
#[tauri::command]
async fn sync_user_environment() -> Result<EnvSyncOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let loc = location::active();
        let base = {
            let root = loc.install_root.trim();
            if root.is_empty() {
                std::env::var("LOCALAPPDATA")
                    .map(PathBuf::from)
                    .map_err(|_| "读不到 LOCALAPPDATA".to_string())?
            } else {
                PathBuf::from(root)
            }
        };
        let bin_dir = mise_core::mise_install::paths_for(&base).1;
        let path_changed = mise_core::mise_install::append_user_path(&bin_dir)
            .map_err(|error| error.to_string())?;
        let data_dir = loc.data_dir.trim().to_string();
        let data_changed = if data_dir.is_empty() {
            false
        } else {
            mise_core::mise_install::set_user_env(mise_core::location::DATA_DIR_ENV, &data_dir)
                .map_err(|error| error.to_string())?
        };
        let config_dir = loc.config_dir.trim().to_string();
        let config_changed = if config_dir.is_empty() {
            false
        } else {
            mise_core::mise_install::set_user_env(mise_core::location::CONFIG_DIR_ENV, &config_dir)
                .map_err(|error| error.to_string())?
        };
        let config_copied = if config_dir.is_empty() {
            None
        } else {
            mise_core::location::copy_global_config(Path::new(&config_dir))
                .ok()
                .flatten()
                .map(|source| source.display().to_string())
        };
        Ok(EnvSyncOutcome {
            bin_dir: bin_dir.to_string_lossy().to_string(),
            data_dir: (!data_dir.is_empty()).then_some(data_dir),
            config_dir: (!config_dir.is_empty()).then_some(config_dir),
            path_changed,
            data_changed,
            config_changed,
            config_copied,
        })
    })
    .await
    .map_err(|error| format!("同步环境失败：{error}"))?
}

/// 把 mise 的 shims 目录加入**用户级** PATH（M7-29）。
///
/// 只追加 `HKCU\Environment\Path`，不改系统 PATH、不写 shell profile；
/// 已包含时不重复写。必须在界面二次确认后调用：它会影响之后新开的终端。
#[tauri::command]
async fn append_shims_to_path() -> Result<ShimsPathOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let info = mise_core::detect_mise().map_err(|error| error.to_string())?;
        let shims = info
            .shims_dir
            .ok_or_else(|| "mise 没有报告 shims 目录，无法加入 PATH".to_string())?;
        let changed = mise_core::mise_install::append_user_path(Path::new(&shims))
            .map_err(|error| error.to_string())?;
        Ok(ShimsPathOutcome { shims, changed })
    })
    .await
    .map_err(|error| format!("加入 PATH 失败：{error}"))?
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

/// 只读的旧版更新检查（保留兼容）：`mise outdated --json`。
/// 新界面使用 `check_tool_updates`；此命令不再在启动时被调用。
#[tauri::command]
fn check_outdated() -> Result<Vec<mise_core::OutdatedTool>, String> {
    mise_core::list_outdated().map_err(|error| error.to_string())
}

/// 工具更新检查（M11）：默认升级项 + 跨版本线候选 + 非致命提示。
///
/// 会访问网络，启动检查需受 `updates.json` 开关控制；命令本身只读，不写配置。
/// 放到阻塞线程池执行，避免网络检查占用 IPC 线程。
#[tauri::command]
async fn check_tool_updates() -> Result<mise_core::UpdateReport, String> {
    tauri::async_runtime::spawn_blocking(mise_core::updates::check_tool_updates)
        .await
        .map_err(|error| format!("检查更新失败：{error}"))?
        .map_err(|error| error.to_string())
}

/// 更新检查设置（`config/updates.json`）：启动时是否自动检查工具更新。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateSettingsView {
    path: String,
    settings: mise_core::UpdateSettings,
    recovered: bool,
}

fn update_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    app_paths(app).map(|paths| paths.update_settings())
}

#[tauri::command]
fn get_update_settings(app: AppHandle) -> Result<UpdateSettingsView, String> {
    let path = update_settings_path(&app)?;
    let loaded = mise_core::get_update_settings(&path).map_err(|error| error.to_string())?;
    Ok(UpdateSettingsView {
        path: path.display().to_string(),
        settings: loaded.settings,
        recovered: loaded.recovered,
    })
}

#[tauri::command]
fn save_update_settings(
    app: AppHandle,
    settings: mise_core::UpdateSettings,
) -> Result<UpdateSettingsView, String> {
    let path = update_settings_path(&app)?;
    // 忽略列表由专用命令维护：保存启动检查开关时以磁盘为准，避免旧前端状态覆盖刚忽略的提示。
    let existing = mise_core::get_update_settings(&path).map_err(|error| error.to_string())?;
    let mut next = settings;
    next.ignored_updates = existing.settings.ignored_updates;
    mise_core::save_update_settings(&path, &next).map_err(|error| error.to_string())?;
    let loaded = mise_core::get_update_settings(&path).map_err(|error| error.to_string())?;
    Ok(UpdateSettingsView {
        path: path.display().to_string(),
        settings: loaded.settings,
        recovered: false,
    })
}

/// 忽略一组升级提示（记录当前目标版本；目标变化后会再次提醒）。
#[tauri::command]
fn ignore_tool_updates(
    app: AppHandle,
    entries: Vec<mise_core::IgnoredUpdate>,
) -> Result<UpdateSettingsView, String> {
    let path = update_settings_path(&app)?;
    let loaded =
        mise_core::ignore_tool_updates(&path, &entries).map_err(|error| error.to_string())?;
    Ok(UpdateSettingsView {
        path: path.display().to_string(),
        settings: loaded.settings,
        recovered: loaded.recovered,
    })
}

/// 恢复所有已忽略的升级提示。
#[tauri::command]
fn clear_ignored_tool_updates(app: AppHandle) -> Result<UpdateSettingsView, String> {
    let path = update_settings_path(&app)?;
    let loaded = mise_core::clear_ignored_tool_updates(&path).map_err(|error| error.to_string())?;
    Ok(UpdateSettingsView {
        path: path.display().to_string(),
        settings: loaded.settings,
        recovered: loaded.recovered,
    })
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
    app_paths(app)
        .map(|paths| paths.basket())
        .map_err(|message| BasketFailure {
            path: String::new(),
            kind: "path",
            message,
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
    app_paths(app).map(|paths| paths.ui_state())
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

/// 当前升级任务的状态：同一时间只允许一个升级/规划任务。
///
/// 用 `Arc<Mutex<..>>` 是为了让 RAII 租约能跨线程与跨 await 持有：无论正常结束、
/// 取消还是 panic，`UpgradeLease` 的 Drop 都会把 slot 清空，不会永久卡在
/// 「已有一个升级任务正在执行」。
#[derive(Clone, Default)]
struct UpgradeRunner(std::sync::Arc<std::sync::Mutex<Option<mise_core::Runner>>>);

struct UpgradeLease {
    slot: std::sync::Arc<std::sync::Mutex<Option<mise_core::Runner>>>,
}

impl Drop for UpgradeLease {
    fn drop(&mut self) {
        match self.slot.lock() {
            Ok(mut slot) => *slot = None,
            Err(poisoned) => *poisoned.into_inner() = None,
        }
    }
}

impl UpgradeRunner {
    fn acquire(&self) -> Result<(mise_core::Runner, UpgradeLease), String> {
        let mut slot = match self.0.lock() {
            Ok(slot) => slot,
            Err(poisoned) => poisoned.into_inner(),
        };
        if slot.is_some() {
            return Err("已有一个升级任务正在执行".to_string());
        }
        let runner = mise_core::Runner::new();
        *slot = Some(runner.clone());
        Ok((
            runner,
            UpgradeLease {
                slot: self.0.clone(),
            },
        ))
    }

    fn cancel(&self) -> bool {
        let slot = match self.0.lock() {
            Ok(slot) => slot,
            Err(poisoned) => poisoned.into_inner(),
        };
        match slot.as_ref() {
            Some(runner) => {
                runner.cancel();
                true
            }
            None => false,
        }
    }
}

/// 生成升级计划（M11）：只读 + 网络解析目标；规划阶段也占用升级 slot，可被取消。
#[tauri::command]
async fn plan_upgrade(
    upgrade: State<'_, UpgradeRunner>,
    selections: Vec<mise_core::UpgradeSelection>,
) -> Result<mise_core::UpgradePlan, String> {
    let (runner, _lease) = upgrade.acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        mise_core::plan_upgrade_with_runner(selections, &runner)
    })
    .await
    .map_err(|error| format!("生成升级计划失败：{error}"))?
    .map_err(|error| error.to_string())
}

/// 启动一键升级：命令立即返回，进度通过 `upgrade://batch` 事件推送。
///
/// 核心层会重新生成计划并校验 selections 未过期；必须显式 `confirmed = true`。
/// 写配置前的原文件备份落在应用数据目录 `state/upgrade-backups/`。
#[tauri::command]
fn start_upgrade(
    app: AppHandle,
    upgrade: State<'_, UpgradeRunner>,
    selections: Vec<mise_core::UpgradeSelection>,
    confirmed: bool,
) -> Result<(), String> {
    if !confirmed {
        return Err("升级需要显式确认".to_string());
    }
    let (runner, lease) = upgrade.acquire()?;
    let backup_dir = app
        .path()
        .app_data_dir()
        .ok()
        .map(|dir| AppPaths::new(dir).upgrade_backups());
    let history_app = app.clone();
    let spawn_result = std::thread::Builder::new()
        .name("mise-upgrade".to_string())
        .spawn(move || {
            // 租约随闭包进入线程；正常退出或 panic 展开时都会清空 slot。
            let _lease = lease;
            let emit_app = app.clone();
            let mut emit = move |event: mise_core::UpgradeEvent| {
                if let mise_core::UpgradeEvent::Finished {
                    tool,
                    target,
                    status,
                    exit_code,
                    ..
                } = &event
                {
                    record_history(
                        &history_app,
                        mise_core::history::event_for_upgrade(tool, target, *status, *exit_code),
                    );
                }
                let _ = emit_app.emit("upgrade://batch", event);
            };
            if let Err(error) =
                mise_core::run_upgrade(selections, true, &runner, backup_dir.as_deref(), &mut emit)
            {
                emit(mise_core::UpgradeEvent::Failed {
                    message: error.to_string(),
                });
            }
        });
    spawn_result.map_err(|error| format!("无法启动升级线程：{error}"))?;
    Ok(())
}

/// 取消当前升级任务（或规划阶段）：置位信号并终止进程树；没有任务时返回 false。
#[tauri::command]
fn cancel_upgrade(upgrade: State<'_, UpgradeRunner>) -> Result<bool, String> {
    Ok(upgrade.cancel())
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
    app_paths(app)
        .map(|paths| paths.history())
        .map_err(|message| HistoryFailure {
            path: String::new(),
            kind: "path",
            message,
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
    let export_path = app_paths(&app)
        .map(|paths| paths.history_export())
        .map_err(|message| HistoryFailure {
            path: String::new(),
            kind: "path",
            message,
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
/// 一键安装的目标根目录。
///
/// 优先级：本次显式传入 > 已保存的设置 > 平台默认（Windows `%LOCALAPPDATA%`）。
/// 显式传入也做一次校验：向导里的输入框不能绕过 `location::validate` 的绝对路径要求。
fn resolve_install_root(explicit: Option<&str>) -> Result<PathBuf, String> {
    let root = if let Some(value) = explicit.map(str::trim).filter(|value| !value.is_empty()) {
        let probe = MiseLocation {
            install_root: value.to_string(),
            ..Default::default()
        };
        location::validate(&probe)?;
        PathBuf::from(value)
    } else {
        let saved = location::active();
        let saved_root = saved.install_root.trim();
        if !saved_root.is_empty() {
            PathBuf::from(saved_root)
        } else {
            std::env::var("LOCALAPPDATA")
                .map(PathBuf::from)
                .map_err(|_| "读不到 LOCALAPPDATA：一键安装目前只支持 Windows".to_string())?
        }
    };
    ensure_outside_app_dir(&root)?;
    Ok(root)
}

/// 应用自身安装目录（NSIS 的 `$INSTDIR`，即 exe 所在目录）。
///
/// 升级/卸载会删除这个目录，所以 mise 本体不能装进去。默认根 `%LOCALAPPDATA%`
/// 是它的父级，不会被误判。
fn app_install_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()?
        .parent()
        .map(Path::to_path_buf)
}

fn ensure_outside_app_dir(root: &Path) -> Result<(), String> {
    let Some(app_dir) = app_install_dir() else {
        return Ok(());
    };
    if path_is_within(root, &app_dir) {
        return Err(format!(
            "安装位置不能放在 mise-ui 自己的安装目录（{}）里：升级或卸载会连同它一起删除。请换一个目录。",
            app_dir.display()
        ));
    }
    Ok(())
}

/// Windows 路径大小写不敏感，且 `C:\app` 不能匹配成 `C:\app2` 的前缀。
fn path_is_within(child: &Path, parent: &Path) -> bool {
    let normalize = |path: &Path| {
        path.to_string_lossy()
            .to_lowercase()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_string()
    };
    let child = normalize(child);
    let parent = normalize(parent);
    child == parent || child.starts_with(&format!("{parent}\\"))
}

#[tauri::command]
async fn plan_mise_download(
    install_root: Option<String>,
) -> Result<mise_core::mise_install::DownloadPlan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = resolve_install_root(install_root.as_deref())?;
        let current_path = mise_core::mise_install::read_user_path().map_err(|e| e.to_string())?;
        mise_core::mise_install::plan_in(&root, Some(&root), &current_path)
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
fn install_mise_from_github(
    app: AppHandle,
    confirmed: bool,
    install_root: Option<String>,
    data_dir: Option<String>,
    config_dir: Option<String>,
) -> Result<(), String> {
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

        let explicit_root = install_root
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        let explicit_data = data_dir
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        let explicit_config = config_dir
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);

        // 参数在下载前校验：位置不合法时不该先花几分钟下载再失败。
        let probe = MiseLocation {
            install_root: explicit_root.clone().unwrap_or_default(),
            data_dir: explicit_data.clone().unwrap_or_default(),
            config_dir: explicit_config.clone().unwrap_or_default(),
            ..Default::default()
        };
        if let Err(message) = location::validate(&probe) {
            emit(serde_json::json!({ "phase": "failed", "message": message }));
            return;
        }

        let result = (|| -> Result<serde_json::Value, String> {
            let root = resolve_install_root(install_root.as_deref())?;
            let current_path =
                mise_core::mise_install::read_user_path().map_err(|e| e.to_string())?;
            let plan = mise_core::mise_install::plan_in(&root, Some(&root), &current_path)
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
            // 只有用户显式指定过位置才写进配置：平台默认值不固化，未来默认位置
            // 变化时才能跟随（也避免把 `C://Users//<name>` 这类本机路径写进配置）。
            let mut location_saved = false;
            if explicit_root.is_some() || explicit_data.is_some() || explicit_config.is_some() {
                match app_paths(&app) {
                    Ok(paths) => {
                        let mut saved = location::active();
                        if let Some(value) = explicit_root.as_deref() {
                            saved.install_root = value.to_string();
                        }
                        if let Some(value) = explicit_data.as_deref() {
                            saved.data_dir = value.to_string();
                        }
                        if let Some(value) = explicit_config.as_deref() {
                            saved.config_dir = value.to_string();
                        }
                        let path = paths.location();
                        match location::save(&path, &saved) {
                            Ok(()) => {
                                location::set_active(saved);
                                location_saved = true;
                            }
                            // 安装已经成功，保存失败不该让结果变成失败；下次检测会
                            // 回到 PATH，界面能看出位置没记住。
                            Err(error) => eprintln!("could not persist install root: {error}"),
                        }
                    }
                    Err(error) => eprintln!("{error}"),
                }
            }

            // 工具安装位置与配置目录：装完 mise 就写进用户环境（M7-30/M7-31）。
            // 否则终端里的 mise 仍看默认目录，`mise list` 会显示 `(missing)`。
            let active = location::active();
            let effective_data = active.data_dir.trim().to_string();
            let effective_config = active.config_dir.trim().to_string();
            let mut data_changed = false;
            let mut shims_changed = false;
            let mut config_changed = false;
            let mut config_copied: Option<String> = None;
            if !effective_data.is_empty() {
                data_changed = mise_core::mise_install::set_user_env(
                    mise_core::location::DATA_DIR_ENV,
                    &effective_data,
                )
                .map_err(|error| error.to_string())?;
                let shims = Path::new(&effective_data).join("shims");
                shims_changed = mise_core::mise_install::append_user_path(&shims)
                    .map_err(|error| error.to_string())?;
            }
            if !effective_config.is_empty() {
                config_changed = mise_core::mise_install::set_user_env(
                    mise_core::location::CONFIG_DIR_ENV,
                    &effective_config,
                )
                .map_err(|error| error.to_string())?;
                // 复制失败不影响安装：配置目录仍可用，用户可手动放 config.toml。
                config_copied =
                    mise_core::location::copy_global_config(Path::new(&effective_config))
                        .ok()
                        .flatten()
                        .map(|source| source.display().to_string());
            }

            Ok(serde_json::json!({
                "version": plan.version,
                "exePath": plan.exe_path.to_string_lossy(),
                "binDir": plan.bin_dir.to_string_lossy(),
                "pathChanged": path_changed,
                "locationSaved": location_saved,
                "dataDir": effective_data,
                "dataChanged": data_changed,
                "shimsChanged": shims_changed,
                "configDir": effective_config,
                "configChanged": config_changed,
                "configCopied": config_copied,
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
// 位置：应用数据与 mise 目录（M10）
// ---------------------------------------------------------------------------

/// 设置页需要的全部位置事实。
///
/// `dataRoot` 是**本应用**的数据目录；mise 的数据目录不在这里——它属于 mise，
/// 由 `MiseInfo.dataDir` 展示（可能来自系统环境变量或 mise 配置）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    location: MiseLocation,
    /// `config/mise.json` 的完整路径。
    location_path: String,
    data_root: String,
    config_dir: String,
    state_dir: String,
    /// 平台默认的解压根（Windows `%LOCALAPPDATA%`）。输入框用它当占位提示；
    /// 为空说明当前平台不支持一键安装。
    default_install_root: String,
    /// mise 默认数据目录（未自定义时展示）。
    default_data_dir: String,
    /// mise 默认配置目录（未自定义时展示）。
    default_mise_config_dir: String,
    /// 老版本数据迁移结果。启动时已迁移过，通常为空；非空说明本次刚搬完。
    migrations: Vec<mise_core::paths::Migration>,
    /// 迁移失败的文件：界面必须提示，不能让人以为数据丢了。
    migration_failures: Vec<String>,
    /// `mise.json` 损坏后按默认值恢复。
    recovered: bool,
}

fn settings_view(
    app: &AppHandle,
    location: MiseLocation,
    recovered: bool,
) -> Result<SettingsView, String> {
    let paths = app_paths(app)?;
    // 幂等：启动时已经搬过，这里再扫一次是为了覆盖「启动时迁移失败、之后权限恢复」
    // 以及「旧版本残留文件在运行期间被放回来」的情况。
    let migration = paths.migrate_legacy();
    let _ = paths.ensure_dirs();
    Ok(SettingsView {
        location,
        location_path: paths.location().to_string_lossy().to_string(),
        data_root: paths.root().to_string_lossy().to_string(),
        config_dir: paths.config_dir().to_string_lossy().to_string(),
        state_dir: paths.state_dir().to_string_lossy().to_string(),
        default_install_root: std::env::var("LOCALAPPDATA").unwrap_or_default(),
        default_data_dir: std::env::var("LOCALAPPDATA")
            .map(|base| Path::new(&base).join("mise").to_string_lossy().to_string())
            .unwrap_or_default(),
        default_mise_config_dir: mise_core::location::default_config_dir()
            .map(|dir| dir.to_string_lossy().to_string())
            .unwrap_or_default(),
        migrations: migration.moved,
        migration_failures: migration
            .failed
            .into_iter()
            .map(|item| format!("{}：{}", item.from, item.message))
            .collect(),
        recovered,
    })
}

#[tauri::command]
fn get_settings(app: AppHandle) -> Result<SettingsView, String> {
    let loaded = location::load(&app_paths(&app)?.location()).map_err(|error| error.to_string())?;
    settings_view(&app, loaded.location, loaded.recovered)
}

/// 保存 mise 位置。只写我们的 `config/mise.json`，**不写** mise 自己的配置文件。
#[tauri::command]
fn save_mise_location(app: AppHandle, location: MiseLocation) -> Result<SettingsView, String> {
    let path = app_paths(&app)?.location();
    location::save(&path, &location).map_err(|error| error.to_string())?;
    // 立刻生效：后续的 mise 调用都读新位置，不需要重启。
    location::set_active(location.clone());
    settings_view(&app, location, false)
}

/// 在文件管理器里打开一个已存在的绝对路径。
///
/// 不用 shell 拼接：Windows 用 `explorer.exe <path>` 的参数形式，macOS `open`，
/// Linux `xdg-open`。先检查存在性——`explorer` 对不存在的路径会打开「此电脑」，
/// 用户会以为按钮坏了。
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if !target.is_absolute() {
        return Err("只能打开绝对路径".to_string());
    }
    if !target.exists() {
        return Err(format!("路径不存在：{}", target.display()));
    }

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = mise_core::process::hidden_command("explorer.exe");
        command.arg(&target);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = mise_core::process::hidden_command("open");
        command.arg(&target);
        command
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut command = mise_core::process::hidden_command("xdg-open");
        command.arg(&target);
        command
    };

    // 文件管理器是异步的：不等待退出（explorer 的退出码没有意义）。
    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("无法打开文件管理器：{error}"))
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

fn network_path(app: &AppHandle) -> Result<PathBuf, String> {
    app_paths(app).map(|paths| paths.network())
}

fn network_view(
    app: &AppHandle,
    config: &NetworkConfig,
    recovered: bool,
) -> Result<NetworkView, String> {
    Ok(NetworkView {
        config: config.clone(),
        rows: network::plan(config),
        path: network_path(app)?.to_string_lossy().to_string(),
        recovered,
    })
}

#[tauri::command]
fn get_network_config(app: AppHandle) -> Result<NetworkView, String> {
    let loaded = network::load(&network_path(&app)?).map_err(|error| error.to_string())?;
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
    let path = network_path(&app)?;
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
        // 目录选择（M7-24）：只开放「选择目录」，不开放文件读写等其余对话框能力。
        .plugin(tauri_plugin_dialog::init())
        .manage(BatchRunner::default())
        .manage(UpgradeRunner::default())
        .manage(LifecycleRunner::default())
        .setup(|app| {
            if let Ok(dir) = app.path().app_data_dir() {
                let paths = AppPaths::new(dir);

                // 0.1.x 把文件直接摊在根目录下。升级后第一次启动必须搬进
                // config/ 与 state/，否则用户会以为清单和设置丢了。
                let migration = paths.migrate_legacy();
                if !migration.is_empty() {
                    eprintln!(
                        "app data migration: {} moved, {} failed",
                        migration.moved.len(),
                        migration.failed.len()
                    );
                }
                if let Err(error) = paths.ensure_dirs() {
                    // 目录建不出来时不要阻塞启动：只读页面仍可用，写入会各自报错。
                    eprintln!("could not create app data dirs: {error}");
                }

                // 网络与 mise 位置各读一次并放进全局状态：所有 mise 子进程都从这里取。
                // 读失败不阻塞启动——最坏情况是「设置没生效」，用户仍能在设置页里看到并重存。
                match network::load(&paths.network()) {
                    Ok(loaded) => network::set_active(loaded.config),
                    Err(error) => eprintln!("could not load network config: {error}"),
                }
                match location::load(&paths.location()) {
                    Ok(loaded) => location::set_active(loaded.location),
                    Err(error) => eprintln!("could not load mise location: {error}"),
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            detect_mise,
            list_tools,
            list_remote_versions,
            check_outdated,
            check_tool_updates,
            get_update_settings,
            save_update_settings,
            ignore_tool_updates,
            clear_ignored_tool_updates,
            plan_upgrade,
            start_upgrade,
            cancel_upgrade,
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
            append_shims_to_path,
            sync_user_environment,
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
            execute_uninstall,
            get_settings,
            save_mise_location,
            reveal_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running mise-ui");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 升级 slot 在 panic 展开后必须复位，不能永久报「已有一个升级任务正在执行」。
    #[test]
    fn upgrade_lease_resets_slot_on_panic() {
        let upgrade = UpgradeRunner::default();
        let (_, lease) = upgrade.acquire().expect("first acquire");
        assert!(
            upgrade.acquire().is_err(),
            "slot must be busy while lease is held"
        );
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
            let _lease = lease;
            panic!("simulated upgrade panic");
        }));
        assert!(result.is_err());
        let (_, next) = upgrade
            .acquire()
            .expect("slot must be available after panic");
        drop(next);
        let (_, another) = upgrade
            .acquire()
            .expect("slot must be available after drop");
        drop(another);
    }

    /// 安装位置防护：`C:/app` 不能把 `C:/app2` 当成子目录；Windows 路径大小写与
    /// 斜杠方向都要归一化，否则同一目录换个写法就绕过了检查。
    #[test]
    fn path_is_within_normalizes_case_and_separators() {
        let app = Path::new(r"C:/Users/me/AppData/Local/mise-ui");
        assert!(path_is_within(app, app));
        assert!(path_is_within(&app.join("sub"), app));
        assert!(path_is_within(
            Path::new(r"c:/users/ME/appdata/local/MISE-UI/sub"),
            app
        ));
        assert!(!path_is_within(
            Path::new(r"C:/Users/me/AppData/Local/mise-ui-portable"),
            app
        ));
        assert!(!path_is_within(
            Path::new(r"C:/Users/me/AppData/Local"),
            app
        ));
    }
}
