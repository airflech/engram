//! Desktop shell of engram: a thin layer that turns UI calls into use
//! cases of `engram-service`. Keep logic out of here.

mod ai;
mod commands;
mod mcp;

use engram_service::Engram;
use engram_storage::Storage;
use std::borrow::Cow;
use std::sync::Mutex;
use tauri::Manager;

/// Shared application state.
#[derive(Debug)]
pub struct AppState {
    app: Mutex<Engram>,
    /// A file read for import, waiting for the learner to confirm.
    pending: Mutex<Option<engram_service::PackFile>>,
    ai: ai::Ai,
    /// The database file and the folder of its backups.
    db: std::path::PathBuf,
    backups: std::path::PathBuf,
}

/// File name of the database inside the app data folder.
const DB_FILE: &str = "engram.db";

/// Start the desktop app.
///
/// # Panics
/// If the window system cannot start; there is nothing to show then.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db = dir.join(DB_FILE);
            let backups = dir.join("backups");
            let storage = Storage::open(&db)?;
            // A failed backup must not keep the library from opening.
            if let Err(e) =
                engram_service::backups::auto(&storage, &backups, jiff::Timestamp::now())
            {
                eprintln!("automatic backup failed: {e}");
            }
            app.manage(AppState {
                app: Mutex::new(Engram::new(storage)),
                pending: Mutex::new(None),
                ai: ai::Ai::new(Box::new(ai::SystemVault)).map_err(|e| e.message)?,
                db,
                backups,
            });
            Ok(())
        })
        // Pictures from the library, at media://localhost/<name>
        // (http://media.localhost/<name> on Windows).
        .register_uri_scheme_protocol("media", |ctx, request| {
            let (status, mime, body) = match ctx.app_handle().state::<AppState>().app.lock() {
                Ok(app) => commands::ops::media_response(&app, request.uri().path()),
                Err(_) => (500, "text/plain", Vec::new()),
            };
            tauri::http::Response::builder()
                .status(status)
                .header("Content-Type", mime)
                .header("X-Content-Type-Options", "nosniff")
                // A name is the hash of its bytes, so it never changes.
                .header("Cache-Control", "public, max-age=31536000, immutable")
                .body(Cow::Owned(body))
                .unwrap_or_else(|_| tauri::http::Response::new(Cow::Borrowed(&[][..])))
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::today_summary,
            commands::today_queue,
            commands::deck_queue,
            commands::mistakes_queue,
            commands::stats,
            commands::set_daily_goal,
            commands::list_backups,
            commands::create_backup,
            commands::restore_backup,
            commands::new_per_day,
            commands::set_new_per_day,
            commands::set_portion,
            commands::answer,
            commands::undo_answer,
            commands::preview_intervals,
            commands::create_space,
            commands::rename_space,
            commands::delete_space,
            commands::create_deck,
            commands::rename_deck,
            commands::set_deck_ink,
            commands::move_deck,
            commands::delete_deck,
            commands::list_exercises,
            commands::get_exercise,
            commands::add_exercise,
            commands::update_exercise,
            commands::move_exercise,
            commands::delete_exercise,
            commands::set_tags,
            commands::list_tags,
            commands::add_media,
            commands::read_import,
            commands::read_import_text,
            commands::import_pending,
            commands::export_pack,
            commands::ai_setup,
            commands::ai_models,
            commands::save_ai,
            commands::forget_ai,
            commands::ai_generate,
            commands::ai_stop,
            mcp::outside_changes,
            mcp::mcp_access,
            mcp::set_mcp_access,
            mcp::mcp_connection,
            mcp::mcp_batches,
            mcp::preview_mcp_undo,
            mcp::undo_mcp_batch,
            mcp::mcp_waiting,
            mcp::accept_mcp_batch,
            mcp::discard_mcp_batch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running engram");
}
