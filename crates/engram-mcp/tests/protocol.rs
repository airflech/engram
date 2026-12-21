//! The server as an AI program sees it: JSON-RPC lines in, JSON-RPC lines
//! out. The rules themselves are tested in `engram-service`.

use base64::prelude::{Engine, BASE64_STANDARD};
use engram_core::{Content, DeckId, Exercise, Rating, SpaceId};
use engram_service::assistant::McpAccess;
use engram_service::{Answer, Engram};
use engram_storage::Storage;
use jiff::{SignedDuration, Timestamp};
use serde_json::{json, Value};
use std::path::PathBuf;
use tokio::io::{split, WriteHalf};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines, ReadHalf};
use tokio::task::JoinHandle;

struct Library {
    _dir: tempfile::TempDir,
    path: PathBuf,
    app: Engram,
    space: SpaceId,
    topic: DeckId,
    secret: DeckId,
}

/// Мед: Анатомия with one exercise, Личное with one exercise.
fn library(access: &McpAccess) -> Library {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("engram.db");
    let storage = Storage::open(&path).unwrap();
    let space = storage.create_space("Мед").unwrap().id;
    let topic = storage.create_deck(space, None, "Анатомия").unwrap().id;
    let secret = storage.create_deck(space, None, "Личное").unwrap().id;
    let mut app = Engram::new(storage);
    app.set_mcp_access(access).unwrap();
    for (deck, front) in [(topic, "Самая длинная кость"), (secret, "Пароль")]
    {
        let card = Exercise {
            content: Content::Flashcard {
                front: front.into(),
                back: "Бедренная".into(),
                reversible: false,
            },
            explanation: None,
            hint: None,
        };
        app.storage_mut().add_exercise(deck, &card, &[]).unwrap();
    }
    Library {
        _dir: dir,
        path,
        app,
        space,
        topic,
        secret,
    }
}

fn on() -> McpAccess {
    McpAccess {
        enabled: true,
        review_first: false,
        topics: None,
    }
}

struct Program {
    input: WriteHalf<DuplexStream>,
    output: Lines<BufReader<ReadHalf<DuplexStream>>>,
    server: JoinHandle<Result<(), String>>,
    next: u64,
}

impl Program {
    fn start(l: &Library) -> Self {
        let (ours, theirs) = tokio::io::duplex(1 << 16);
        let (input, output) = split(theirs);
        let server = tokio::spawn(engram_mcp::serve(l.path.clone(), input, output));
        let (output, input) = split(ours);
        Self {
            input,
            output: BufReader::new(output).lines(),
            server,
            next: 1,
        }
    }

    /// Connect the way programs did before the 2026-07-28 revision.
    async fn connect(l: &Library) -> Self {
        let mut p = Self::start(l);
        let hello = p.request("initialize", initialize()).await;
        assert_eq!(hello["result"]["serverInfo"]["name"], "engram");
        p.send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .await;
        p
    }

    async fn send(&mut self, message: &Value) {
        let line = format!("{message}\n");
        self.input.write_all(line.as_bytes()).await.unwrap();
    }

    async fn request(&mut self, method: &str, params: Value) -> Value {
        let id = self.next;
        self.next += 1;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await;
        let line = self.output.next_line().await.unwrap().unwrap();
        let answer: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(answer["id"], id, "{answer}");
        answer
    }

    /// Text of a tool's answer and whether it is a refusal.
    async fn call(&mut self, tool: &str, arguments: Value) -> (String, bool) {
        let answer = self
            .request(
                "tools/call",
                json!({ "name": tool, "arguments": arguments }),
            )
            .await;
        let result = &answer["result"];
        (
            result["content"][0]["text"]
                .as_str()
                .unwrap_or_else(|| panic!("no text: {answer}"))
                .to_owned(),
            result["isError"] == true,
        )
    }

    async fn ok(&mut self, tool: &str, arguments: Value) -> Value {
        let (text, refused) = self.call(tool, arguments).await;
        assert!(!refused, "{text}");
        serde_json::from_str(&text).unwrap()
    }

