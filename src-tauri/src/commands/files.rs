use std::path::Path;

use serde::Serialize;
use tauri::Emitter;
use tauri_plugin_opener::OpenerExt;

use crate::db::activity::{record_activity, toggle_favorite as db_toggle_favorite};
use crate::db::files::{
    get_file_detail as db_get_file_detail, get_file_record, list_favorite_files, list_files_paged,
    list_recent_opened_files, list_recently_modified_files, FileDetail, FileListQuery, FileRecord,
    PagedFileList,
};
use crate::error::AppError;
use crate::fs_ops;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeWorkspaceStub {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    pub file_count: u64,
    pub note_count: u64,
    pub last_opened_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeDashboard {
    pub recently_opened: Vec<FileRecord>,
    pub favorites: Vec<FileRecord>,
    pub recently_modified: Vec<FileRecord>,
    pub frequent_workspaces: Vec<HomeWorkspaceStub>,
}

#[tauri::command]
pub fn list_files(
    state: tauri::State<'_, AppState>,
    query: FileListQuery,
) -> Result<PagedFileList, AppError> {
    state.db.with_conn(|conn| list_files_paged(conn, &query))
}

#[tauri::command]
pub fn get_file_detail(
    state: tauri::State<'_, AppState>,
    file_id: String,
) -> Result<FileDetail, AppError> {
    state
        .db
        .with_conn(|conn| db_get_file_detail(conn, &file_id))
}

#[tauri::command]
pub fn get_home_dashboard(state: tauri::State<'_, AppState>) -> Result<HomeDashboard, AppError> {
    state.db.with_conn(|conn| {
        let recently_opened = list_recent_opened_files(conn, 8)?;
        let favorites = list_favorite_files(conn, 8)?;
        let recently_modified = list_recently_modified_files(conn, 8)?;

        let mut ws_stmt = conn.prepare(
            "SELECT
                w.id, w.name, w.description, w.icon,
                (SELECT COUNT(*) FROM workspace_files wf WHERE wf.workspace_id = w.id),
                (SELECT COUNT(*) FROM notes n WHERE n.workspace_id = w.id),
                w.last_opened_at
             FROM workspaces w
             ORDER BY COALESCE(w.last_opened_at, w.updated_at) DESC, w.sort_order ASC
             LIMIT 6",
        )?;
        let frequent_workspaces = ws_stmt
            .query_map([], |row| {
                let fc: i64 = row.get(4)?;
                let nc: i64 = row.get(5)?;
                Ok(HomeWorkspaceStub {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    icon: row.get(3)?,
                    file_count: u64::try_from(fc.max(0)).unwrap_or(0),
                    note_count: u64::try_from(nc.max(0)).unwrap_or(0),
                    last_opened_at: row.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(HomeDashboard {
            recently_opened,
            favorites,
            recently_modified,
            frequent_workspaces,
        })
    })
}

#[tauri::command]
pub fn toggle_favorite(
    state: tauri::State<'_, AppState>,
    entity_type: String,
    entity_id: String,
) -> Result<bool, AppError> {
    state
        .db
        .with_conn(|conn| db_toggle_favorite(conn, &entity_type, &entity_id))
}

#[tauri::command]
pub fn record_file_opened(
    state: tauri::State<'_, AppState>,
    file_id: String,
) -> Result<(), AppError> {
    state.db.with_conn(|conn| {
        let _ = get_file_record(conn, &file_id)?;
        record_activity(conn, "file", &file_id, "opened", None)
    })
}

#[tauri::command]
pub fn rename_file(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    file_id: String,
    new_name: String,
) -> Result<FileRecord, AppError> {
    let record = fs_ops::rename_file(&state.db, &file_id, &new_name)?;
    let _ = app.emit("fs:changed", ());
    Ok(record)
}

#[tauri::command]
pub fn move_file(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    file_id: String,
    target_dir: String,
) -> Result<FileRecord, AppError> {
    let record = fs_ops::move_file(&state.db, &file_id, &target_dir)?;
    let _ = app.emit("fs:changed", ());
    Ok(record)
}

#[tauri::command]
pub fn copy_file(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    file_id: String,
    target_dir: String,
    new_name: Option<String>,
) -> Result<FileRecord, AppError> {
    let record = fs_ops::copy_file(&state.db, &file_id, &target_dir, new_name.as_deref())?;
    let _ = app.emit("fs:changed", ());
    Ok(record)
}

#[tauri::command]
pub fn delete_file(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    file_id: String,
    permanent: bool,
    confirmed: bool,
) -> Result<(), AppError> {
    fs_ops::delete_file(&state.db, &file_id, permanent, confirmed)?;
    let _ = app.emit("fs:changed", ());
    Ok(())
}

#[tauri::command]
pub fn open_file_external(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    file_id: String,
) -> Result<(), AppError> {
    let record = state.db.with_conn(|conn| get_file_record(conn, &file_id))?;
    if !Path::new(&record.path).exists() {
        return Err(AppError::NotFound(format!(
            "File does not exist on disk: {}",
            record.path
        )));
    }
    state
        .db
        .with_conn(|conn| record_activity(conn, "file", &file_id, "opened", None))?;
    app.opener()
        .open_path(&record.path, None::<&str>)
        .map_err(|err| AppError::Io(std::io::Error::other(err.to_string())))
}

#[tauri::command]
pub fn reveal_in_folder(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    file_id: String,
) -> Result<(), AppError> {
    let record = state.db.with_conn(|conn| get_file_record(conn, &file_id))?;
    if !Path::new(&record.path).exists() {
        return Err(AppError::NotFound(format!(
            "File does not exist on disk: {}",
            record.path
        )));
    }
    app.opener()
        .reveal_item_in_dir(&record.path)
        .map_err(|err| AppError::Io(std::io::Error::other(err.to_string())))
}
