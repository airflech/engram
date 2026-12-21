//! MCP server of Engram: the protocol, and nothing but the protocol.
//!
//! An AI program starts it as a child process and talks over stdin and
//! stdout; no port is opened. Every rule about what a program may see or do
//! is in `engram_service::assistant`. The library is opened anew for each
//! call, so the server never holds it while the app restores a backup or
//! upgrades it, and a change in Settings works from the next call.

mod connection;
mod server;

pub use connection::{connection, Connection, Location};
pub use server::EngramServer;

use rmcp::ServiceExt;
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;
use tokio::io::{AsyncRead, AsyncWrite};

/// First argument that makes the app run as the server.
pub const MODE: &str = "mcp";
const LIBRARY: &str = "--library";

/// Serve one program until it closes its end.
pub async fn serve<R, W>(library: PathBuf, input: R, output: W) -> Result<(), String>
where
    R: AsyncRead + Send + Unpin + 'static,
    W: AsyncWrite + Send + Unpin + 'static,
{
    let running = EngramServer::new(library)
        .serve((input, output))
        .await
        .map_err(|e| e.to_string())?;
    running.waiting().await.map_err(|e| e.to_string())?;
    Ok(())
}

fn library_from(mut args: impl Iterator<Item = OsString>) -> Option<PathBuf> {
    match (args.next(), args.next(), args.next()) {
        (Some(flag), Some(path), None) if flag == LIBRARY && !path.is_empty() => Some(path.into()),
        _ => None,
    }
}

/// The server as a process. `args` are those after [`MODE`]. Only protocol
/// messages go to stdout; problems go to stderr.
pub fn main(args: impl Iterator<Item = OsString>) -> ExitCode {
    let Some(library) = library_from(args) else {
        eprintln!("usage: {MODE} {LIBRARY} <path to engram.db>");
        return ExitCode::from(2);
    };
    let runtime = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(r) => r,
        Err(e) => {
            eprintln!("engram mcp: {e}");
            return ExitCode::FAILURE;
        }
    };
    let served = runtime.block_on(serve(library, tokio::io::stdin(), tokio::io::stdout()));
    // A read of stdin may still be pending in a thread; do not wait for it.
    runtime.shutdown_background();
    match served {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("engram mcp: {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn needs_the_library_and_nothing_else() {
        let parse = |args: &[&str]| library_from(args.iter().map(OsString::from));
        assert_eq!(parse(&["--library", "/a b"]), Some("/a b".into()));
        for bad in [
            &[][..],
            &["--library"],
            &["--library", ""],
            &["/a"],
            &["--library", "/a", "x"],
        ] {
            assert_eq!(parse(bad), None);
        }
        assert_eq!(main(std::iter::empty()), ExitCode::from(2));
    }
}
