//! Import and export of packs: `.json` text, `.engram` zips, CSV tables.

use crate::{Engram, Result, ServiceError};
use engram_core::media::MAX_MEDIA_BYTES;
use engram_core::pack::{
    self, Checked, CheckedDeck, Pack, PackDeck, PackError, PackExercise, PackIssue,
};
use engram_core::{Content, DeckId, Exercise, ExerciseId, MediaType, SpaceId};
use engram_scheduler::Scheduler;
use engram_storage::{Storage, StorageError};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read, Write};

/// Most files a `.engram` zip may hold, and their total unpacked size.
const MAX_ENTRIES: usize = 5_000;
const MAX_UNPACKED: u64 = 512 * 1024 * 1024;

/// A pack read from a file, with its pictures by file name.
#[derive(Debug, Clone, PartialEq)]
pub struct PackFile {
    pub checked: Checked,
    pub media: HashMap<String, Vec<u8>>,
}

/// One topic of the preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PreviewDeck {
    pub name: String,
    pub exercises: u32,
    pub rejected: u32,
    pub decks: Vec<PreviewDeck>,
}

/// What the learner sees before importing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ImportPreview {
    pub title: String,
    pub description: Option<String>,
    pub decks: Vec<PreviewDeck>,
    /// Exercises that will be imported.
    pub exercises: u32,
    /// Exercises left out for problems.
    pub rejected: u32,
    pub pictures: u32,
    pub issues: Vec<PackIssue>,
}

/// Where imported topics go.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ImportTarget {
    Space { id: SpaceId },
    NewSpace { name: String },
}

/// What an import did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub space_id: SpaceId,
    pub decks_created: u32,
    pub exercises_added: u32,
    /// Already in the library, so not added again.
    pub duplicates: u32,
    pub rejected: u32,
    pub pictures: u32,
}

/// What to export.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ExportTarget {
    Deck { id: DeckId },
    Space { id: SpaceId },
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn bad(message: impl Into<String>) -> PackError {
    PackError::Shape(message.into())
}

/// Picture file names: `media/heart.png` and `heart.png` are the same file.
fn media_key(name: &str) -> &str {
    name.trim()
        .trim_start_matches("./")
        .trim_start_matches("media/")
}

fn unzip(bytes: &[u8]) -> std::result::Result<(String, HashMap<String, Vec<u8>>), PackError> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| bad("файл повреждён: это не zip-архив пакета engram"))?;
    if zip.len() > MAX_ENTRIES {
        return Err(bad("в архиве слишком много файлов"));
    }
    let mut json = None;
    let mut media = HashMap::new();
    let mut total = 0u64;
    for i in 0..zip.len() {
        let mut file = zip
            .by_index(i)
            .map_err(|_| bad("файл повреждён: не читается архив"))?;
        if file.is_dir() {
            continue;
        }
        let name = file
            .name()
            .map_err(|_| bad("в архиве файл с нечитаемым именем"))?
            .into_owned();
        let is_pack = name == "pack.json";
        let limit = if is_pack {
            64 * 1024 * 1024
        } else {
            MAX_MEDIA_BYTES as u64
        };
        total += file.size();
        if file.size() > limit || total > MAX_UNPACKED {
            return Err(bad(format!("файл «{name}» в архиве слишком большой")));
        }
        let mut data = Vec::new();
        file.by_ref()
            .take(limit + 1)
            .read_to_end(&mut data)
            .map_err(|_| bad(format!("не читается «{name}»")))?;
        if is_pack {
            json =
                Some(String::from_utf8(data).map_err(|_| bad("pack.json не в кодировке UTF-8"))?);
        } else if let Some(rest) = name.strip_prefix("media/") {
            media.insert(rest.to_owned(), data);
        }
    }
    Ok((json.ok_or_else(|| bad("в архиве нет pack.json"))?, media))
}

/// Read a `.engram` zip or `.json` text, and check its pictures.
pub fn read_pack(bytes: &[u8]) -> std::result::Result<PackFile, PackError> {
    let (text, media) = if bytes.starts_with(b"PK\x03\x04") {
        unzip(bytes)?
    } else {
        let text = std::str::from_utf8(bytes).map_err(|_| bad("файл не в кодировке UTF-8"))?;
        (text.to_owned(), HashMap::new())
    };
    Ok(with_pictures(pack::read(&text)?, media))
}