    async fn refused(&mut self, tool: &str, arguments: Value) -> String {
        let (text, refused) = self.call(tool, arguments).await;
        assert!(refused, "{text}");
        text
    }
}

fn initialize() -> Value {
    json!({
        "protocolVersion": "2025-11-25",
        "capabilities": {},
        "clientInfo": { "name": "test-client", "title": "Проверка", "version": "1" }
    })
}

const TOOLS: [&str; 5] = [
    "add_exercises",
    "create_topic",
    "get_weak_spots",
    "list_topics",
    "search_exercises",
];

#[tokio::test]
async fn describes_its_tools_and_offers_nothing_that_destroys() {
    let l = library(&on());
    let mut p = Program::connect(&l).await;
    let answer = p.request("tools/list", json!({})).await;
    let tools = answer["result"]["tools"].as_array().unwrap();
    let mut names: Vec<_> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    names.sort_unstable();
    assert_eq!(names, TOOLS);
    for t in tools {
        let name = t["name"].as_str().unwrap();
        assert!(t["description"].as_str().unwrap().len() > 40, "{name}");
        assert_eq!(t["inputSchema"]["type"], "object", "{name}");
        let hints = &t["annotations"];
        let reads = !["add_exercises", "create_topic"].contains(&name);
        assert_eq!(hints["readOnlyHint"], reads, "{name}");
        assert_eq!(hints["openWorldHint"], false, "{name}");
        if !reads {
            assert_eq!(hints["destructiveHint"], false, "{name}");
        }
    }
    // The model learns every kind of exercise from the schema.
    let schema = answer.to_string();
    for kind in [
        "flashcard",
        "cloze",
        "multiple_choice",
        "true_false",
        "type_in",
        "matching",
        "categorize",
        "ordering",
        "image_occlusion",
        "free_recall",
    ] {
        assert!(schema.contains(&format!("\"{kind}\"")), "{kind}");
    }
}

#[tokio::test]
async fn while_off_every_call_says_where_to_switch_it_on() {
    let mut l = library(&McpAccess::default());
    let mut p = Program::connect(&l).await;
    for tool in TOOLS {
        // Well-formed or not, and for a tool that does not exist too.
        for args in [json!({}), json!({ "nonsense": 1 })] {
            let text = p.refused(tool, args).await;
            assert!(text.contains("«Подключить ИИ-программу»"), "{tool}: {text}");
        }
    }
    assert!(p.refused("nope", json!({})).await.contains("switched off"));

    // Settings work from the next call, in both directions.
    l.app.set_mcp_access(&on()).unwrap();
    p.ok("list_topics", json!({})).await;
    l.app.set_mcp_access(&McpAccess::default()).unwrap();
    p.refused("list_topics", json!({})).await;
}

#[tokio::test]
async fn reads_topics_exercises_and_weak_spots() {
    let mut l = library(&on());
    let id = l.app.storage().list_exercises(l.topic).unwrap()[0].id;
    let long_ago = Timestamp::now() - SignedDuration::from_hours(24 * 300);
    let good = Answer::SelfRated {
        rating: Rating::Good,
    };
    l.app.answer(id, &good, 1000, long_ago).unwrap();

    let mut p = Program::connect(&l).await;
    let topics = p.ok("list_topics", json!({})).await;
    assert_eq!(topics["spaces"][0]["name"], "Мед");
    assert_eq!(topics["spaces"][0]["topics"][0]["topic_id"], l.topic.0);

    let found = p.ok("search_exercises", json!({ "query": "КОСТЬ" })).await;
    assert_eq!(found["total"], 1);
    assert_eq!(found["exercises"][0]["exercise"]["back"], "Бедренная");
    let page = p
        .ok("search_exercises", json!({ "limit": 1, "offset": 1 }))
        .await;
    assert_eq!(
        (&page["total"], page["exercises"].as_array().unwrap().len()),
        (&json!(2), 1)
    );

    let weak = p
        .ok(
            "get_weak_spots",
            json!({ "topic_id": l.topic.0, "limit": 5 }),
        )
        .await;
    assert_eq!(weak["total"], 1);
    assert_eq!(weak["topics"][0]["topic"], "Мед › Анатомия");
}

