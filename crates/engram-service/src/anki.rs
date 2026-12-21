//! Reading Anki decks (`.apkg`, `.colpkg`).
//!
//! An Anki export is a zip with an SQLite collection and numbered picture
//! files. Older exports keep the collection plain (`collection.anki2` or
//! `collection.anki21`) with a JSON list of pictures; newer ones compress
//! both with zstd (`collection.anki21b`) and list pictures in protobuf.
//!
//! Each note becomes one exercise: notes with `{{c1::…}}` gaps a cloze
//! (Anki uses the same gap syntax), the rest a flashcard of the first two
//! fields. Deck paths `Биология::Клетка` become nested topics. Formatting
//! is reduced to plain text with line breaks; pictures are kept.

use crate::packs::PackFile;
use engram_core::media::MAX_MEDIA_BYTES;
use engram_core::pack::{Checked, CheckedDeck, PackError, PackExercise, PackIssue};
use engram_core::{Content, Exercise, MediaType};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use std::collections::HashMap;
use std::fmt::Write as _;
use std::io::{Cursor, Read};

fn bad(message: impl Into<String>) -> PackError {
    PackError::Shape(message.into())
}

fn unzstd(bytes: &[u8], limit: u64) -> Result<Vec<u8>, PackError> {
    let mut source = bytes;
    let decoder = ruzstd::decoding::StreamingDecoder::new(&mut source)
        .map_err(|_| bad("колода Anki повреждена: не распаковывается"))?;
    let mut out = Vec::new();
    decoder
        .take(limit + 1)
        .read_to_end(&mut out)
        .map_err(|_| bad("колода Anki повреждена: не распаковывается"))?;
    if out.len() as u64 > limit {
        return Err(bad("колода Anki слишком большая"));
    }
    Ok(out)
}

/// Read a protobuf varint at `at`, moving past it.
fn varint(buf: &[u8], at: &mut usize) -> Option<u64> {
    let mut value = 0u64;
    for shift in (0..64).step_by(7) {
        let b = *buf.get(*at)?;
        *at += 1;
        value |= u64::from(b & 0x7f) << shift;
        if b & 0x80 == 0 {
            return Some(value);
        }
    }
    None
}

/// Length-delimited fields numbered `field` of a protobuf message.
fn fields(buf: &[u8], field: u64) -> Vec<&[u8]> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < buf.len() {
        let Some(key) = varint(buf, &mut at) else {
            break;
        };
        match key & 7 {
            0 => {
                if varint(buf, &mut at).is_none() {
                    break;
                }
            }
            1 => at += 8,
            5 => at += 4,
            2 => {
                let Some(len) = varint(buf, &mut at).and_then(|l| usize::try_from(l).ok()) else {
                    break;
                };
                let Some(body) = buf.get(at..at.saturating_add(len)) else {
                    break;
                };
                if key >> 3 == field {
                    out.push(body);
                }
                at += len;
            }
            _ => break,
        }
    }
    out
}

/// Zip entry numbers by picture name: JSON `{"0": "a.png"}` in old
/// exports, protobuf `MediaEntries { repeated MediaEntry { string name = 1 } }` in new.
fn media_names(raw: &[u8], compressed: bool) -> Result<HashMap<String, usize>, PackError> {
    if compressed {
        let buf = unzstd(raw, 64 * 1024 * 1024)?;
        return Ok(fields(&buf, 1)
            .into_iter()
            .map(|entry| {
                fields(entry, 1)
                    .first()
                    .map(|n| String::from_utf8_lossy(n).into_owned())
                    .unwrap_or_default()
            })
            .enumerate()
            .map(|(i, name)| (name, i))
            .collect());
    }
    let map: HashMap<String, String> = serde_json::from_slice(raw).unwrap_or_default();
    Ok(map
        .into_iter()
        .filter_map(|(number, name)| Some((name, number.parse().ok()?)))
        .collect())
}

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        // Bytes, not `&str`: the twelfth byte may be the middle of a letter.
        let Some(end) = rest.bytes().take(12).position(|b| b == b';') else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let entity = &rest[1..end];
        let ch = match entity {
            "nbsp" => Some(' '),
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => entity
                .strip_prefix("#x")
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| entity.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        };
        if let Some(c) = ch {
            out.push(c);
            rest = &rest[end + 1..];
        } else {
            out.push('&');
            rest = &rest[1..];
        }
    }
    out.push_str(rest);
    out
}

