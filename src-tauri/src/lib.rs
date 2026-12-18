//! Desktop shell of engram: a thin layer that turns UI calls into core
//! operations. Keep logic out of here; put it in the crates.

mod commands;

use engram_storage::Storage;
use std::sync::Mutex;
use tauri::Manager;

/// Shared application state.
#[derive(Debug)]
pub struct AppState {
    storage: Mutex<Storage>,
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
                storage: Mutex::new(storage),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![commands::app_info])
        .run(tauri::generate_context!())
        .expect("error while running engram");
}