/// A checked pack with its pictures, checked too.
pub(crate) fn with_pictures(mut checked: Checked, media: HashMap<String, Vec<u8>>) -> PackFile {
    check_pictures(&mut checked, &media);
    PackFile { checked, media }
}

fn drop_missing_pictures(
    deck: &mut CheckedDeck,
    path: &mut Vec<String>,
    has: &dyn Fn(&str) -> bool,
    issues: &mut Vec<PackIssue>,
) {
    path.push(deck.name.clone());
    let at = path.join(" › ");
    let before = deck.exercises.len();
    deck.exercises.retain(|px| {
        let preview = px.exercise.content.preview_text();
        for name in px.exercise.media_refs() {
            if has(name) {
                continue;
            }
            let occlusion = matches!(&px.exercise.content, Content::ImageOcclusion { image, .. } if image == name);
            issues.push(PackIssue {
                at: format!("{at}: «{preview}»"),
                path: if occlusion { "image".to_owned() } else { String::new() },
                message: if occlusion {
                    format!("нет картинки «{name}» в пакете — упражнение пропущено")
                } else {
                    format!("нет картинки «{name}» в пакете — вместо неё будет подпись")
                },
            });
            if occlusion {
                return false;
            }
        }
        true
    });
    deck.rejected += before - deck.exercises.len();
    for c in &mut deck.decks {
        drop_missing_pictures(c, path, has, issues);
    }
    path.pop();
}

/// Leave out picture exercises whose picture is missing; note missing pictures in text.
fn check_pictures(checked: &mut Checked, media: &HashMap<String, Vec<u8>>) {
    let has = |name: &str| {
        media
            .get(media_key(name))
            .is_some_and(|b| MediaType::sniff(b).is_some())
    };
    let mut path = Vec::new();
    for d in &mut checked.decks {
        drop_missing_pictures(d, &mut path, &has, &mut checked.issues);
    }
}

/// The delimiter that gives most of the first rows a question and an answer.
/// A comma comes last: it is also punctuation, so it may split every row of
/// a table that is really divided by something else.
fn delimiter_of(text: &str) -> u8 {
    let rows = |delimiter: u8| {
        csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .has_headers(false)
            .flexible(true)
            .from_reader(text.as_bytes())
            .records()
            .take(100)
            .flatten()
            .filter(|r| r.iter().take(2).filter(|c| !c.trim().is_empty()).count() == 2)
            .count()
    };
    let mut best = (b'\t', rows(b'\t'));
    for d in *b";," {
        let n = rows(d);
        if n > best.1 {
            best = (d, n);
        }
    }
    best.0
}

