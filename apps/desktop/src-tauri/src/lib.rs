#[tauri::command]
fn detect_mise() -> Result<mise_core::MiseInfo, String> {
    mise_core::detect_mise().map_err(|error| error.to_string())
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            detect_mise,
            list_tools,
            check_outdated
        ])
        .run(tauri::generate_context!())
        .expect("error while running mise-ui");
}
