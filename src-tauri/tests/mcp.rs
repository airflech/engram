//! The app itself, started the way an AI program starts it from the
//! settings text the app gives out: a real process, real pipes, a temporary
//! library.

use engram_service::assistant::McpAccess;
use engram_service::Engram;
use engram_storage::Storage;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

struct Server {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    next: u64,
}

impl Server {
    /// Start exactly what the settings text says.
    fn start(library: &Path) -> Self {
        let exe = Path::new(env!("CARGO_BIN_EXE_engram-app"));
        let at = engram_mcp::Location::new(exe, None, None);
        let config = engram_mcp::connection(&at, library, false).config;
        let config: Value = serde_json::from_str(&config).unwrap();
        let entry = &config["mcpServers"]["engram"];
        let args = entry["args"].as_array().unwrap();
        let mut child = Command::new(entry["command"].as_str().unwrap())
            .args(args.iter().map(|a| a.as_str().unwrap()))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        Self {
            input: child.stdin.take().unwrap(),
            output: BufReader::new(child.stdout.take().unwrap()),
            child,
            next: 1,
        }
    }

    fn send(&mut self, message: &Value) {
        writeln!(self.input, "{message}").unwrap();
        self.input.flush().unwrap();
    }

    fn request(&mut self, method: &str, params: &Value) -> Value {
        let id = self.next;
        self.next += 1;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        let mut line = String::new();
        self.output.read_line(&mut line).unwrap();
        // Anything but a protocol message on stdout would fail here.
        let answer: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(answer["id"], id, "{answer}");
        answer["result"].clone()
    }

    fn connect(library: &Path) -> Self {
        let mut s = Self::start(library);
        let hello = s.request(
            "initialize",
            &json!({
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": { "name": "end-to-end", "version": "1" }
            }),
        );
        assert_eq!(hello["serverInfo"]["version"], engram_core::VERSION);
        s.send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
        s
    }

    fn call(&mut self, tool: &str, arguments: &Value) -> (String, bool) {
        let r = self.request(
            "tools/call",
            &json!({ "name": tool, "arguments": arguments }),
        );
        let text = r["content"][0]["text"].as_str().unwrap().to_owned();
        (text, r["isError"] == true)
    }

    /// Close its stdin; it must end by itself with nothing left unsaid.
    fn finish(self) {
        let Self {
            child,
            input,
            mut output,
            ..
        } = self;
        drop(input);
        let mut rest = String::new();
        output.read_to_string(&mut rest).unwrap();
        assert_eq!(rest, "");
        let ended = child.wait_with_output().unwrap();
        assert!(ended.status.success(), "{ended:?}");
        assert_eq!(String::from_utf8_lossy(&ended.stderr), "");
    }
}

#[test]
fn an_ai_program_works_with_the_library_of_the_open_app() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("Папка с пробелом");
    std::fs::create_dir(&folder).unwrap();
    let library = folder.join("engram.db");
    // The app stays open the whole time.
    let mut app = Engram::new(Storage::open(&library).unwrap());
    let space = app.storage().create_space("Мед").unwrap().id;
    let topic = app.storage().create_deck(space, None, "Кости").unwrap().id;
    let mut s = Server::connect(&library);

    let (text, refused) = s.call("list_topics", &json!({}));
    assert!(
        refused && text.contains("Подключить ИИ-программу"),
        "{text}"
    );
    app.set_mcp_access(&McpAccess {
        enabled: true,
        ..McpAccess::default()
    })
    .unwrap();
    let (text, refused) = s.call("list_topics", &json!({}));
    assert!(!refused && text.contains("Кости"), "{text}");

    let seen = app.storage().outside_changes().unwrap();
    let addition = json!({
        "topic_id": topic,
        "exercises": [
            { "kind": "flashcard", "front": "Самая длинная кость", "back": "Бедренная" },
            { "kind": "true_false", "statement": "Рёбер 24", "answer": true }
        ]
    });
    let (text, refused) = s.call("add_exercises", &addition);
    assert!(!refused, "{text}");

    // The app notices, shows the new exercises and can take them back.
    assert_ne!(app.storage().outside_changes().unwrap(), seen);
    assert_eq!(app.storage().list_exercises(topic).unwrap().len(), 2);
    let batch = app.mcp_batches().unwrap().remove(0);
    assert_eq!(batch.client, "end-to-end");
    app.undo_mcp_batch(batch.id, false).unwrap();
    let (text, _) = s.call("search_exercises", &json!({}));
    assert!(text.contains("\"total\":0"), "{text}");
    s.finish();
}

#[test]
fn two_programs_can_add_at_the_same_time() {
    let dir = tempfile::tempdir().unwrap();
    let library = dir.path().join("engram.db");
    let mut app = Engram::new(Storage::open(&library).unwrap());
    let space = app.storage().create_space("Мед").unwrap().id;
    let topic = app.storage().create_deck(space, None, "Кости").unwrap().id;
    app.set_mcp_access(&McpAccess {
        enabled: true,
        ..McpAccess::default()
    })
    .unwrap();
    let programs: Vec<_> = (0..2)
        .map(|who| {
            let library = library.clone();
            std::thread::spawn(move || {
                let mut s = Server::connect(&library);
                for n in 0..15 {
                    let one = json!({ "kind": "true_false", "statement": format!("{who}-{n}"), "answer": true });
                    let args = json!({ "topic_id": topic, "exercises": [one] });
                    let (text, refused) = s.call("add_exercises", &args);
                    assert!(!refused, "{text}");
                }
                s.finish();
            })
        })
        .collect();
    for p in programs {
        p.join().unwrap();
    }
    assert_eq!(app.storage().list_exercises(topic).unwrap().len(), 30);
    assert_eq!(app.mcp_batches().unwrap().len(), 30);
}

#[test]
fn wrong_arguments_end_it_without_a_window_or_a_word_on_stdout() {
    let ended = Command::new(env!("CARGO_BIN_EXE_engram-app"))
        .arg("mcp")
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert_eq!(ended.status.code(), Some(2));
    assert_eq!(ended.stdout, b"");
    assert!(String::from_utf8_lossy(&ended.stderr).contains("--library"));
}
