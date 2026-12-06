use crate::db::notes::{
    create_note as db_create_note, delete_note as db_delete_note, get_note as db_get_note,
    link_note_to_file as db_link_note_to_file, list_note_tags as db_list_note_tags,
    list_notes as db_list_notes, toggle_note_favorite as db_toggle_note_favorite,
    unlink_note_from_file as db_unlink_note_from_file, update_note as db_update_note,
    CreateNoteInput, NoteFileLink, NoteListQuery, NoteRecord, NoteSummary, UpdateNoteInput,
};
use crate::error::AppError;
use crate::state::AppState;

#[tauri::command]
pub fn list_notes(
    state: tauri::State<'_, AppState>,
    query: Option<NoteListQuery>,
) -> Result<Vec<NoteSummary>, AppError> {
    let resolved = query.unwrap_or_default();
    state.db.with_conn(|conn| db_list_notes(conn, &resolved))
}

#[tauri::command]
pub fn list_file_notes(
    state: tauri::State<'_, AppState>,
    file_id: String,
    pdf_page: Option<i64>,
) -> Result<Vec<NoteSummary>, AppError> {
    let query = NoteListQuery {
        file_id: Some(file_id),
        pdf_page,
        ..Default::default()
    };
    state.db.with_conn(|conn| db_list_notes(conn, &query))
}

#[tauri::command]
pub fn get_note(state: tauri::State<'_, AppState>, id: String) -> Result<NoteRecord, AppError> {
    state.db.with_conn(|conn| db_get_note(conn, &id))
}

#[tauri::command]
pub fn create_note(
    state: tauri::State<'_, AppState>,
    input: CreateNoteInput,
) -> Result<NoteRecord, AppError> {
    state.db.with_conn_mut(|conn| db_create_note(conn, input))
}

#[tauri::command]
pub fn update_note(
    state: tauri::State<'_, AppState>,
    input: UpdateNoteInput,
) -> Result<NoteRecord, AppError> {
    state.db.with_conn_mut(|conn| db_update_note(conn, input))
}

#[tauri::command]
pub fn delete_note(state: tauri::State<'_, AppState>, id: String) -> Result<(), AppError> {
    state.db.with_conn_mut(|conn| db_delete_note(conn, &id))
}

#[tauri::command]
pub fn toggle_note_favorite(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<bool, AppError> {
    state
        .db
        .with_conn(|conn| db_toggle_note_favorite(conn, &id))
}

#[tauri::command]
pub fn link_note_to_file(
    state: tauri::State<'_, AppState>,
    note_id: String,
    file_id: String,
    pdf_page: Option<i64>,
) -> Result<NoteFileLink, AppError> {
    state
        .db
        .with_conn(|conn| db_link_note_to_file(conn, &note_id, &file_id, pdf_page))
}

#[tauri::command]
pub fn unlink_note_from_file(
    state: tauri::State<'_, AppState>,
    relation_id: String,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_unlink_note_from_file(conn, &relation_id))
}

#[tauri::command]
pub fn list_note_tags(state: tauri::State<'_, AppState>) -> Result<Vec<String>, AppError> {
    state.db.with_conn(db_list_note_tags)
}
