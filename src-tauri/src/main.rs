// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    // Before anything of the window system: as an MCP server the program has
    // no window, and stdout belongs to the protocol.
    if args.next().is_some_and(|mode| mode == engram_mcp::MODE) {
        return engram_mcp::main(args);
    }
    engram_app_lib::run();
    ExitCode::SUCCESS
}
