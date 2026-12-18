//! Commands the UI can call. Each one is a thin wrapper over a plain
//! function that is tested without a window.

use crate::AppState;
use engram_storage::Storage;
use serde::Serialize;

/// What the UI shows about the running app. Mirrors `AppInfo` in
/// `ui/src/lib/api.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub schema_version: u32,
    pub spaces: usize,
}

/// Collect app info from storage.
pub fn collect_info(storage: &Storage) -> Result<AppInfo, String> {
    Ok(AppInfo {
        version: engram_core::VERSION.to_owned(),
        schema_version: storage.schema_version().map_err(|e| e.to_string())?,
        spaces: storage.list_spaces().map_err(|e| e.to_string())?.len(),
    })
}

#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri passes state by value.
pub fn app_info(state: tauri::State<'_, AppState>) -> Result<AppInfo, String> {
    let storage = state
        .storage
        .lock()
        .map_err(|_| "storage lock poisoned".to_owned())?;
    collect_info(&storage)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn info_reflects_storage() {
        let storage = Storage::open_in_memory().unwrap();
        storage.create_space("Math").unwrap();
        let info = collect_info(&storage).unwrap();
        assert_eq!(info.version, engram_core::VERSION);
        assert!(info.schema_version >= 1);
        assert_eq!(info.spaces, 1);
    }

    #[test]
    fn info_serializes_in_camel_case_for_the_ui() {
        let info = AppInfo {
            version: "1.2.3".into(),
            schema_version: 4,
            spaces: 5,
        };
        let json = serde_json::to_value(info).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "version": "1.2.3", "schemaVersion": 4, "spaces": 5 })
        );
    }
}
