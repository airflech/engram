use super::*;
use crate::test_util::{card, day_start, t0};
use crate::{Answer, Rating};
use engram_core::{BatchId, ExerciseId, SpaceId};
use jiff::SignedDuration;
use serde_json::{json, Value};

/// Мед: Анатомия › Кости, Биохимия. Личное: Дневник. Access is on.
struct Library {
    app: Engram,
    med: SpaceId,
    anatomy: DeckId,
    bones: DeckId,
    biochemistry: DeckId,
    diary: DeckId,
}

fn library() -> Library {
    let s = Storage::open_in_memory().unwrap();
    let med = s.create_space("Мед").unwrap().id;
    let own = s.create_space("Личное").unwrap().id;
    let anatomy = s.create_deck(med, None, "Анатомия").unwrap().id;
    let bones = s.create_deck(med, Some(anatomy), "Кости").unwrap().id;
    let biochemistry = s.create_deck(med, None, "Биохимия").unwrap().id;
    let diary = s.create_deck(own, None, "Дневник").unwrap().id;
    let mut l = Library {
        app: Engram::new(s),
        med,
        anatomy,
        bones,
        biochemistry,
        diary,
    };
    l.allow(false, None);
    l
}

impl Library {
    fn allow(&mut self, review_first: bool, topics: Option<Vec<DeckId>>) {
        self.app
            .set_mcp_access(&McpAccess {
                enabled: true,
                review_first,
                topics,
            })
            .unwrap();
    }

    fn put(&mut self, deck: DeckId, n: usize) -> ExerciseId {
        self.app
            .storage_mut()
            .add_exercise(deck, &card(n), &["экзамен"])
            .unwrap()
    }

    /// Learn an exercise long ago, so that it is fading by now.
    fn forget(&mut self, id: ExerciseId) {
        let long_ago = t0() - SignedDuration::from_hours(24 * 200);
        let rated = Answer::SelfRated {
            rating: Rating::Good,
        };
        self.app.answer(id, &rated, 1000, long_ago).unwrap();
    }

    fn exercises(&self) -> usize {
        self.app.storage().exercise_origins().unwrap().len()
    }

    fn add(&mut self, a: Addition) -> AssistantResult<Added> {
        self.app.assistant_add(a, t0())
    }

    fn only_batch(&self) -> BatchId {
        let batches = self.app.mcp_batches().unwrap();
        assert_eq!(batches.len(), 1);
        batches[0].id
    }
}

fn tf(statement: &str) -> Value {
    json!({ "kind": "true_false", "statement": statement, "answer": true })
}

fn to(topic: DeckId, path: &[&str], exercises: Vec<Value>) -> Addition {
    Addition {
        client: "claude-ai".into(),
        target: AddTarget::Topic(topic),
        path: path.iter().map(|x| (*x).to_owned()).collect(),
        exercises,
        pictures: Vec::new(),
    }
}

fn png(n: u8) -> Vec<u8> {
    [b"\x89PNG\r\n\x1a\n".as_slice(), &[n]].concat()
}

#[test]
fn everything_is_closed_until_the_learner_opens_it() {
    let mut l = library();
    let id = l.put(l.bones, 1);
    l.app.set_mcp_access(&McpAccess::default()).unwrap();
    let results = [
        l.app.assistant_gate().unwrap_err(),
        l.app.assistant_topics().unwrap_err(),
        l.app
            .assistant_search(&Search::default(), t0())
            .unwrap_err(),
        l.app.assistant_weak(None, None, t0()).unwrap_err(),
        l.add(to(l.bones, &[], vec![tf("x")])).unwrap_err(),
    ];
    for e in results {
        assert!(matches!(e, AssistantError::Off));
        assert!(e.to_string().contains("«Подключить ИИ-программу»"));
    }
    assert_eq!(l.exercises(), 1);
    assert!(l.app.storage().get_exercise(id).is_ok());
    // A library nobody configured is closed too.
    let fresh = Engram::new(Storage::open_in_memory().unwrap());
    assert!(matches!(fresh.assistant_topics(), Err(AssistantError::Off)));
}