/// Anki field HTML as plain text; `<img src>` becomes a picture reference
/// through `picture`, which returns the name to use or `None` if missing.
fn plain(html: &str, picture: &mut dyn FnMut(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = html;
    while let Some(at) = rest.find('<') {
        out.push_str(&rest[..at]);
        let Some(end) = rest[at..].find('>') else {
            out.push_str(&rest[at..]);
            rest = "";
            break;
        };
        let tag = &rest[at + 1..at + end];
        let name = tag
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        match name.as_str() {
            "br" | "div" | "p" | "li" | "tr" if !out.is_empty() && !out.ends_with('\n') => {
                out.push('\n');
            }
            "img" => {
                let src = tag
                    .split("src=")
                    .nth(1)
                    .and_then(|v| {
                        let q = v.chars().next()?;
                        if q == '"' || q == '\'' {
                            v[1..].split(q).next()
                        } else {
                            v.split_whitespace().next()
                        }
                    })
                    .map(decode_entities);
                if let Some(name) = src.as_deref().and_then(&mut *picture) {
                    let _ = write!(out, "![](media:{name})");
                }
            }
            _ => {}
        }
        rest = &rest[at + end + 1..];
    }
    out.push_str(rest);
    let text = decode_entities(&out);
    // Sounds have no place in the app yet.
    let mut text = text;
    while let Some(a) = text.find("[sound:") {
        let b = text[a..].find(']').map_or(text.len(), |b| a + b + 1);
        text.replace_range(a..b, "");
    }
    text.lines()
        .map(str::trim_end)
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_owned()
}

fn is_cloze(text: &str) -> bool {
    let mut rest = text;
    while let Some(at) = rest.find("{{c") {
        rest = &rest[at + 3..];
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        if digits > 0 && rest[digits..].starts_with("::") {
            return true;
        }
    }
    false
}

struct Tree {
    root: Vec<CheckedDeck>,
}

impl Tree {
    fn deck(&mut self, path: &[String]) -> &mut CheckedDeck {
        let mut level = &mut self.root;
        let mut index = Vec::new();
        for name in path {
            let i = level
                .iter()
                .position(|d| &d.name == name)
                .unwrap_or_else(|| {
                    level.push(CheckedDeck {
                        name: name.clone(),
                        exercises: Vec::new(),
                        rejected: 0,
                        decks: Vec::new(),
                    });
                    level.len() - 1
                });
            index.push(i);
            level = &mut level[i].decks;
        }
        let (first, more) = index.split_first().expect("a deck path is never empty");
        let mut deck = &mut self.root[*first];
        for i in more {
            deck = &mut deck.decks[*i];
        }
        deck
    }
}

/// Largest unpacked collection accepted.
const DB_LIMIT: u64 = 1024 * 1024 * 1024;

/// An opened Anki export: the zip, whether its files are zstd-compressed,
/// and picture entry numbers by picture name.
struct Archive<'a> {
    zip: zip::ZipArchive<Cursor<&'a [u8]>>,
    compressed: bool,
    files: HashMap<String, usize>,
}

impl<'a> Archive<'a> {
    fn entry(&mut self, name: &str, limit: u64) -> Result<Option<Vec<u8>>, PackError> {
        let Ok(file) = self.zip.by_name(name) else {
            return Ok(None);
        };
        if file.size() > limit {
            return Err(bad(format!("файл «{name}» в колоде слишком большой")));
        }
        let mut data = Vec::new();
        file.take(limit + 1)
            .read_to_end(&mut data)
            .map_err(|_| bad("колода Anki повреждена"))?;
        Ok(Some(data))
    }

    /// Open the zip; return it with the collection database.
    fn open(bytes: &'a [u8]) -> Result<(Self, Vec<u8>), PackError> {
        let zip = zip::ZipArchive::new(Cursor::new(bytes))
            .map_err(|_| bad("это не колода Anki: файл не zip-архив"))?;
        let mut archive = Self {
            zip,
            compressed: false,
            files: HashMap::new(),
        };
        let db = if let Some(raw) = archive.entry("collection.anki21b", DB_LIMIT)? {
            archive.compressed = true;
            unzstd(&raw, DB_LIMIT)?
        } else if let Some(raw) = archive.entry("collection.anki21", DB_LIMIT)? {
            raw
        } else if let Some(raw) = archive.entry("collection.anki2", DB_LIMIT)? {
            raw
        } else {
            return Err(bad("это не колода Anki: в архиве нет коллекции"));
        };
        if let Some(raw) = archive.entry("media", 64 * 1024 * 1024)? {
            archive.files = media_names(&raw, archive.compressed)?;
        }
        Ok((archive, db))
    }