#[tokio::test]
async fn creates_topics_and_adds_exercises_with_pictures() {
    let l = library(&on());
    let mut p = Program::connect(&l).await;
    let made = p
        .ok(
            "create_topic",
            json!({ "space_id": l.space.0, "name": "Биохимия" }),
        )
        .await;
    assert_eq!(
        (&made["status"], &made["topics_created"]),
        (&json!("added"), &json!(1))
    );
    let inside = json!({ "parent_topic_id": made["topic_id"], "name": "Ферменты" });
    p.ok("create_topic", inside).await;

    let png = BASE64_STANDARD.encode(b"\x89PNG\r\n\x1a\n0000");
    let added = p
        .ok(
            "add_exercises",
            json!({
                "topic_id": l.topic.0,
                "new_topics": ["Сердце"],
                "exercises": [
                    { "kind": "true_false", "statement": "![схема](media:a.png) Клапанов четыре", "answer": true, "tags": ["экзамен"] },
                    { "kind": "ordering", "prompt": "Путь крови", "items": ["предсердие", "желудочек", "аорта"] }
                ],
                "pictures": [{ "name": "a.png", "data": png }]
            }),
        )
        .await;
    assert_eq!(
        (&added["exercises"], &added["topics_created"]),
        (&json!(2), &json!(1))
    );

    // The open app sees it at once, as a batch signed by the program.
    let batches = l.app.mcp_batches().unwrap();
    assert_eq!(batches.len(), 3);
    assert_eq!(batches[0].client, "Проверка");
    assert_eq!(batches[0].places, [["Мед", "Анатомия", "Сердце"]]);
    let heart = DeckId(added["topic_id"].as_i64().unwrap());
    let stored = l.app.storage().list_exercises(heart).unwrap();
    let text = serde_json::to_string(&stored[0].exercise).unwrap();
    assert!(!text.contains("a.png"), "the name became a hash: {text}");
}

#[tokio::test]
async fn an_addition_can_wait_for_the_learner() {
    let l = library(&McpAccess {
        review_first: true,
        ..on()
    });
    let mut p = Program::connect(&l).await;
    let args = json!({ "topic_id": l.topic.0, "exercises": [{ "kind": "true_false", "statement": "x", "answer": true }] });
    let added = p.ok("add_exercises", args).await;
    assert_eq!(added["status"], "waiting_for_approval");
    assert_eq!(l.app.mcp_waiting().unwrap().len(), 1);
    assert_eq!(l.app.storage().list_exercises(l.topic).unwrap().len(), 1);
}

#[tokio::test]
async fn a_hidden_topic_cannot_be_told_from_a_missing_one() {
    let mut l = library(&on());
    let topics = Some(vec![l.topic]);
    l.app.set_mcp_access(&McpAccess { topics, ..on() }).unwrap();
    let mut p = Program::connect(&l).await;
    for tool in ["list_topics", "search_exercises", "get_weak_spots"] {
        let (text, _) = p.call(tool, json!({})).await;
        assert!(
            !text.contains("Личное") && !text.contains("Пароль"),
            "{tool}: {text}"
        );
    }
    let one = json!([{ "kind": "true_false", "statement": "x", "answer": true }]);
    for (tool, key, rest) in [
        ("search_exercises", "topic_id", json!({})),
        ("get_weak_spots", "topic_id", json!({})),
        ("create_topic", "parent_topic_id", json!({ "name": "x" })),
        ("add_exercises", "topic_id", json!({ "exercises": one })),
    ] {
        let mut texts = Vec::new();
        for id in [l.secret.0, 9999] {
            let mut args = rest.clone();
            args[key] = json!(id);
            texts.push(p.refused(tool, args).await);
        }
        assert_eq!(texts[0], texts[1], "{tool}");
    }
    let top = json!({ "space_id": l.space.0, "name": "x" });
    assert!(p
        .refused("create_topic", top)
        .await
        .contains("chosen topics"));
}

