use std::path::PathBuf;

use serde::Serialize;
use tauri::Manager;

use crate::db::files::get_index_stats;
use crate::db::RuntimeDiagnostics;
use crate::error::AppError;
use crate::preferences::{
    load_preferences_from_path, preferences_file_path, save_preferences_atomic, UiPreferences,
};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub data_dir: String,
    pub db_status: String,
    pub indexed_directories_count: u64,
    pub indexed_files_count: u64,
    pub missing_files_count: u64,
    pub total_size_bytes: u64,
    pub runtime: String,
}

fn resolve_app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, AppError> {
    app.path()
        .app_data_dir()
        .map_err(|err| AppError::PathResolution(err.to_string()))
}

#[tauri::command]
pub fn get_app_info(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<AppInfo, AppError> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pkg_info = app.package_info();
    let stats = state.db.with_conn(get_index_stats)?;

    Ok(AppInfo {
        name: pkg_info.name.clone(),
        version: pkg_info.version.to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        data_dir: data_dir.to_string_lossy().into_owned(),
        db_status: "ready".to_string(),
        indexed_directories_count: stats.directories_count,
        indexed_files_count: stats.active_files_count,
        missing_files_count: stats.missing_files_count,
        total_size_bytes: stats.total_size_bytes,
        runtime: "tauri".to_string(),
    })
}

#[tauri::command]
pub fn get_ui_preferences(app: tauri::AppHandle) -> Result<UiPreferences, AppError> {
    let data_dir = resolve_app_data_dir(&app)?;
    let prefs_path = preferences_file_path(&data_dir);
    load_preferences_from_path(&prefs_path)
}

#[tauri::command]
pub fn save_ui_preferences(
    app: tauri::AppHandle,
    preferences: UiPreferences,
) -> Result<UiPreferences, AppError> {
    let data_dir = resolve_app_data_dir(&app)?;
    let prefs_path = preferences_file_path(&data_dir);
    save_preferences_atomic(&prefs_path, &preferences)?;
    Ok(preferences)
}

#[tauri::command]
pub fn get_runtime_diagnostics(
    state: tauri::State<'_, AppState>,
) -> Result<RuntimeDiagnostics, AppError> {
    state.db.get_runtime_diagnostics()
}

#[tauri::command]
pub fn optimize_database(
    state: tauri::State<'_, AppState>,
) -> Result<RuntimeDiagnostics, AppError> {
    state.db.optimize_database()
}
