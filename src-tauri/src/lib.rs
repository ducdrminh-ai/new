pub mod commands;
pub mod db;
pub mod error;
pub mod fs_ops;
pub mod indexer;
pub mod preferences;
pub mod search;
pub mod state;
pub mod watcher;

use std::sync::Arc;

use tauri::{Emitter, Manager};

use crate::db::directories::list_directories;
use crate::db::Database;
use crate::state::AppState;
use crate::watcher::WatcherManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let db_path = data_dir.join("filepilot.db");
            let db = Database::open(&db_path)?;

            let app_handle = app.handle().clone();
            let mut watcher = WatcherManager::new(
                db.clone(),
                Some(Arc::new(move |evt| {
                    let _ = app_handle.emit("fs:changed", evt);
                })),
            )?;

            let existing_dirs = db.with_conn(list_directories)?;
            watcher.sync_directories(&existing_dirs, &db);

            app.manage(AppState::new(db, watcher));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::get_app_info,
            commands::system::get_ui_preferences,
            commands::system::save_ui_preferences,
            commands::system::get_runtime_diagnostics,
            commands::system::optimize_database,
            commands::directories::list_indexed_directories,
            commands::directories::get_indexing_overview,
            commands::directories::add_indexed_directory,
            commands::directories::remove_indexed_directory,
            commands::directories::toggle_directory_pause,
            commands::directories::update_directory_exclusions,
            commands::directories::trigger_reindex,
            commands::directories::cancel_indexing,
            commands::files::list_files,
            commands::files::get_file_detail,
            commands::files::get_home_dashboard,
            commands::files::toggle_favorite,
            commands::files::record_file_opened,
            commands::files::rename_file,
            commands::files::move_file,
            commands::files::copy_file,
            commands::files::delete_file,
            commands::files::open_file_external,
            commands::files::reveal_in_folder,
            commands::search::search_global,
            commands::collections::list_collections,
            commands::collections::get_collection_detail,
            commands::collections::create_collection,
            commands::collections::update_collection,
            commands::collections::delete_collection,
            commands::collections::add_files_to_collection,
            commands::collections::add_external_files_to_collection,
            commands::collections::remove_file_from_collection,
            commands::collections::reorder_collection_files,
            commands::workspaces::list_workspaces,
            commands::workspaces::get_workspace_detail,
            commands::workspaces::create_workspace,
            commands::workspaces::update_workspace,
            commands::workspaces::delete_workspace,
            commands::workspaces::record_workspace_opened,
            commands::workspaces::add_files_to_workspace,
            commands::workspaces::remove_file_from_workspace,
            commands::workspaces::toggle_workspace_file_pin,
            commands::workspaces::link_collection_to_workspace,
            commands::workspaces::unlink_collection_from_workspace,
            commands::viewer::read_text_file,
            commands::viewer::save_text_file,
            commands::viewer::read_binary_file,
            commands::viewer::list_pdf_annotations,
            commands::viewer::create_pdf_annotation,
            commands::viewer::delete_pdf_annotation,
            commands::viewer::list_open_tabs,
            commands::viewer::save_open_tabs,
            commands::notes::list_notes,
            commands::notes::list_file_notes,
            commands::notes::get_note,
            commands::notes::create_note,
            commands::notes::update_note,
            commands::notes::delete_note,
            commands::notes::toggle_note_favorite,
            commands::notes::link_note_to_file,
            commands::notes::unlink_note_from_file,
            commands::notes::list_note_tags,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FilePilot application");
}
