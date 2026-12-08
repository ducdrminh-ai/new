use crate::db::collections::{
    add_external_files_to_collection as db_add_external_files,
    add_files_to_collection as db_add_files, create_collection as db_create_collection,
    delete_collection as db_delete_collection, get_collection_detail as db_get_detail,
    list_collections as db_list_collections, remove_file_from_collection as db_remove_file,
    reorder_collection_files as db_reorder_files, update_collection as db_update_collection,
    AddExternalFilesResult, CollectionDetail, CollectionSummary,
};
use crate::error::AppError;
use crate::state::AppState;

#[tauri::command]
pub fn list_collections(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<CollectionSummary>, AppError> {
    state.db.with_conn(db_list_collections)
}

#[tauri::command]
pub fn get_collection_detail(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<CollectionDetail, AppError> {
    state.db.with_conn(|conn| db_get_detail(conn, &id))
}

#[tauri::command]
pub fn create_collection(
    state: tauri::State<'_, AppState>,
    name: String,
    description: Option<String>,
    icon: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<CollectionSummary, AppError> {
    state.db.with_conn_mut(|conn| {
        db_create_collection(
            conn,
            &name,
            description.as_deref().unwrap_or(""),
            icon.as_deref(),
            tags.unwrap_or_default(),
        )
    })
}

#[tauri::command]
pub fn update_collection(
    state: tauri::State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
    icon: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<CollectionSummary, AppError> {
    state.db.with_conn_mut(|conn| {
        db_update_collection(
            conn,
            &id,
            &name,
            description.as_deref().unwrap_or(""),
            icon.as_deref().unwrap_or("folder"),
            tags.unwrap_or_default(),
        )
    })
}

#[tauri::command]
pub fn delete_collection(state: tauri::State<'_, AppState>, id: String) -> Result<(), AppError> {
    state.db.with_conn(|conn| db_delete_collection(conn, &id))
}

#[tauri::command]
pub fn add_files_to_collection(
    state: tauri::State<'_, AppState>,
    collection_id: String,
    file_ids: Vec<String>,
) -> Result<usize, AppError> {
    state
        .db
        .with_conn_mut(|conn| db_add_files(conn, &collection_id, &file_ids))
}

#[tauri::command]
pub fn add_external_files_to_collection(
    state: tauri::State<'_, AppState>,
    collection_id: String,
    paths: Vec<String>,
) -> Result<AddExternalFilesResult, AppError> {
    state
        .db
        .with_conn_mut(|conn| db_add_external_files(conn, &collection_id, &paths))
}

#[tauri::command]
pub fn remove_file_from_collection(
    state: tauri::State<'_, AppState>,
    collection_id: String,
    file_id: String,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_remove_file(conn, &collection_id, &file_id))
}

#[tauri::command]
pub fn reorder_collection_files(
    state: tauri::State<'_, AppState>,
    collection_id: String,
    ordered_file_ids: Vec<String>,
) -> Result<(), AppError> {
    state
        .db
        .with_conn_mut(|conn| db_reorder_files(conn, &collection_id, &ordered_file_ids))
}
