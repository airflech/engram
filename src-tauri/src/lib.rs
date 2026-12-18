//! Desktop shell of engram: a thin layer that turns UI calls into use
//! cases of `engram-service`. Keep logic out of here.

mod commands;

use engram_service::Engram;
use engram_storage::Storage;
use std::sync::Mutex;
use tauri::Manager;

/// Shared application state.
#[derive(Debug)]
pub struct AppState {
    app: Mutex<Engram>,
}

/// File name of the database inside the app data folder.
const DB_FILE: &str = "engram.db";

/// Start the desktop app.
///
/// # Panics
/// If the window system cannot start; there is nothing to show then.
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let storage = Storage::open(dir.join(DB_FILE))?;
            app.manage(AppState {
                app: Mutex::new(Engram::new(storage)),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::today_summary,
            commands::today_queue,
            commands::answer,
            commands::preview_intervals,
            commands::create_space,
            commands::rename_space,
            commands::delete_space,
            commands::create_deck,
            commands::rename_deck,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running engram");
}