/// Read a table of flashcards: question, answer and, optionally, tags.
/// The delimiter (tab, `;` or `,`) is found by [`delimiter_of`]; a first row
/// of column names is skipped.
pub fn read_csv(text: &str, title: &str) -> std::result::Result<PackFile, PackError> {
    let text = text.trim_start_matches('\u{feff}');
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter_of(text))
        .has_headers(false)
        .flexible(true)
        .from_reader(text.as_bytes());
    let mut exercises = Vec::new();
    let mut issues = Vec::new();
    let mut rejected = 0;
    for (i, row) in reader.records().enumerate() {
        let line = match &row {
            Ok(r) => r.position(),
            Err(e) => e.position(),
        }
        .and_then(|p| {
            // A record's position is where reading began, before any blank lines.
            let start = usize::try_from(p.byte()).ok()?;
            let rest = text.get(start..)?;
            text.get(..start + rest.len() - rest.trim_start_matches(['\r', '\n']).len())
        })
        .map_or(i + 1, |before| before.matches('\n').count() + 1);
        let at = format!("{title}, строка {line}");
        let row = match row {
            Ok(r) => r,
            Err(e) => {
                issues.push(PackIssue {
                    at,
                    path: String::new(),
                    message: format!("не читается: {e}"),
                });
                rejected += 1;
                continue;
            }
        };
        let cell = |n: usize| row.get(n).map(str::trim).unwrap_or_default();
        if i == 0 && HEADERS.contains(&cell(0).to_lowercase().as_str()) {
            continue;
        }
        if row.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let exercise = Exercise {
            content: Content::Flashcard {
                front: cell(0).to_owned(),
                back: cell(1).to_owned(),
                reversible: false,
            },
            explanation: None,
            hint: None,
        };
        if let Err(found) = exercise.validate() {
            rejected += 1;
            issues.extend(found.into_iter().map(|is| PackIssue {
                at: at.clone(),
                path: if is.path == "front" {
                    "1 столбец".to_owned()
                } else {
                    "2 столбец".to_owned()
                },
                message: is.message,
            }));
            continue;
        }
        let tags = cell(2)
            .split(|c: char| c == ',' || c.is_whitespace())
            .map(|t| t.trim_start_matches('#'))
            .filter(|t| !t.is_empty())
            .map(str::to_owned)
            .collect();
        exercises.push(PackExercise { exercise, tags });
    }
    if exercises.is_empty() && issues.is_empty() {
        return Err(bad("в таблице нет строк: нужны столбцы «вопрос» и «ответ»"));
    }
    Ok(PackFile {
        checked: Checked {
            title: title.to_owned(),
            description: None,
            decks: vec![CheckedDeck {
                name: title.to_owned(),
                exercises,
                rejected,
                decks: Vec::new(),
            }],
            issues,
        },
        media: HashMap::new(),
    })
}

const HEADERS: [&str; 6] = [
    "front",
    "question",
    "вопрос",
    "термин",
    "term",
    "лицевая сторона",
];

/// What the learner sees before importing.
pub fn preview(file: &PackFile) -> ImportPreview {
    fn deck(d: &CheckedDeck) -> PreviewDeck {
        PreviewDeck {
            name: d.name.clone(),
            exercises: count(d.exercises.len()),
            rejected: count(d.rejected),
            decks: d.decks.iter().map(deck).collect(),
        }
    }
    fn rejected(d: &CheckedDeck) -> usize {
        d.rejected + d.decks.iter().map(rejected).sum::<usize>()
    }
    let refs: HashSet<&str> = file
        .checked
        .exercises()
        .iter()
        .flat_map(|px| px.exercise.media_refs())
        .map(media_key)
        .filter(|n| file.media.contains_key(*n))
        .collect();
    ImportPreview {
        title: file.checked.title.clone(),
        description: file.checked.description.clone(),
        decks: file.checked.decks.iter().map(deck).collect(),
        exercises: count(file.checked.exercise_count()),
        rejected: count(file.checked.decks.iter().map(rejected).sum()),
        pictures: count(refs.len()),
        issues: file.checked.issues.clone(),
    }
}

fn exercise_key(ex: &Exercise) -> String {
    serde_json::to_string(ex).expect("an exercise serializes")
}

/// Puts checked topics into the library, noting what is new there.
pub(crate) struct Importer<'a> {
    storage: &'a mut Storage,
    media: &'a HashMap<String, Vec<u8>>,
    stored: HashMap<String, String>,
    pub report: ImportReport,
    pub exercises: Vec<ExerciseId>,
    pub decks: Vec<DeckId>,
    /// Stored names of pictures the library did not have.
    pub pictures: Vec<String>,
}

impl<'a> Importer<'a> {
    pub fn new(
        storage: &'a mut Storage,
        media: &'a HashMap<String, Vec<u8>>,
        space: SpaceId,
    ) -> Self {
        Self {
            storage,
            media,
            stored: HashMap::new(),
            report: ImportReport {
                space_id: space,
                decks_created: 0,
                exercises_added: 0,
                duplicates: 0,
                rejected: 0,
                pictures: 0,
            },
            exercises: Vec::new(),
            decks: Vec::new(),
            pictures: Vec::new(),
        }
    }

    fn picture(&mut self, name: &str) -> engram_storage::Result<Option<String>> {
        let key = media_key(name);
        if let Some(stored) = self.stored.get(key) {
            return Ok(Some(stored.clone()));
        }
        let Some(bytes) = self.media.get(key) else {
            return Ok(None);
        };
        let (info, new) = self.storage.add_media_once(bytes)?;
        self.report.pictures += 1;
        if new {
            self.pictures.push(info.name.clone());
        }
        self.stored.insert(key.to_owned(), info.name.clone());
        Ok(Some(info.name))
    }