#[tokio::test]
async fn mistakes_come_back_as_text_the_model_can_act_on() {
    let l = library(&on());
    let mut p = Program::connect(&l).await;
    let t = l.topic.0;
    let many: Vec<_> = (0..6)
        .map(|n| json!({ "name": n.to_string(), "data": "" }))
        .collect();
    let good = json!([{ "kind": "true_false", "statement": "x", "answer": true }]);
    for (args, expected) in [
        (json!({ "topic_id": t }), "exercises"),
        (json!({ "topic_id": t, "exercises": [] }), "empty"),
        (
            json!({ "topic_id": "one", "exercises": good }),
            "expected i64",
        ),
        (
            json!({ "topic_id": t, "exercises": good, "delete": true }),
            "delete",
        ),
        (json!({ "exercises": good }), "pass either"),
        (
            json!({ "topic_id": t, "space_id": l.space.0, "exercises": good }),
            "not both",
        ),
        (
            json!({ "topic_id": t, "exercises": [{ "kind": "riddle" }] }),
            "riddle",
        ),
        (
            json!({ "topic_id": t, "exercises": good, "pictures": many }),
            "at most 5",
        ),
        (
            json!({ "topic_id": t, "exercises": good, "pictures": [{ "name": "a.png", "data": "%%" }] }),
            "base64",
        ),
    ] {
        let text = p.refused("add_exercises", args.clone()).await;
        assert!(text.contains(expected), "{args}: {text}");
    }
    assert_eq!(l.app.mcp_batches().unwrap(), []);
    // The program is still served after all that.
    p.ok("list_topics", json!({})).await;
    let unknown = p
        .request(
            "tools/call",
            json!({ "name": "delete_topic", "arguments": {} }),
        )
        .await;
    assert!(unknown["error"].is_object() || unknown["result"]["isError"] == true);
}

#[tokio::test]
async fn a_library_it_cannot_open_is_explained_and_never_created() {
    let l = library(&on());
    let missing = l.path.with_file_name("other.db");
    let mut p = Program::connect(&Library {
        path: missing.clone(),
        ..l
    })
    .await;
    let text = p.refused("list_topics", json!({})).await;
    assert!(text.contains("could not open"), "{text}");
    assert!(!text.contains("other.db"), "no paths for the model: {text}");
    assert!(!missing.exists());
}

/// The revision of 2026-07-28 has no handshake: every request says who asks.
#[tokio::test]
async fn speaks_the_stateless_revision_too() {
    let l = library(&on());
    let mut p = Program::start(&l);
    let meta = json!({
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": { "name": "stateless", "version": "1" },
        "io.modelcontextprotocol/clientCapabilities": {}
    });
    let hello = p.request("server/discover", json!({ "_meta": meta })).await;
    let versions = hello["result"]["supportedVersions"].to_string();
    assert!(versions.contains("2026-07-28"), "{hello}");
    let tools = p.request("tools/list", json!({ "_meta": meta })).await;
    assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 5);
    let call = json!({
        "_meta": meta,
        "name": "create_topic",
        "arguments": { "space_id": l.space.0, "name": "Новая" }
    });
    let made = p.request("tools/call", call).await;
    assert_ne!(made["result"]["isError"], true, "{made}");
    assert_eq!(l.app.mcp_batches().unwrap()[0].client, "stateless");
}

#[tokio::test]
async fn ends_when_the_program_closes_its_side() {
    let l = library(&on());
    let mut p = Program::connect(&l).await;
    p.ok("list_topics", json!({})).await;
    p.input.shutdown().await.unwrap();
    let Program { server, .. } = p;
    server.await.unwrap().unwrap();
}
