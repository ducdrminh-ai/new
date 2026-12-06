use crate::db::viewer::{
    create_pdf_annotation as db_create_pdf_annotation,
    delete_pdf_annotation as db_delete_pdf_annotation, list_open_tabs as db_list_open_tabs,
    list_pdf_annotations as db_list_pdf_annotations, read_binary_file as db_read_binary_file,
    read_text_file as db_read_text_file, save_open_tabs as db_save_open_tabs,
    save_text_file_atomic, BinaryFilePayload, CreatePdfAnnotationInput, OpenTabRecord,
    PdfAnnotationRecord, SaveTextFileResult, TextFilePayload,
};
use crate::error::AppError;
use crate::state::AppState;

#[tauri::command]
pub fn read_text_file(
    state: tauri::State<'_, AppState>,
    file_id: String,
) -> Result<TextFilePayload, AppError> {
    state.db.with_conn(|conn| db_read_text_file(conn, &file_id))
}

#[tauri::command]
pub fn save_text_file(
    state: tauri::State<'_, AppState>,
    file_id: String,
    content: String,
    expected_modified_at: Option<String>,
) -> Result<SaveTextFileResult, AppError> {
    state.db.with_conn(|conn| {
        save_text_file_atomic(conn, &file_id, &content, expected_modified_at.as_deref())
    })
}

#[tauri::command]
pub fn read_binary_file(
    state: tauri::State<'_, AppState>,
    file_id: String,
    max_bytes: Option<u64>,
) -> Result<BinaryFilePayload, AppError> {
    state
        .db
        .with_conn(|conn| db_read_binary_file(conn, &file_id, max_bytes))
}

#[tauri::command]
pub fn list_pdf_annotations(
    state: tauri::State<'_, AppState>,
    file_id: String,
) -> Result<Vec<PdfAnnotationRecord>, AppError> {
    state
        .db
        .with_conn(|conn| db_list_pdf_annotations(conn, &file_id))
}

#[tauri::command]
pub fn create_pdf_annotation(
    state: tauri::State<'_, AppState>,
    input: CreatePdfAnnotationInput,
) -> Result<PdfAnnotationRecord, AppError> {
    state
        .db
        .with_conn(|conn| db_create_pdf_annotation(conn, input))
}

#[tauri::command]
pub fn delete_pdf_annotation(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    state
        .db
        .with_conn(|conn| db_delete_pdf_annotation(conn, &id))
}

#[tauri::command]
pub fn list_open_tabs(state: tauri::State<'_, AppState>) -> Result<Vec<OpenTabRecord>, AppError> {
    state.db.with_conn(db_list_open_tabs)
}

#[tauri::command]
pub fn save_open_tabs(
    state: tauri::State<'_, AppState>,
    tabs: Vec<OpenTabRecord>,
) -> Result<Vec<OpenTabRecord>, AppError> {
    state.db.with_conn_mut(|conn| db_save_open_tabs(conn, tabs))
}