    /// Store the pictures of an exercise and name them as stored.
    pub fn with_stored_pictures(&mut self, ex: &Exercise) -> engram_storage::Result<Exercise> {
        let mut names = HashMap::new();
        for name in ex.media_refs() {
            if let Some(stored) = self.picture(name)? {
                names.insert(name.to_owned(), stored);
            }
        }
        Ok(ex.with_media_renamed(|n| names.get(n).cloned()))
    }

    /// Add a topic under `parent`, or into the one of that name there.
    pub fn deck(
        &mut self,
        parent: Option<DeckId>,
        deck: &CheckedDeck,
    ) -> engram_storage::Result<DeckId> {
        let space = self.report.space_id;
        let id = if let Some(d) = child_named(self.storage, space, parent, &deck.name)? {
            d
        } else {
            self.report.decks_created += 1;
            let id = self.storage.create_deck(space, parent, &deck.name)?.id;
            self.decks.push(id);
            id
        };
        self.fill(id, deck)?;
        Ok(id)
    }

    /// Add the exercises and subtopics of `deck` into the topic `id`.
    pub fn fill(&mut self, id: DeckId, deck: &CheckedDeck) -> engram_storage::Result<()> {
        let mut have: HashSet<String> = self
            .storage
            .list_exercises(id)?
            .iter()
            .map(|e| exercise_key(&e.exercise))
            .collect();
        for px in &deck.exercises {
            let exercise = self.with_stored_pictures(&px.exercise)?;
            if !have.insert(exercise_key(&exercise)) {
                self.report.duplicates += 1;
                continue;
            }
            let tags: Vec<&str> = px.tags.iter().map(String::as_str).collect();
            let added = self.storage.add_exercise(id, &exercise, &tags)?;
            self.exercises.push(added);
            self.report.exercises_added += 1;
        }
        self.report.rejected += count(deck.rejected);
        for child in &deck.decks {
            self.deck(Some(id), child)?;
        }
        Ok(())
    }
}

/// The topic called `name` right under `parent`, ignoring case.
pub(crate) fn child_named(
    storage: &Storage,
    space: SpaceId,
    parent: Option<DeckId>,
    name: &str,
) -> engram_storage::Result<Option<DeckId>> {
    let key = name.trim().to_lowercase();
    Ok(storage
        .list_decks(space)?
        .into_iter()
        .find(|d| d.parent_id == parent && d.name.trim().to_lowercase() == key)
        .map(|d| d.id))
}

/// A deck of the library as a pack topic, collecting the pictures it shows.
fn export_deck(
    s: &Storage,
    decks: &[engram_storage::Deck],
    id: DeckId,
    pictures: &mut Vec<String>,
) -> engram_storage::Result<PackDeck> {
    let name = decks
        .iter()
        .find(|d| d.id == id)
        .map(|d| d.name.clone())
        .unwrap_or_default();
    let exercises = s
        .list_exercises(id)?
        .into_iter()
        .map(|e| {
            for name in e.exercise.media_refs() {
                if !pictures.iter().any(|p| p == name) {
                    pictures.push(name.to_owned());
                }
            }
            PackExercise {
                exercise: e.exercise,
                tags: e.tags,
            }
        })
        .collect();
    let mut children: Vec<&engram_storage::Deck> =
        decks.iter().filter(|d| d.parent_id == Some(id)).collect();
    children.sort_by_key(|d| d.position);
    let decks = children
        .into_iter()
        .map(|c| export_deck(s, decks, c.id, pictures))
        .collect::<engram_storage::Result<_>>()?;
    Ok(PackDeck {
        name,
        exercises,
        decks,
    })
}

