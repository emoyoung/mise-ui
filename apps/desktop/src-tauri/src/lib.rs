#[tauri::command]
fn detect_mise() -> Result<mise_core::MiseInfo, String> {
    mise_core::detect_mise().map_err(|error| error.to_string())
}

#[tauri::command]
fn list_tools() -> Result<Vec<mise_core::ToolInstall>, String> {
    mise_core::list_tools().map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![detect_mise, list_tools])
        .run(tauri::generate_context!())
        .expect("error while running mise-ui");
}
