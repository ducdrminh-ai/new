use crate::error::AppError;
use crate::search::{search_global as run_search_global, SearchQuery, SearchResponse};
use crate::state::AppState;

#[tauri::command]
pub fn search_global(
    state: tauri::State<'_, AppState>,
    query: SearchQuery,
) -> Result<SearchResponse, AppError> {
    state.db.with_conn(|conn| run_search_global(conn, &query))
}