#[test]
fn lists_topics_as_a_tree_with_counts() {
    let mut l = library();
    l.put(l.bones, 1);
    let t = l.app.assistant_topics().unwrap();
    assert!(!t.limited_to_chosen_topics && !t.additions_wait_for_approval);
    let med = t.spaces.iter().find(|s| s.name == "Мед").unwrap();
    let names: Vec<_> = med
        .topics
        .iter()
        .map(|t| (t.name.as_str(), t.parent_topic_id, t.exercises))
        .collect();
    assert_eq!(
        names,
        [
            ("Анатомия", None, 0),
            ("Кости", Some(l.anatomy), 1),
            ("Биохимия", None, 0)
        ]
    );
}

#[test]
fn search_finds_words_anywhere_and_pages() {
    let mut l = library();
    for n in 0..30 {
        l.put(l.bones, n);
    }
    l.add(to(
        l.biochemistry,
        &[],
        vec![json!({"kind": "type_in", "prompt": "Что даёт энергию?", "answers": ["Всё: АТФ"], "tags": ["клетка"]})],
    ))
    .unwrap();
    let find = |query: &str, topic, offset, limit| {
        let search = Search {
            query: query.into(),
            topic,
            offset,
            limit,
        };
        l.app.assistant_search(&search, t0()).unwrap()
    };
    let one = find("  ВСЕ атф, клетка", None, 0, None);
    assert_eq!(one.total, 1);
    assert_eq!(one.exercises[0].topic, "Мед › Биохимия");
    assert_eq!(one.exercises[0].recall_percent, None);
    assert_eq!(find("нет такого", None, 0, None).total, 0);
    assert_eq!(find("???", None, 0, None).total, 0);
    let first = find("", Some(l.anatomy), 0, None);
    assert_eq!((first.total, first.exercises.len()), (30, 20));
    let rest = find("", Some(l.anatomy), first.next_offset.unwrap(), Some(1000));
    assert_eq!((rest.exercises.len(), rest.next_offset), (10, None));
    assert_eq!(find("", None, usize::MAX, None).exercises.len(), 0);
}

#[test]
fn a_huge_exercise_does_not_flood_the_answer() {
    let mut l = library();
    let mut big = card(1);
    big.explanation = Some("щ".repeat(100_000));
    l.app
        .storage_mut()
        .add_exercise(l.bones, &big, &[])
        .unwrap();
    l.put(l.bones, 2);
    let r = l.app.assistant_search(&Search::default(), t0()).unwrap();
    assert_eq!(r.exercises[0].exercise, None);
    assert!(r.exercises[1].exercise.is_some());
}

#[test]
fn weak_spots_come_weakest_first() {
    let mut l = library();
    let old = l.put(l.bones, 1);
    let fresh = l.put(l.bones, 2);
    l.put(l.biochemistry, 3);
    l.forget(old);
    let rated = Answer::SelfRated {
        rating: Rating::Easy,
    };
    l.app.answer(fresh, &rated, 1000, t0()).unwrap();
    let w = l.app.assistant_weak(None, None, t0()).unwrap();
    assert_eq!(w.total, 1);
    assert_eq!(w.exercises[0].exercise_id, old);
    assert!(w.exercises[0].recall_percent.unwrap() < 70);
    assert_eq!(w.topics.len(), 1);
    assert_eq!(w.topics[0].topic, "Мед › Анатомия › Кости");
    assert_eq!(w.topics[0].fading_exercises, 1);
    let other = l
        .app
        .assistant_weak(Some(l.biochemistry), None, t0())
        .unwrap();
    assert_eq!((other.total, other.topics.len()), (0, 0));
}