    /// Bytes of the picture Anki calls `src`, if it is in the export and is a picture we show.
    fn picture(&mut self, src: &str) -> Option<(MediaType, Vec<u8>)> {
        let index = *self.files.get(src)?;
        let raw = self
            .entry(&index.to_string(), MAX_MEDIA_BYTES as u64 * 4)
            .ok()
            .flatten()?;
        let data = if self.compressed {
            unzstd(&raw, MAX_MEDIA_BYTES as u64).ok()?
        } else {
            raw
        };
        let kind = MediaType::sniff(&data)?;
        (data.len() <= MAX_MEDIA_BYTES).then_some((kind, data))
    }
}

/// The collection's notes, read from a temporary copy of its database.
fn notes_of(db: &[u8]) -> Result<Vec<Note>, PackError> {
    let path = std::env::temp_dir().join(format!(
        "engram-anki-{}-{}.db",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos())
    ));
    std::fs::write(&path, db).map_err(|e| bad(format!("не удалось прочитать колоду: {e}")))?;
    let notes = read_notes(&path);
    let _ = std::fs::remove_file(&path);
    notes.map_err(|e| bad(format!("колода Anki не читается: {e}")))
}

/// A note as an exercise: a cloze when its first field has gaps, a flashcard otherwise.
fn exercise_of(fields: &str, picture: &mut dyn FnMut(&str) -> Option<String>) -> Exercise {
    let fields: Vec<&str> = fields.split('\u{1f}').collect();
    let first = plain(fields.first().copied().unwrap_or_default(), picture);
    let second = plain(fields.get(1).copied().unwrap_or_default(), picture);
    if is_cloze(&first) {
        Exercise {
            content: Content::Cloze { text: first },
            explanation: Some(second).filter(|s| !s.is_empty()),
            hint: None,
        }
    } else {
        Exercise {
            content: Content::Flashcard {
                front: first,
                back: second,
                reversible: false,
            },
            explanation: None,
            hint: None,
        }
    }
}

/// Deepest nesting of topics read; what lies deeper goes into the last one.
const MAX_DEPTH: usize = 50;

/// Topic path of an Anki deck name: `A::B`, or `A\x1fB` in new collections.
fn deck_path(deck: &str, fallback: &str) -> Vec<String> {
    let path: Vec<String> = deck
        .split('\u{1f}')
        .flat_map(|p| p.split("::"))
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .take(MAX_DEPTH)
        .map(str::to_owned)
        .collect();
    if path.is_empty() {
        vec![fallback.to_owned()]
    } else {
        path
    }
}

/// Read an Anki `.apkg` or `.colpkg` export.
pub fn read_anki(bytes: &[u8], title: &str) -> Result<PackFile, PackError> {
    let (mut archive, db) = Archive::open(bytes)?;
    let notes = notes_of(&db)?;

    let mut tree = Tree { root: Vec::new() };
    let mut issues = Vec::new();
    let mut media = HashMap::new();
    let mut stored: HashMap<String, Option<String>> = HashMap::new();
    let mut counters: HashMap<Vec<String>, usize> = HashMap::new();
    for note in notes {
        let path = deck_path(&note.deck, title);
        let n = counters.entry(path.clone()).or_default();
        *n += 1;
        let at = format!("{}, заметка {n}", path.join(" › "));
        let mut picture = |src: &str| -> Option<String> {
            if let Some(known) = stored.get(src) {
                return known.clone();
            }
            let name = archive.picture(src).map(|(kind, data)| {
                let key = format!("anki{}.{}", media.len() + 1, kind.extension());
                media.insert(key.clone(), data);
                key
            });
            stored.insert(src.to_owned(), name.clone());
            name
        };
        let exercise = exercise_of(&note.fields, &mut picture);
        let deck = tree.deck(&path);
        match exercise.validate() {
            Ok(()) => deck.exercises.push(PackExercise {
                exercise,
                tags: note
                    .tags
                    .split_whitespace()
                    .map(|t| t.replace("::", "/"))
                    .collect(),
            }),
            Err(found) => {
                deck.rejected += 1;
                issues.extend(found.into_iter().map(|is| PackIssue {
                    at: at.clone(),
                    path: is.path,
                    message: is.message,
                }));
            }
        }
    }
    if tree.root.is_empty() {
        return Err(bad("в колоде Anki нет заметок"));
    }
    Ok(PackFile {
        checked: Checked {
            title: title.to_owned(),
            description: None,
            decks: tree.root,
            issues,
        },
        media,
    })
}