impl<S: Scheduler> Engram<S> {
    /// Add a checked pack to the library, all or nothing. Topics with the
    /// same name in the same place are merged; exercises already there are
    /// not added twice.
    pub fn import(&mut self, file: &PackFile, target: &ImportTarget) -> Result<ImportReport> {
        let storage = self.storage_mut();
        storage
            .atomically(|storage| {
                let space = match target {
                    ImportTarget::Space { id } => {
                        if !storage.list_spaces()?.iter().any(|s| s.id == *id) {
                            return Err(StorageError::NotFound("space"));
                        }
                        *id
                    }
                    ImportTarget::NewSpace { name } => storage.create_space(name)?.id,
                };
                let mut importer = Importer::new(storage, &file.media, space);
                for deck in &file.checked.decks {
                    importer.deck(None, deck)?;
                }
                Ok(importer.report)
            })
            .map_err(ServiceError::from)
    }

    /// A topic with its subtopics, or a whole space, as a `.engram` zip.
    pub fn export(&self, target: ExportTarget) -> Result<(String, Vec<u8>)> {
        let s = self.storage();
        let (space, roots, title) = match target {
            ExportTarget::Deck { id } => {
                let space = s
                    .list_spaces()?
                    .into_iter()
                    .find(|sp| {
                        s.list_decks(sp.id)
                            .is_ok_and(|ds| ds.iter().any(|d| d.id == id))
                    })
                    .ok_or(StorageError::NotFound("deck"))?;
                let decks = s.list_decks(space.id)?;
                let name = decks
                    .iter()
                    .find(|d| d.id == id)
                    .map(|d| d.name.clone())
                    .unwrap_or_default();
                (space.id, vec![id], name)
            }
            ExportTarget::Space { id } => {
                let space = s
                    .list_spaces()?
                    .into_iter()
                    .find(|sp| sp.id == id)
                    .ok_or(StorageError::NotFound("space"))?;
                let roots = s
                    .list_decks(id)?
                    .iter()
                    .filter(|d| d.parent_id.is_none())
                    .map(|d| d.id)
                    .collect();
                (id, roots, space.name)
            }
        };
        let decks = s.list_decks(space)?;
        let mut pictures: Vec<String> = Vec::new();
        let mut roots_sorted: Vec<&engram_storage::Deck> =
            decks.iter().filter(|d| roots.contains(&d.id)).collect();
        roots_sorted.sort_by_key(|d| d.position);
        let tree = roots_sorted
            .into_iter()
            .map(|d| export_deck(s, &decks, d.id, &mut pictures))
            .collect::<engram_storage::Result<Vec<_>>>()?;
        let pack = Pack::new(title.clone(), tree);

        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let io = |e: &dyn std::fmt::Display| StorageError::Corrupt(format!("zip: {e}"));
        zip.start_file("pack.json", options).map_err(|e| io(&e))?;
        zip.write_all(pack.to_json().as_bytes())
            .map_err(|e| io(&e))?;
        for name in pictures {
            let Ok(m) = s.get_media(&name) else { continue };
            // Pictures are compressed already.
            let stored = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file(format!("media/{name}"), stored)
                .map_err(|e| io(&e))?;
            zip.write_all(&m.bytes).map_err(|e| io(&e))?;
        }
        let bytes = zip.finish().map_err(|e| io(&e))?.into_inner();
        Ok((title, bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::*;
    use engram_core::content::Region;
    use serde_json::json;

    /// Smallest valid PNG: the signature and an IHDR chunk header.
    const PNG: &[u8] =
        b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";

    fn space_of(app: &Engram) -> SpaceId {
        app.storage().list_spaces().unwrap()[0].id
    }

    fn zipped(json: &str, media: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let o = zip::write::SimpleFileOptions::default();
        zip.start_file("pack.json", o).unwrap();
        zip.write_all(json.as_bytes()).unwrap();
        for (name, bytes) in media {
            zip.start_file(format!("media/{name}"), o).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    fn pack_json() -> String {
        json!({
            "title": "Клетка",
            "decks": [{
                "name": "Анатомия",
                "exercises": [
                    { "kind": "true_false", "statement": "утверждение 1", "answer": true },
                    { "kind": "flashcard", "front": "Митохондрия", "back": "Энергия ![](media:m.png)", "tags": ["клетка"] },
                    { "kind": "image_occlusion", "image": "s.png", "regions": [{ "x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2, "label": "ядро" }] },
                    { "kind": "image_occlusion", "image": "missing.png", "regions": [{ "x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2, "label": "x" }] }
                ],
                "decks": [{ "name": "Органеллы", "exercises": [{ "kind": "true_false", "statement": "ядро есть", "answer": true }] }]
            }]
        })
        .to_string()
    }

    #[test]
    fn previews_a_zip_and_its_pictures() {
        let file = read_pack(&zipped(
            &pack_json(),
            &[("m.png", PNG), ("s.png", PNG), ("junk.png", b"nope")],
        ))
        .unwrap();
        let p = preview(&file);
        assert_eq!((p.exercises, p.rejected, p.pictures), (4, 1, 2));
        assert_eq!(p.decks[0].decks[0].name, "Органеллы");
        assert_eq!(p.issues.len(), 1);
        assert_eq!(
            p.issues[0].message,
            "нет картинки «missing.png» в пакете — упражнение пропущено"
        );
        assert!(
            p.issues[0].at.starts_with("Анатомия: «"),
            "{}",
            p.issues[0].at
        );
    }

    #[test]
    fn imports_all_or_nothing_merging_topics_and_skipping_duplicates() {
        let (mut app, a, _) = app();
        app.storage_mut()
            .add_exercise(a, &tf(1, true), &[])
            .unwrap();
        let space = space_of(&app);
        let file = read_pack(&zipped(&pack_json(), &[("m.png", PNG), ("s.png", PNG)])).unwrap();
        let r = app
            .import(&file, &ImportTarget::Space { id: space })
            .unwrap();
        assert_eq!(
            (
                r.decks_created,
                r.exercises_added,
                r.duplicates,
                r.rejected,
                r.pictures
            ),
            (1, 3, 1, 1, 2)
        );
        let ex = app.storage().list_exercises(a).unwrap();
        assert_eq!(ex.len(), 3);
        let stored = ex[1].exercise.media_refs()[0].to_owned();
        assert!(
            stored.len() > 64
                && std::path::Path::new(&stored)
                    .extension()
                    .is_some_and(|e| e == "png"),
            "{stored}"
        );
        assert_eq!(ex[1].tags, ["клетка"]);
        assert!(
            matches!(&ex[2].exercise.content, Content::ImageOcclusion { image, .. } if *image == stored)
        );

        let again = app
            .import(&file, &ImportTarget::Space { id: space })
            .unwrap();
        assert_eq!(
            (again.decks_created, again.exercises_added, again.duplicates),
            (0, 0, 4)
        );

        let fresh = app
            .import(
                &file,
                &ImportTarget::NewSpace {
                    name: "Биология".into(),
                },
            )
            .unwrap();
        assert_ne!(fresh.space_id, space);
        assert_eq!(fresh.exercises_added, 4);

        // A name clash rolls back everything, the new space included.
        let before = app.storage().list_spaces().unwrap().len();
        let err = app.import(
            &file,
            &ImportTarget::NewSpace {
                name: "Биология".into(),
            },
        );
        assert!(err.is_err());
        assert_eq!(app.storage().list_spaces().unwrap().len(), before);
        assert!(app
            .import(&file, &ImportTarget::Space { id: SpaceId(99) })
            .is_err());
    }

    #[test]
    fn exports_what_imports_back() {
        let (mut app, a, _) = app();
        let s = app.storage_mut();
        let space = space_of_storage(s);
        let child = s.create_deck(space, Some(a), "Кости").unwrap().id;
        let pic = s.add_media(PNG).unwrap().name;
        let occlusion = Exercise {
            content: Content::ImageOcclusion {
                image: pic.clone(),
                regions: vec![Region {
                    x: 0.1,
                    y: 0.1,
                    width: 0.2,
                    height: 0.2,
                    label: "череп".into(),
                }],
            },
            explanation: None,
            hint: None,
        };
        s.add_exercise(a, &card(1), &["анатомия"]).unwrap();
        s.add_exercise(child, &occlusion, &[]).unwrap();

        let (title, bytes) = app.export(ExportTarget::Deck { id: a }).unwrap();
        assert_eq!(title, "Анатомия");
        let file = read_pack(&bytes).unwrap();
        assert_eq!(file.checked.issues, vec![]);
        assert_eq!(file.media.keys().collect::<Vec<_>>(), [&pic]);
        let r = app
            .import(
                &file,
                &ImportTarget::NewSpace {
                    name: "Копия".into(),
                },
            )
            .unwrap();
        assert_eq!((r.decks_created, r.exercises_added, r.pictures), (2, 2, 1));

        let (title, bytes) = app.export(ExportTarget::Space { id: space }).unwrap();
        assert_eq!(title, "Мед");
        let names: Vec<String> = read_pack(&bytes)
            .unwrap()
            .checked
            .decks
            .into_iter()
            .map(|d| d.name)
            .collect();
        assert_eq!(names, ["Анатомия", "Биохимия"]);
        assert!(app.export(ExportTarget::Deck { id: DeckId(99) }).is_err());
        assert!(app.export(ExportTarget::Space { id: SpaceId(99) }).is_err());
    }

    fn space_of_storage(s: &Storage) -> SpaceId {
        s.list_spaces().unwrap()[0].id
    }

    #[test]
    fn refuses_broken_archives() {
        let msg = |b: &[u8]| read_pack(b).unwrap_err().to_string();
        assert_eq!(
            msg(b"PK\x03\x04garbage"),
            "файл повреждён: это не zip-архив пакета engram"
        );
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("other.json", zip::write::SimpleFileOptions::default())
            .unwrap();
        assert_eq!(
            msg(&zip.finish().unwrap().into_inner()),
            "в архиве нет pack.json"
        );
        assert_eq!(msg(&[0xff, 0xfe, 0x00]), "файл не в кодировке UTF-8");
    }

    #[test]
    fn reads_tables_of_flashcards() {
        let f = read_csv("\u{feff}Вопрос;Ответ;Теги\nNa;натрий;#химия, металлы\n\n;пусто\nK;\"калий; щелочной\"\n", "Элементы").unwrap();
        let d = &f.checked.decks[0];
        assert_eq!(d.name, "Элементы");
        assert_eq!(d.exercises.len(), 2);
        assert_eq!(d.exercises[0].tags, ["химия", "металлы"]);
        assert!(
            matches!(&d.exercises[1].exercise.content, Content::Flashcard { back, .. } if back == "калий; щелочной")
        );
        assert_eq!(d.rejected, 1);
        assert_eq!(f.checked.issues[0].at, "Элементы, строка 4");
        assert_eq!(f.checked.issues[0].path, "1 столбец");

        let tabs = read_csv("a\tb\nc\td", "T").unwrap();
        assert_eq!(tabs.checked.exercise_count(), 2);
        let commas = read_csv("a,b", "T").unwrap();
        assert_eq!(commas.checked.exercise_count(), 1);
        assert!(read_csv("", "T").is_err());
        assert!(read_csv("question,answer\n", "T").is_err());
    }

    #[test]
    fn the_delimiter_is_the_one_that_makes_columns() {
        let cards = |text: &str| -> Vec<(String, String)> {
            read_csv(text, "T").unwrap().checked.decks[0]
                .exercises
                .iter()
                .map(|px| match &px.exercise.content {
                    Content::Flashcard { front, back, .. } => (front.clone(), back.clone()),
                    c => panic!("{c:?}"),
                })
                .collect()
        };
        let pair = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        assert_eq!(
            cards("Кто открыл, когда;Колумб\nСтолица;Париж"),
            [
                pair("Кто открыл, когда", "Колумб"),
                pair("Столица", "Париж")
            ]
        );
        assert_eq!(cards("Кто, где;Колумб"), [pair("Кто, где", "Колумб")]);
        assert_eq!(cards("\n\nСтолица;Париж"), [pair("Столица", "Париж")]);
        assert_eq!(
            cards("\"a; b; c\",d\ne,f"),
            [pair("a; b; c", "d"), pair("e", "f")]
        );
        assert_eq!(
            cards("два; три; четыре,числа\nПариж,город\nСена,река"),
            [
                pair("два; три; четыре", "числа"),
                pair("Париж", "город"),
                pair("Сена", "река")
            ]
        );
    }
}
