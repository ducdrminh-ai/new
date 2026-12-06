use crate::db::workspaces::{
    add_files_to_workspace as db_add_files, create_workspace as db_create_workspace,
    delete_workspace as db_delete_workspace, get_workspace_detail as db_get_detail,
    link_collection_to_workspace as db_link_collection, list_workspaces as db_list_workspaces,
    record_workspace_opened as db_record_opened, remove_file_from_workspace as db_remove_file,
    toggle_workspace_file_pin as db_toggle_pin,
    unlink_collection_from_workspace as db_unlink_collection,
    update_workspace as db_update_workspace, WorkspaceDetail, WorkspaceSummary,
};
use crate::error::AppError;
use crate::state::AppState;

#[tauri::command]
pub fn list_workspaces(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<WorkspaceSummary>, AppError> {
    state.db.with_conn(db_list_workspaces)
}

#[tauri::command]
pub fn get_workspace_detail(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<WorkspaceDetail, AppError> {
    state.db.with_conn(|conn| db_get_detail(conn, &id))
}

#[tauri::command]
pub fn create_workspace(
    state: tauri::State<'_, AppState>,
    name: String,
    description: Option<String>,
    icon: Option<String>,
) -> Result<WorkspaceSummary, AppError> {
    state.db.with_conn_mut(|conn| {
        db_create_workspace(
            conn,
            &name,
            description.as_deref().unwrap_or(""),
            icon.as_deref(),
        )
    })
}

#[tauri::command]
pub fn update_workspace(
    state: tauri::State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
    icon: Option<String>,
) -> Result<WorkspaceSummary, AppError> {
    state.db.with_conn(|conn| {
        db_update_workspace(
            conn,
            &id,
            &name,
            description.as_deref().unwrap_or(""),
            icon.as_deref().unwrap_or("briefcase"),
        )
    })
}

#[tauri::command]
pub fn delete_workspace(state: tauri::State<'_, AppState>, id: String) -> Result<(), AppError> {
    state.db.with_conn(|conn| db_delete_workspace(conn, &id))
}

#[tauri::command]
pub fn record_workspace_opened(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    state.db.with_conn(|conn| db_record_opened(conn, &id))
}

#[tauri::command]
pub fn add_files_to_workspace(
    state: tauri::State<'_, AppState>,
    workspace_id: String,
    file_ids: Vec<String>,
) -> Result<usize, AppError> {
    state
        .db
        .with_conn_mut(|conn| db_add_files(conn, &workspace_id, &file_ids))
}

#[tauri::command]
pub fn remove_file_from_workspace(
    state: tauri::State<'_, AppState>,
    workspace_id: String,
    file_id: String,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_remove_file(conn, &workspace_id, &file_id))
}

#[tauri::command]
pub fn toggle_workspace_file_pin(
    state: tauri::State<'_, AppState>,
    workspace_id: String,
    file_id: String,
    pinned: bool,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_toggle_pin(conn, &workspace_id, &file_id, pinned))
}

#[tauri::command]
pub fn link_collection_to_workspace(
    state: tauri::State<'_, AppState>,
    workspace_id: String,
    collection_id: String,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_link_collection(conn, &workspace_id, &collection_id))
}

#[tauri::command]
pub fn unlink_collection_from_workspace(
    state: tauri::State<'_, AppState>,
    workspace_id: String,
    collection_id: String,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_unlink_collection(conn, &workspace_id, &collection_id))
}