struct Note {
    fields: String,
    tags: String,
    deck: String,
}

fn read_notes(path: &std::path::Path) -> rusqlite::Result<Vec<Note>> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let has_decks_table: bool = db
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'decks'",
            [],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    let decks: HashMap<i64, String> = if has_decks_table {
        let mut q = db.prepare("SELECT id, name FROM decks")?;
        let rows = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    } else {
        let json: String = db.query_row("SELECT decks FROM col", [], |r| r.get(0))?;
        let v: serde_json::Value = serde_json::from_str(&json).unwrap_or_default();
        v.as_object()
            .into_iter()
            .flatten()
            .filter_map(|(id, d)| Some((id.parse().ok()?, d.get("name")?.as_str()?.to_owned())))
            .collect()
    };
    let mut q = db.prepare(
        "SELECT n.flds, n.tags, (SELECT did FROM cards c WHERE c.nid = n.id ORDER BY c.ord LIMIT 1)
         FROM notes n ORDER BY n.id",
    )?;
    let rows = q.query_map([], |r| {
        let did: Option<i64> = r.get(2)?;
        Ok(Note {
            fields: r.get(0)?,
            tags: r.get(1)?,
            deck: did.and_then(|d| decks.get(&d).cloned()).unwrap_or_default(),
        })
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const PNG: &[u8] =
        b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";

    /// A legacy collection: decks as JSON in `col`.
    fn legacy_db(notes: &[(&str, &str, i64)]) -> Vec<u8> {
        let path = std::env::temp_dir().join(format!(
            "engram-anki-test-{}-{}.db",
            std::process::id(),
            notes.len()
        ));
        let _ = std::fs::remove_file(&path);
        {
            let db = Connection::open(&path).unwrap();
            db.execute_batch(
                "CREATE TABLE col (decks TEXT);
                 CREATE TABLE notes (id INTEGER PRIMARY KEY, flds TEXT, tags TEXT);
                 CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER);",
            )
            .unwrap();
            db.execute(
                "INSERT INTO col VALUES (?1)",
                [r#"{"1": {"name": "Default"}, "2": {"name": "Биология::Клетка"}}"#],
            )
            .unwrap();
            for (i, (flds, tags, did)) in (0i64..).zip(notes) {
                db.execute(
                    "INSERT INTO notes VALUES (?1, ?2, ?3)",
                    rusqlite::params![i, flds, tags],
                )
                .unwrap();
                db.execute(
                    "INSERT INTO cards VALUES (?1, ?1, ?2, 0)",
                    rusqlite::params![i, did],
                )
                .unwrap();
            }
        }
        let bytes = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        bytes
    }

    fn apkg(db_name: &str, db: &[u8], media: &[u8], files: &[&[u8]]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let o = zip::write::SimpleFileOptions::default();
        zip.start_file(db_name, o).unwrap();
        zip.write_all(db).unwrap();
        zip.start_file("media", o).unwrap();
        zip.write_all(media).unwrap();
        for (i, f) in files.iter().enumerate() {
            zip.start_file(i.to_string(), o).unwrap();
            zip.write_all(f).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn reads_an_old_style_deck() {
        let db = legacy_db(&[
            (
                "Митохондрия<br>органелла\u{1f}Даёт &amp; хранит энергию <img src=\"cell 1.png\">",
                "клетка био::цито",
                2,
            ),
            ("Ядро {{c1::хранит ДНК}}\u{1f}<b>Важно</b>", "", 2),
            ("[sound:a.mp3]\u{1f}пусто", "", 1),
            ("Вопрос&nbsp;<i>x</i>\u{1f}<div>a</div><div>b</div>", "", 1),
        ]);
        let file = read_anki(
            &apkg("collection.anki2", &db, br#"{"0": "cell 1.png"}"#, &[PNG]),
            "Колода",
        )
        .unwrap();
        let c = &file.checked;
        assert_eq!(
            c.decks.iter().map(|d| d.name.as_str()).collect::<Vec<_>>(),
            ["Биология", "Default"]
        );
        let cell = &c.decks[0].decks[0];
        assert_eq!(cell.name, "Клетка");
        assert_eq!(
            cell.exercises[0].exercise.content,
            Content::Flashcard {
                front: "Митохондрия\nорганелла".into(),
                back: "Даёт & хранит энергию ![](media:anki1.png)".into(),
                reversible: false
            }
        );
        assert_eq!(cell.exercises[0].tags, ["клетка", "био/цито"]);
        assert_eq!(
            cell.exercises[1].exercise.content,
            Content::Cloze {
                text: "Ядро {{c1::хранит ДНК}}".into()
            }
        );
        assert_eq!(
            cell.exercises[1].exercise.explanation.as_deref(),
            Some("Важно")
        );
        assert_eq!(file.media["anki1.png"], PNG);
        let default = &c.decks[1];
        assert_eq!(default.rejected, 1);
        assert_eq!(c.issues[0].at, "Default, заметка 1");
        assert_eq!(
            default.exercises[0].exercise.content,
            Content::Flashcard {
                front: "Вопрос x".into(),
                back: "a\nb".into(),
                reversible: false
            }
        );
    }

    #[test]
    fn reads_a_new_style_deck() {
        // Same collection, zstd-compressed, with pictures listed in protobuf.
        let db = legacy_db(&[("Клетка\u{1f}<img src='c.png'>", "", 2)]);
        let mut entry = vec![0x0a, 5];
        entry.extend_from_slice(b"c.png");
        let mut list = vec![0x0a, u8::try_from(entry.len()).unwrap()];
        list.extend(entry);
        let z = |b: &[u8]| {
            ruzstd::encoding::compress_to_vec(b, ruzstd::encoding::CompressionLevel::Fastest)
        };
        let file = read_anki(
            &apkg("collection.anki21b", &z(&db), &z(&list), &[&z(PNG)]),
            "К",
        )
        .unwrap();
        let ex = &file.checked.decks[0].decks[0].exercises[0].exercise;
        assert_eq!(ex.media_refs(), ["anki1.png"]);
    }

    #[test]
    fn refuses_what_is_not_an_anki_deck() {
        let msg = |b: &[u8]| read_anki(b, "x").unwrap_err().to_string();
        assert_eq!(msg(b"nope"), "это не колода Anki: файл не zip-архив");
        assert_eq!(
            msg(&apkg("other", b"", b"{}", &[])),
            "это не колода Anki: в архиве нет коллекции"
        );
        assert!(msg(&apkg("collection.anki2", b"not sqlite", b"{}", &[]))
            .starts_with("колода Anki не читается"));
        assert_eq!(
            msg(&apkg("collection.anki2", &legacy_db(&[]), b"{}", &[])),
            "в колоде Anki нет заметок"
        );
    }

    #[test]
    fn plain_text_keeps_what_matters() {
        let mut none = |_: &str| None;
        assert_eq!(
            plain("a&lt;b&#62;c&#x41;&bogus; &", &mut none),
            "a<b>cA&bogus; &"
        );
        assert_eq!(plain("x <img src=y.png> <span", &mut none), "x  <span");
        assert!(!is_cloze("{{c::x}} {{cat}}"));
        assert!(is_cloze("a {{c12::b}}"));
    }

    #[test]
    fn a_bare_ampersand_before_any_letters_is_kept() {
        let mut none = |_: &str| None;
        for pad in 0..4 {
            let text = format!("&{}Рок-н-ролл и блюз", "x".repeat(pad));
            assert_eq!(plain(&text, &mut none), text);
        }
        assert_eq!(plain("AT&😀😀😀😀", &mut none), "AT&😀😀😀😀");
    }

    #[test]
    fn a_topic_path_of_any_length_is_read() {
        let deck = vec!["тема"; 60_000].join("::");
        let path = std::env::temp_dir().join(format!("engram-anki-deep-{}.db", std::process::id()));
        std::fs::write(
            &path,
            legacy_db(&[
                ("a\u{1f}b", "", 1),
                ("c\u{1f}d", "", 1),
                ("e\u{1f}f", "", 1),
            ]),
        )
        .unwrap();
        Connection::open(&path)
            .unwrap()
            .execute(
                "UPDATE col SET decks = replace(decks, 'Default', ?1)",
                [&deck],
            )
            .unwrap();
        let db = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        let f = read_anki(&apkg("collection.anki2", &db, b"{}", &[]), "Колода").unwrap();
        assert_eq!(crate::preview(&f).exercises, 3);
    }

    #[test]
    fn pictures_are_found_by_their_number_even_with_gaps() {
        let names = media_names(br#"{"7": "a.png", "2": "b.png"}"#, false).unwrap();
        assert_eq!((names["a.png"], names["b.png"]), (7, 2));
    }
}