#[test]
fn a_topic_that_is_not_shared_cannot_be_told_from_one_that_does_not_exist() {
    let mut l = library();
    let secret = l.put(l.diary, 7);
    let hidden = l.put(l.anatomy, 8);
    let seen = l.put(l.bones, 9);
    for id in [secret, hidden, seen] {
        l.forget(id);
    }
    l.allow(false, Some(vec![l.bones]));

    // Topics: neither the other space nor the topic above the shared one.
    let t = l.app.assistant_topics().unwrap();
    assert!(t.limited_to_chosen_topics);
    let text = serde_json::to_string(&t).unwrap();
    assert!(text.contains("Кости") && text.contains("Мед"));
    for name in [
        "Личное",
        "Дневник",
        "Анатомия",
        "Биохимия",
        "parent_topic_id",
    ] {
        assert!(!text.contains(name), "{name} leaks: {text}");
    }

    // Search and weak spots: only the shared topic, and no path above it.
    let all = l.app.assistant_search(&Search::default(), t0()).unwrap();
    assert_eq!(all.total, 1);
    assert_eq!(all.exercises[0].exercise_id, seen);
    assert_eq!(all.exercises[0].topic, "Мед › Кости");
    let w = l.app.assistant_weak(None, None, t0()).unwrap();
    assert_eq!((w.total, w.topics.len()), (1, 1));
    assert_eq!(w.exercises[0].exercise_id, seen);

    // Errors: the same words for a hidden topic and a missing one.
    let missing = DeckId(12_345);
    let mut answers = Vec::new();
    for topic in [l.diary, l.anatomy, missing] {
        let search = Search {
            topic: Some(topic),
            ..Search::default()
        };
        answers.push(l.app.assistant_search(&search, t0()).unwrap_err());
        answers.push(l.app.assistant_weak(Some(topic), None, t0()).unwrap_err());
        answers.push(l.add(to(topic, &[], vec![tf("x")])).unwrap_err());
        answers.push(l.add(to(topic, &["Новая"], vec![])).unwrap_err());
        // Checked before the content, which must not change the answer.
        answers.push(l.add(to(topic, &[], vec![json!(1)])).unwrap_err());
    }
    let words = AssistantError::NoTopic.to_string();
    assert!(answers.iter().all(|e| e.to_string() == words));

    // Top level: a name taken there would show, so it is closed.
    for space in [l.med, SpaceId(999)] {
        let a = Addition {
            target: AddTarget::Space(space),
            ..to(l.bones, &["Анатомия"], vec![])
        };
        assert!(matches!(l.add(a), Err(AssistantError::TopLevelClosed)));
    }

    // Subtopics of a shared topic are shared, new ones too.
    let added = l.add(to(l.bones, &["Череп"], vec![tf("x")])).unwrap();
    let inside = Search {
        topic: added.topic_id,
        ..Search::default()
    };
    assert_eq!(l.app.assistant_search(&inside, t0()).unwrap().total, 1);
}

#[test]
fn nothing_is_shared_once_the_chosen_topic_is_gone() {
    let mut l = library();
    l.allow(false, Some(vec![l.diary]));
    l.app.storage().delete_deck(l.diary).unwrap();
    // The new topic gets the id of the deleted one, not its permission.
    let new = l.app.storage().create_deck(l.med, None, "Новая").unwrap();
    assert_eq!(new.id, l.diary);
    let t = l.app.assistant_topics().unwrap();
    assert!(t.spaces.is_empty() && t.limited_to_chosen_topics);
}

