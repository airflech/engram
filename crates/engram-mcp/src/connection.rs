//! What to put into an AI program's settings so that it finds the server.

use crate::{LIBRARY, MODE};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Where the running app is, as far as its path can be relied on later.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Location {
    /// Command that starts the app again.
    pub command: PathBuf,
    /// The path will stop working once the app closes.
    pub temporary: bool,
}

impl Location {
    /// `exe` is the running file; `appimage` and `appdir` are the variables
    /// an `AppImage` sets for itself.
    pub fn new(exe: &Path, appimage: Option<&Path>, appdir: Option<&Path>) -> Self {
        // An AppImage runs from a folder mounted anew each time; the file
        // itself stays put. The variables are inherited by programs started
        // from another AppImage, so they count only if this exe is inside.
        if let (Some(image), Some(dir)) = (appimage, appdir) {
            if exe.starts_with(dir) {
                return Self {
                    command: image.to_owned(),
                    temporary: false,
                };
            }
        }
        // macOS runs a downloaded app from a random folder until it is moved
        // by hand, and a disk image goes away when ejected.
        let temporary = exe.starts_with("/Volumes")
            || exe
                .components()
                .any(|c| c.as_os_str() == "AppTranslocation");
        Self {
            command: exe.to_owned(),
            temporary,
        }
    }
}

/// Ready text for the learner to copy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    /// JSON with `mcpServers`, as most programs take it.
    pub config: String,
    /// Command for Claude Code; absent on Windows, where shells disagree on quoting.
    pub command: Option<String>,
    /// The app runs from a temporary place: move it first.
    pub temporary: bool,
}

/// Quote for a POSIX shell.
fn quoted(text: &str) -> String {
    let plain = |c: char| c.is_ascii_alphanumeric() || "/._-+:@".contains(c);
    if !text.is_empty() && text.chars().all(plain) {
        text.to_owned()
    } else {
        format!("'{}'", text.replace('\'', r"'\''"))
    }
}

pub fn connection(at: &Location, library: &Path, windows: bool) -> Connection {
    let command = at.command.to_string_lossy();
    let library = library.to_string_lossy();
    let config = serde_json::json!({
        "mcpServers": {
            "engram": { "command": command, "args": [MODE, LIBRARY, library] }
        }
    });
    Connection {
        config: serde_json::to_string_pretty(&config).expect("plain JSON serializes"),
        command: (!windows).then(|| {
            format!(
                "claude mcp add --scope user engram -- {} {MODE} {LIBRARY} {}",
                quoted(&command),
                quoted(&library)
            )
        }),
        temporary: at.temporary,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(exe: &str) -> Location {
        Location::new(Path::new(exe), None, None)
    }

    #[test]
    fn an_appimage_is_started_by_its_own_file() {
        let image = Path::new("/home/u/Engram.AppImage");
        let dir = Path::new("/tmp/.mount_EngrAb");
        let inside = Path::new("/tmp/.mount_EngrAb/usr/bin/engram-app");
        assert_eq!(Location::new(inside, Some(image), Some(dir)).command, image);
        // Started from another AppImage, but installed on its own.
        let own = Path::new("/usr/bin/engram-app");
        assert_eq!(Location::new(own, Some(image), Some(dir)).command, own);
    }

    #[test]
    fn places_that_go_away_are_noticed() {
        assert!(!at("/Applications/Engram.app/Contents/MacOS/engram-app").temporary);
        assert!(at("/Volumes/Engram/Engram.app/Contents/MacOS/engram-app").temporary);
        assert!(at("/private/var/folders/x/T/AppTranslocation/8F/d/Engram.app/Contents/MacOS/engram-app").temporary);
    }

    #[test]
    fn the_snippet_survives_spaces_quotes_and_backslashes() {
        let c = connection(
            &at("/Applications/My Apps/Engram"),
            Path::new("/Users/o'neil/Library/Application Support/engram.db"),
            false,
        );
        let v: serde_json::Value = serde_json::from_str(&c.config).unwrap();
        let server = &v["mcpServers"]["engram"];
        assert_eq!(server["command"], "/Applications/My Apps/Engram");
        assert_eq!(
            server["args"],
            serde_json::json!([
                "mcp",
                "--library",
                "/Users/o'neil/Library/Application Support/engram.db"
            ])
        );
        assert_eq!(
            c.command.unwrap(),
            r"claude mcp add --scope user engram -- '/Applications/My Apps/Engram' mcp --library '/Users/o'\''neil/Library/Application Support/engram.db'"
        );

        let win = r"C:\Users\Аня\AppData\Local\Engram\engram-app.exe";
        let c = connection(&at(win), Path::new(r"C:\x.db"), true);
        let v: serde_json::Value = serde_json::from_str(&c.config).unwrap();
        assert_eq!(v["mcpServers"]["engram"]["command"], win);
        assert_eq!(c.command, None);
    }
}
