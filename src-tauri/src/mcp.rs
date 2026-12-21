//! Commands for AI programs connected over MCP. The rules are in
//! `engram_service::assistant`, the server itself in `engram-mcp`.

// Tauri hands state and arguments over by value.
#![allow(clippy::needless_pass_by_value)]

use crate::commands::{with, CommandError, ErrorKind, Res};
use crate::AppState;
use engram_core::BatchId;
use engram_mcp::{Connection, Location};
use engram_service::assistant::{BatchView, McpAccess, UndoReport, UndoView, WaitingBatch};
use std::path::PathBuf;

type State<'a> = tauri::State<'a, AppState>;

/// Differs from the last time if an AI program changed the library.
#[tauri::command]
pub fn outside_changes(state: State<'_>) -> Res<u32> {
    with(&state, |a| Ok(a.storage().outside_changes()?))
}

#[tauri::command]
pub fn mcp_access(state: State<'_>) -> Res<McpAccess> {
    with(&state, |a| Ok(a.mcp_access()?))
}

#[tauri::command]
pub fn set_mcp_access(state: State<'_>, access: McpAccess) -> Res<()> {
    with(&state, |a| Ok(a.set_mcp_access(&access)?))
}

/// What to paste into an AI program's settings.
#[tauri::command]
pub fn mcp_connection(state: State<'_>) -> Res<Connection> {
    let exe = std::env::current_exe()
        .map_err(|e| CommandError::new(ErrorKind::Internal, e.to_string()))?;
    let variable = |name| std::env::var_os(name).map(PathBuf::from);
    let at = Location::new(
        &exe,
        variable("APPIMAGE").as_deref(),
        variable("APPDIR").as_deref(),
    );
    Ok(engram_mcp::connection(&at, &state.db, cfg!(windows)))
}

#[tauri::command]
pub fn mcp_batches(state: State<'_>) -> Res<Vec<BatchView>> {
    with(&state, |a| Ok(a.mcp_batches()?))
}

#[tauri::command]
pub fn preview_mcp_undo(state: State<'_>, id: BatchId) -> Res<UndoView> {
    with(&state, |a| Ok(a.preview_mcp_undo(id)?))
}

#[tauri::command]
pub fn undo_mcp_batch(state: State<'_>, id: BatchId, everything: bool) -> Res<UndoReport> {
    with(&state, |a| Ok(a.undo_mcp_batch(id, everything)?))
}

#[tauri::command]
pub fn mcp_waiting(state: State<'_>) -> Res<Vec<WaitingBatch>> {
    with(&state, |a| Ok(a.mcp_waiting()?))
}

/// `without` are the indexes of the exercises the learner does not want.
#[tauri::command]
pub fn accept_mcp_batch(state: State<'_>, id: BatchId, without: Vec<usize>) -> Res<u32> {
    with(&state, |a| Ok(a.accept_mcp_batch(id, &without)?))
}

#[tauri::command]
pub fn discard_mcp_batch(state: State<'_>, id: BatchId) -> Res<()> {
    with(&state, |a| Ok(a.discard_mcp_batch(id)?))
}