#[test]
fn adds_every_kind_of_exercise_as_one_batch() {
    let mut l = library();
    let exercises = vec![
        json!({"kind": "flashcard", "front": "a", "back": "b", "reversible": true}),
        json!({"kind": "cloze", "text": "{{c1::a}} b"}),
        json!({"kind": "multiple_choice", "prompt": "p", "options": [{"text": "a", "correct": true}, {"text": "b"}]}),
        tf("s"),
        json!({"kind": "type_in", "prompt": "p", "answers": ["a"]}),
        json!({"kind": "ordering", "prompt": "p", "items": ["a", "b"]}),
        json!({"kind": "matching", "prompt": "p", "pairs": [{"left": "a", "right": "1"}, {"left": "b", "right": "2"}]}),
        json!({"kind": "categorize", "prompt": "p", "categories": [{"name": "x", "items": ["a"]}, {"name": "y", "items": ["b"]}]}),
        json!({"kind": "free_recall", "prompt": "p", "reference": "r"}),
        json!({"kind": "image_occlusion", "image": "heart.png", "regions": [{"x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2, "label": "a"}]}),
    ];
    assert_eq!(exercises.len(), engram_core::ExerciseKind::ALL.len());
    let mut a = to(l.anatomy, &["Сердце", "Клапаны"], exercises);
    a.pictures.push(NewPicture {
        name: "heart.png".into(),
        bytes: png(1),
    });
    let r = l.add(a).unwrap();
    assert_eq!(r.status, AddStatus::Added);
    assert_eq!((r.exercises, r.topics_created), (10, 2));
    let b = &l.app.mcp_batches().unwrap()[0];
    assert_eq!(
        (b.client.as_str(), b.exercises, b.topics),
        ("claude-ai", 10, 2)
    );
    assert_eq!(b.places, [["Мед", "Анатомия", "Сердце", "Клапаны"]]);
    assert_eq!(
        l.app.today_summary(t0(), day_start()).unwrap().due_count,
        10
    );
}

#[test]
fn one_bad_exercise_stops_the_whole_addition() {
    let mut l = library();
    let e = l
        .add(to(
            l.bones,
            &["Новая"],
            vec![
                tf("хорошее"),
                tf(" "),
                json!({"kind": "poem"}),
                json!({"kind": "image_occlusion", "image": "no.png", "regions": [{"x": 0.0, "y": 0.0, "width": 0.5, "height": 0.5, "label": "a"}]}),
            ],
        ))
        .unwrap_err();
    let text = e.to_string();
    assert!(text.contains("упражнение 2, statement"), "{text}");
    assert!(text.contains("неизвестный тип «poem»"), "{text}");
    assert!(text.contains("no.png"), "{text}");
    assert_eq!(l.exercises(), 0);
    assert_eq!(l.app.mcp_batches().unwrap(), []);
    assert_eq!(l.app.storage().list_decks(l.med).unwrap().len(), 3);
}

#[test]
fn sizes_are_limited() {
    let mut l = library();
    let long = "я".repeat(limits::TEXT + 1);
    let many = vec!["x"; limits::PARTS + 1];
    let tagged =
        |tags: Value| json!({"kind": "true_false", "statement": "s", "answer": true, "tags": tags});
    let cases: Vec<Addition> = vec![
        to(l.bones, &[], vec![]),
        to(l.bones, &[], vec![tf("x"); limits::EXERCISES + 1]),
        to(l.bones, &[], vec![tf(&long)]),
        to(
            l.bones,
            &[],
            vec![json!({"kind": "ordering", "prompt": "p", "items": many})],
        ),
        to(
            l.bones,
            &[],
            vec![
                json!({"kind": "matching", "prompt": "p", "pairs": [{"left": long, "right": "x"}]}),
            ],
        ),
        to(
            l.bones,
            &[],
            vec![tagged(json!(vec!["t"; limits::TAGS + 1]))],
        ),
        to(
            l.bones,
            &[],
            vec![tagged(json!(["t".repeat(limits::NAME + 1)]))],
        ),
        to(l.bones, &["x".repeat(limits::NAME + 1).as_str()], vec![]),
        to(l.bones, &[" \n"], vec![]),
        to(l.bones, &["x"; limits::DEPTH + 1], vec![]),
        Addition {
            target: AddTarget::Space(l.med),
            ..to(l.bones, &[], vec![tf("x")])
        },
        Addition {
            pictures: vec![NewPicture {
                name: "a".into(),
                bytes: b"<svg>".to_vec(),
            }],
            ..to(l.bones, &[], vec![tf("x")])
        },
        Addition {
            pictures: vec![NewPicture {
                name: "a".into(),
                bytes: [png(1), vec![0; limits::PICTURE_BYTES]].concat(),
            }],
            ..to(l.bones, &[], vec![tf("x")])
        },
        Addition {
            pictures: vec![
                NewPicture {
                    name: "a".into(),
                    bytes: png(1)
                };
                limits::PICTURES + 1
            ],
            ..to(l.bones, &[], vec![tf("x")])
        },
    ];
    for (i, a) in cases.into_iter().enumerate() {
        assert!(
            matches!(l.add(a), Err(AssistantError::Invalid(_))),
            "case {i}"
        );
    }
    assert_eq!(l.exercises(), 0);
    let ok = l.add(to(
        l.bones,
        &[],
        (0..limits::EXERCISES).map(|n| tf(&n.to_string())).collect(),
    ));
    assert_eq!(ok.unwrap().exercises, 100);
}

#[test]
fn a_day_has_a_limit_that_passes() {
    let mut l = library();
    for batch in 0..10 {
        let all = (0..100).map(|n| tf(&format!("{batch}-{n}"))).collect();
        l.add(to(l.bones, &[], all)).unwrap();
    }
    let one_more = || to(l.bones, &[], vec![tf("ещё")]);
    let (first, second) = (one_more(), one_more());
    assert!(matches!(l.add(first), Err(AssistantError::DayLimit)));
    let tomorrow = t0() + SignedDuration::from_hours(25);
    assert!(l.app.assistant_add(second, tomorrow).is_ok());

    let mut l = library();
    for n in 0..limits::ADDITIONS_A_DAY {
        l.add(to(l.bones, &[&n.to_string()], vec![])).unwrap();
    }
    let topic = to(l.bones, &["ещё"], vec![]);
    assert!(matches!(l.add(topic), Err(AssistantError::DayLimit)));
}

#[test]
fn what_is_there_already_is_not_added_twice() {
    let mut l = library();
    let first = l.add(to(l.bones, &["Череп"], vec![tf("x")])).unwrap();
    let again = l.add(to(l.bones, &["череп"], vec![tf("x")])).unwrap();
    assert_eq!(again.status, AddStatus::AlreadyThere);
    assert_eq!((again.duplicates, again.topic_id), (1, first.topic_id));
    let topic = l.add(to(l.bones, &["Череп"], vec![])).unwrap();
    assert_eq!(topic.status, AddStatus::AlreadyThere);
    assert_eq!(l.app.mcp_batches().unwrap().len(), 1);
}

#[test]
fn the_name_of_the_program_is_cleaned() {
    let mut l = library();
    let mut a = to(l.bones, &[], vec![tf("x")]);
    a.client = format!("\u{1b}[31mEvil\n{}", "x".repeat(500));
    l.add(a).unwrap();
    let name = &l.app.mcp_batches().unwrap()[0].client;
    assert!(name.starts_with("[31mEvilx") && name.chars().count() <= limits::CLIENT);
}

#[test]
fn a_batch_is_taken_back_as_a_whole() {
    let mut l = library();
    let own = l.put(l.bones, 1);
    let mut a = to(
        l.bones,
        &["Череп", "Лоб"],
        vec![
            json!({"kind": "true_false", "statement": "![](media:a.png)", "answer": true, "tags": ["новый"]}),
        ],
    );
    a.pictures.push(NewPicture {
        name: "a.png".into(),
        bytes: png(3),
    });
    l.add(a).unwrap();
    let id = l.only_batch();
    let expected = UndoReport {
        exercises: 1,
        topics: 2,
        kept: 0,
    };
    let view = l.app.preview_mcp_undo(id).unwrap();
    assert_eq!((view.untouched, view.everything), (expected, expected));
    assert_eq!(l.exercises(), 2, "a preview changes nothing");

    let shown = l
        .app
        .storage()
        .list_exercises(l.app.storage().batch_contents(id).unwrap().exercises[0].1)
        .unwrap();
    let picture = shown[0].exercise.media_refs()[0].to_owned();
    assert!(l.app.storage().get_media(&picture).is_ok());
    assert_eq!(l.app.undo_mcp_batch(id, false).unwrap(), expected);
    assert_eq!(l.exercises(), 1);
    assert!(l.app.storage().get_exercise(own).is_ok());
    assert_eq!(l.app.storage().list_decks(l.med).unwrap().len(), 3);
    assert!(l.app.storage().get_media(&picture).is_err());
    assert_eq!(l.app.storage().list_tags().unwrap(), ["экзамен"]);
    assert_eq!(l.app.mcp_batches().unwrap(), []);
    assert!(l.app.undo_mcp_batch(id, false).is_err());
    assert!(l.app.preview_mcp_undo(id).is_err());
}

#[test]
fn what_the_learner_worked_on_stays_unless_they_say_otherwise() {
    let build = || {
        let mut l = library();
        l.add(to(
            l.bones,
            &["Череп"],
            vec![tf("1"), tf("2"), tf("3"), tf("4")],
        ))
        .unwrap();
        let id = l.only_batch();
        let contents = l.app.storage().batch_contents(id).unwrap();
        l.forget(contents.exercises[0].0);
        l.app
            .storage()
            .update_exercise(contents.exercises[1].0, &card(5))
            .unwrap();
        let topic = contents.decks[0].0;
        (l, id, topic)
    };
    let (mut l, id, topic) = build();
    let view = l.app.preview_mcp_undo(id).unwrap();
    let gentle = UndoReport {
        exercises: 2,
        topics: 0,
        kept: 2,
    };
    assert_eq!(view.untouched, gentle);
    assert_eq!(l.app.undo_mcp_batch(id, false).unwrap(), gentle);
    assert_eq!(l.app.storage().list_exercises(topic).unwrap().len(), 2);
    assert_eq!(
        l.app.mcp_batches().unwrap(),
        [],
        "the rest is the learner's"
    );

    let (mut l, id, topic) = build();
    let all = UndoReport {
        exercises: 4,
        topics: 1,
        kept: 0,
    };
    assert_eq!(l.app.undo_mcp_batch(id, true).unwrap(), all);
    assert_eq!(l.exercises(), 0);

    // Even then, what the learner put into the topic stays.
    let (mut l, id, _) = build();
    l.put(topic, 77);
    assert_eq!(l.app.undo_mcp_batch(id, true).unwrap().topics, 0);
    assert_eq!(l.app.storage().list_exercises(topic).unwrap().len(), 1);
}

#[test]
fn waiting_exercises_are_nowhere_until_let_in() {
    let mut l = library();
    l.allow(true, None);
    let before = l.app.today_summary(t0(), day_start()).unwrap();
    let r = l
        .add(to(l.bones, &["Череп"], vec![tf("1"), tf("2"), tf("3")]))
        .unwrap();
    assert_eq!(r.status, AddStatus::WaitingForApproval);
    assert_eq!((r.topic_id, r.exercises), (None, 3));

    let now = l.app.today_summary(t0(), day_start()).unwrap();
    assert_eq!((now.waiting.exercises, now.waiting.batches), (3, 1));
    assert_eq!(
        crate::TodaySummary {
            waiting: before.waiting,
            ..now
        },
        before,
        "queue, counts, topics and print are as before"
    );
    assert_eq!(l.app.stats(day_start()).unwrap().maturity.new, 0);
    assert_eq!(l.app.today_queue(t0(), day_start()).unwrap().len(), 0);
    assert_eq!(l.app.deck_queue(l.anatomy, t0()).unwrap().len(), 0);
    assert_eq!(
        l.app
            .assistant_search(&Search::default(), t0())
            .unwrap()
            .total,
        0
    );
    assert_eq!(l.app.mcp_batches().unwrap(), []);

    let waiting = l.app.mcp_waiting().unwrap();
    assert_eq!(waiting[0].place, ["Мед", "Анатомия", "Кости", "Череп"]);
    assert_eq!((waiting[0].new_topics, waiting[0].exercises.len()), (1, 3));

    let id = waiting[0].id;
    assert!(l.app.accept_mcp_batch(id, &[0, 1, 2]).is_err());
    assert_eq!(l.app.accept_mcp_batch(id, &[1]).unwrap(), 2);
    let all = l.app.assistant_search(&Search::default(), t0()).unwrap();
    assert_eq!(all.total, 2);
    assert!(!serde_json::to_string(&all).unwrap().contains("\"2\""));
    assert_eq!(l.app.mcp_waiting().unwrap(), []);
    assert_eq!(l.only_batch(), id, "still one batch to take back");
    assert_eq!(l.app.undo_mcp_batch(id, false).unwrap().topics, 1);
}

#[test]
fn a_waiting_batch_can_be_thrown_away_with_its_pictures() {
    let mut l = library();
    l.allow(true, None);
    let mut a = to(l.bones, &["Череп"], vec![tf("![](media:a.png)")]);
    a.pictures.push(NewPicture {
        name: "a.png".into(),
        bytes: png(4),
    });
    l.add(a).unwrap();
    let w = l.app.mcp_waiting().unwrap().remove(0);
    let picture = w.exercises[0].media_refs()[0].to_owned();
    assert!(
        l.app.storage().get_media(&picture).is_ok(),
        "the learner sees it before deciding"
    );
    l.app.discard_mcp_batch(w.id).unwrap();
    assert!(l.app.storage().get_media(&picture).is_err());
    assert_eq!(l.app.mcp_waiting().unwrap(), []);
    assert_eq!(l.app.storage().list_decks(l.med).unwrap().len(), 3);
    assert!(l.app.discard_mcp_batch(w.id).is_err());
    assert!(l.app.accept_mcp_batch(w.id, &[]).is_err());
}

#[test]
fn a_topic_can_wait_too() {
    let mut l = library();
    l.allow(true, None);
    let a = Addition {
        target: AddTarget::Space(l.med),
        ..to(l.bones, &["Гистология"], vec![])
    };
    l.add(a).unwrap();
    let summary = l.app.today_summary(t0(), day_start()).unwrap();
    assert_eq!((summary.waiting.exercises, summary.waiting.batches), (0, 1));
    let id = l.app.mcp_waiting().unwrap()[0].id;
    assert_eq!(l.app.accept_mcp_batch(id, &[]).unwrap(), 0);
    assert_eq!(l.app.storage().list_decks(l.med).unwrap().len(), 4);
    assert_eq!(
        l.app.mcp_batches().unwrap()[0].places,
        [["Мед", "Гистология"]]
    );
}

#[test]
fn settings_round_trip_and_a_backup_cannot_open_access() {
    let mut l = library();
    let on = McpAccess {
        enabled: true,
        review_first: true,
        topics: Some(vec![l.bones]),
    };
    l.app.set_mcp_access(&on).unwrap();
    assert_eq!(l.app.mcp_access().unwrap(), on);
    let whole = McpAccess {
        topics: None,
        ..on.clone()
    };

    // Ids in the copy may mean other topics.
    l.app.recheck_mcp_access(&on).unwrap();
    assert!(!l.app.mcp_access().unwrap().enabled);
    // The copy is open, the library was not.
    l.app.set_mcp_access(&whole).unwrap();
    l.app.recheck_mcp_access(&McpAccess::default()).unwrap();
    assert!(!l.app.mcp_access().unwrap().enabled);
    // The same as now: stays on.
    l.app.set_mcp_access(&whole).unwrap();
    l.app.recheck_mcp_access(&whole).unwrap();
    assert!(l.app.mcp_access().unwrap().enabled);
}

#[test]
fn failures_do_not_show_their_details() {
    let e: AssistantError = StorageError::Duplicate("Дневник".into()).into();
    assert!(!e.to_string().contains("Дневник"));
    let e: AssistantError = StorageError::SchemaTooNew {
        found: 9,
        supported: 6,
    }
    .into();
    assert!(e.to_string().contains("restart"));
}
