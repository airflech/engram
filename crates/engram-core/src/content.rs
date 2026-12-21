//! Content of each exercise kind, and its validation.
//!
//! The same types are stored in the database (as JSON) and read from import
//! packs, so validation messages are written for people: an AI-generated
//! pack with a mistake must say exactly what to fix.

use crate::cloze;
use crate::ExerciseKind;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fmt;

/// An exercise as written by a person or an AI.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Exercise {
    #[serde(flatten)]
    pub content: Content,
    /// Shown after answering: why the answer is what it is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub explanation: Option<String>,
    /// Offered before answering, on request.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Content {
    Flashcard {
        front: String,
        back: String,
        /// Also ask back → front.
        #[serde(default)]
        reversible: bool,
    },
    Cloze {
        text: String,
    },
    MultipleChoice {
        prompt: String,
        options: Vec<ChoiceOption>,
    },
    TrueFalse {
        statement: String,
        answer: bool,
    },
    TypeIn {
        prompt: String,
        /// Every accepted answer; the first is shown as the reference.
        answers: Vec<String>,
    },
    Ordering {
        prompt: String,
        /// Items in the correct order.
        items: Vec<String>,
    },
    Matching {
        prompt: String,
        pairs: Vec<Pair>,
    },
    Categorize {
        prompt: String,
        categories: Vec<Category>,
    },
    ImageOcclusion {
        /// Media file name inside the pack or the media store.
        image: String,
        regions: Vec<Region>,
    },
    FreeRecall {
        prompt: String,
        /// Model answer to compare with.
        reference: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct ChoiceOption {
    pub text: String,
    #[serde(default)]
    pub correct: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Pair {
    pub left: String,
    pub right: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Category {
    pub name: String,
    pub items: Vec<String>,
}

/// Area of an image to hide, in fractions of its width and height.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Region {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub label: String,
}

impl Content {
    /// One line that names the exercise in lists, before it is answered.
    /// Never reveals the answer.
    pub fn preview_text(&self) -> String {
        match self {
            Self::Flashcard { front, .. } => front.clone(),
            Self::Cloze { text } => cloze::parse(text).map_or_else(
                |_| text.clone(),
                |segments| {
                    segments
                        .iter()
                        .map(|s| match s {
                            cloze::Segment::Text { text } => text.as_str(),
                            cloze::Segment::Gap { .. } => "___",
                        })
                        .collect()
                },
            ),
            Self::TrueFalse { statement, .. } => statement.clone(),
            Self::MultipleChoice { prompt, .. }
            | Self::TypeIn { prompt, .. }
            | Self::Ordering { prompt, .. }
            | Self::Matching { prompt, .. }
            | Self::Categorize { prompt, .. }
            | Self::FreeRecall { prompt, .. } => prompt.clone(),
            Self::ImageOcclusion { .. } => "Подписи на изображении".to_owned(),
        }
    }

    pub const fn kind(&self) -> ExerciseKind {
        match self {
            Self::Flashcard { .. } => ExerciseKind::Flashcard,
            Self::Cloze { .. } => ExerciseKind::Cloze,
            Self::MultipleChoice { .. } => ExerciseKind::MultipleChoice,
            Self::TrueFalse { .. } => ExerciseKind::TrueFalse,
            Self::TypeIn { .. } => ExerciseKind::TypeIn,
            Self::Ordering { .. } => ExerciseKind::Ordering,
            Self::Matching { .. } => ExerciseKind::Matching,
            Self::Categorize { .. } => ExerciseKind::Categorize,
            Self::ImageOcclusion { .. } => ExerciseKind::ImageOcclusion,
            Self::FreeRecall { .. } => ExerciseKind::FreeRecall,
        }
    }
}

/// One problem found in an exercise.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Issue {
    /// Where, e.g. `options[2].text`.
    pub path: String,
    /// What is wrong, in Russian, for the person fixing it.
    pub message: String,
}

impl fmt::Display for Issue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.path, self.message)
    }
}

#[derive(Default)]
struct Issues(Vec<Issue>);

impl Issues {
    fn push(&mut self, path: impl Into<String>, message: impl Into<String>) {
        self.0.push(Issue {
            path: path.into(),
            message: message.into(),
        });
    }

    fn text(&mut self, path: &str, value: &str) {
        if value.trim().is_empty() {
            self.push(path, "не должно быть пустым");
        }
    }

    fn at_least<T>(&mut self, path: &str, items: &[T], min: usize, what: &str) {
        if items.len() < min {
            self.push(
                path,
                format!("нужно хотя бы {min} {what}, сейчас {}", items.len()),
            );
        }
    }

    fn unique<'a>(&mut self, path: &str, values: impl IntoIterator<Item = &'a str>) {
        let mut seen = HashSet::new();
        for (i, v) in values.into_iter().enumerate() {
            // By eye: `x > 5` and `x < 5` differ, though a typed answer may drop signs.
            let shown = v
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase();
            if !seen.insert(shown) {
                self.push(format!("{path}[{i}]"), format!("повторяется «{v}»"));
            }
        }
    }
}

impl Exercise {
    /// Check the exercise can be shown and graded. Returns every problem
    /// at once, so a whole pack can be fixed in one pass.
    pub fn validate(&self) -> Result<(), Vec<Issue>> {
        let mut is = Issues::default();
        validate_content(&self.content, &mut is);
        if let Some(e) = &self.explanation {
            is.text("explanation", e);
        }
        if let Some(h) = &self.hint {
            is.text("hint", h);
        }
        if is.0.is_empty() {
            Ok(())
        } else {
            Err(is.0)
        }
    }
}

#[allow(clippy::too_many_lines)] // one arm per kind reads better than ten functions
fn validate_content(c: &Content, is: &mut Issues) {
    match c {
        Content::Flashcard { front, back, .. } => {
            is.text("front", front);
            is.text("back", back);
        }
        Content::Cloze { text } => {
            if let Err(e) = cloze::parse(text) {
                is.push("text", e.to_string());
            }
        }
        Content::MultipleChoice { prompt, options } => {
            is.text("prompt", prompt);
            is.at_least("options", options, 2, "варианта");
            for (i, o) in options.iter().enumerate() {
                is.text(&format!("options[{i}].text"), &o.text);
            }
            is.unique("options", options.iter().map(|o| o.text.as_str()));
            if !options.is_empty() && !options.iter().any(|o| o.correct) {
                is.push(
                    "options",
                    "отметьте хотя бы один верный вариант (correct: true)",
                );
            }
            if options.len() >= 2 && options.iter().all(|o| o.correct) {
                is.push(
                    "options",
                    "все варианты верные: добавьте неверные, иначе выбирать не из чего",
                );
            }
        }
        Content::TrueFalse { statement, .. } => is.text("statement", statement),
        Content::TypeIn { prompt, answers } => {
            is.text("prompt", prompt);
            is.at_least("answers", answers, 1, "ответ");
            for (i, a) in answers.iter().enumerate() {
                is.text(&format!("answers[{i}]"), a);
            }
        }
        Content::Ordering { prompt, items } => {
            is.text("prompt", prompt);
            is.at_least("items", items, 2, "элемента");
            for (i, x) in items.iter().enumerate() {
                is.text(&format!("items[{i}]"), x);
            }
            is.unique("items", items.iter().map(String::as_str));
        }
        Content::Matching { prompt, pairs } => {
            is.text("prompt", prompt);
            is.at_least("pairs", pairs, 2, "пары");
            for (i, p) in pairs.iter().enumerate() {
                is.text(&format!("pairs[{i}].left"), &p.left);
                is.text(&format!("pairs[{i}].right"), &p.right);
            }
            is.unique("pairs.left", pairs.iter().map(|p| p.left.as_str()));
            is.unique("pairs.right", pairs.iter().map(|p| p.right.as_str()));
        }
        Content::Categorize { prompt, categories } => {
            is.text("prompt", prompt);
            is.at_least("categories", categories, 2, "категории");
            for (i, cat) in categories.iter().enumerate() {
                is.text(&format!("categories[{i}].name"), &cat.name);
                is.at_least(&format!("categories[{i}].items"), &cat.items, 1, "элемент");
                for (j, x) in cat.items.iter().enumerate() {
                    is.text(&format!("categories[{i}].items[{j}]"), x);
                }
            }
            is.unique("categories", categories.iter().map(|c| c.name.as_str()));
            is.unique(
                "categories.items",
                categories
                    .iter()
                    .flat_map(|c| c.items.iter().map(String::as_str)),
            );
        }
        Content::ImageOcclusion { image, regions } => {
            is.text("image", image);
            is.at_least("regions", regions, 1, "область");
            for (i, r) in regions.iter().enumerate() {
                is.text(&format!("regions[{i}].label"), &r.label);
                let inside = |v: f64| (0.0..=1.0).contains(&v);
                if !(inside(r.x)
                    && inside(r.y)
                    && r.width > 0.0
                    && r.height > 0.0
                    && inside(r.x + r.width)
                    && inside(r.y + r.height))
                {
                    is.push(format!("regions[{i}]"), "область должна лежать внутри картинки: x, y, width, height — доли от 0 до 1");
                }
            }
        }
        Content::FreeRecall { prompt, reference } => {
            is.text("prompt", prompt);
            is.text("reference", reference);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ex(v: serde_json::Value) -> Exercise {
        serde_json::from_value(v).unwrap()
    }

    fn issues(v: serde_json::Value) -> Vec<String> {
        ex(v)
            .validate()
            .err()
            .unwrap_or_default()
            .iter()
            .map(ToString::to_string)
            .collect()
    }

    #[test]
    fn json_shape_is_flat_with_kind_tag() {
        let e = ex(
            json!({ "kind": "type_in", "prompt": "Столица Франции?", "answers": ["Париж"], "explanation": "Так." }),
        );
        assert_eq!(e.content.kind(), ExerciseKind::TypeIn);
        assert_eq!(e.explanation.as_deref(), Some("Так."));
        let back = serde_json::to_value(&e).unwrap();
        assert_eq!(
            back,
            json!({ "kind": "type_in", "prompt": "Столица Франции?", "answers": ["Париж"], "explanation": "Так." })
        );
    }

    #[test]
    fn kind_ids_match_exercise_kind() {
        let samples = [
            json!({"kind":"flashcard","front":"a","back":"b"}),
            json!({"kind":"cloze","text":"{{a}}"}),
            json!({"kind":"multiple_choice","prompt":"p","options":[{"text":"a","correct":true},{"text":"b"}]}),
            json!({"kind":"true_false","statement":"s","answer":true}),
            json!({"kind":"type_in","prompt":"p","answers":["a"]}),
            json!({"kind":"ordering","prompt":"p","items":["a","b"]}),
            json!({"kind":"matching","prompt":"p","pairs":[{"left":"a","right":"1"},{"left":"b","right":"2"}]}),
            json!({"kind":"categorize","prompt":"p","categories":[{"name":"A","items":["x"]},{"name":"B","items":["y"]}]}),
            json!({"kind":"image_occlusion","image":"a.png","regions":[{"x":0.1,"y":0.1,"width":0.2,"height":0.2,"label":"L"}]}),
            json!({"kind":"free_recall","prompt":"p","reference":"r"}),
        ];
        for s in samples {
            let id = s["kind"].as_str().unwrap().to_owned();
            let e = ex(s);
            assert_eq!(e.content.kind().id(), id);
            assert_eq!(e.validate(), Ok(()), "{id} sample must be valid");
        }
    }

    #[test]
    fn preview_text_never_reveals_cloze_answers() {
        let c = ex(json!({"kind":"cloze","text":"{{c1::Париж}} — столица {{Франции}}"})).content;
        assert_eq!(c.preview_text(), "___ — столица ___");
        let broken = ex(json!({"kind":"cloze","text":"нет"})).content;
        assert_eq!(broken.preview_text(), "нет");
        let io = ex(json!({"kind":"image_occlusion","image":"a.png","regions":[]})).content;
        assert_eq!(io.preview_text(), "Подписи на изображении");
        let fc = ex(json!({"kind":"flashcard","front":"Q","back":"A"})).content;
        assert_eq!(fc.preview_text(), "Q");
        let tf = ex(json!({"kind":"true_false","statement":"S","answer":true})).content;
        assert_eq!(tf.preview_text(), "S");
        let ti = ex(json!({"kind":"type_in","prompt":"P","answers":["a"]})).content;
        assert_eq!(ti.preview_text(), "P");
    }

    #[test]
    fn unknown_kind_fails_to_parse() {
        assert!(serde_json::from_value::<Exercise>(json!({"kind":"essay","prompt":"p"})).is_err());
    }

    #[test]
    fn empty_texts_are_reported_with_paths() {
        assert_eq!(
            issues(json!({"kind":"flashcard","front":" ","back":""})),
            [
                "front: не должно быть пустым",
                "back: не должно быть пустым"
            ]
        );
        assert_eq!(
            issues(
                json!({"kind":"true_false","statement":"s","answer":false,"explanation":"","hint":" "})
            ),
            [
                "explanation: не должно быть пустым",
                "hint: не должно быть пустым"
            ]
        );
    }

    #[test]
    fn multiple_choice_needs_a_real_choice() {
        assert_eq!(
            issues(json!({"kind":"multiple_choice","prompt":"p","options":[{"text":"a"}]})),
            [
                "options: нужно хотя бы 2 варианта, сейчас 1",
                "options: отметьте хотя бы один верный вариант (correct: true)"
            ]
        );
        assert_eq!(
            issues(
                json!({"kind":"multiple_choice","prompt":"p","options":[{"text":"a","correct":true},{"text":"b","correct":true}]})
            ),
            ["options: все варианты верные: добавьте неверные, иначе выбирать не из чего"]
        );
        assert_eq!(
            issues(
                json!({"kind":"multiple_choice","prompt":"p","options":[{"text":"Да","correct":true},{"text":" да "}]})
            ),
            ["options[1]: повторяется « да »"]
        );
    }

    #[test]
    fn cloze_errors_come_from_the_parser() {
        assert_eq!(
            issues(json!({"kind":"cloze","text":"нет пропусков"})),
            ["text: в тексте нет ни одного пропуска вида {{c1::ответ}}"]
        );
    }

    #[test]
    fn type_in_needs_answers() {
        assert_eq!(
            issues(json!({"kind":"type_in","prompt":"p","answers":[]})),
            ["answers: нужно хотя бы 1 ответ, сейчас 0"]
        );
        assert_eq!(
            issues(json!({"kind":"type_in","prompt":"p","answers":["a",""]})),
            ["answers[1]: не должно быть пустым"]
        );
    }

    #[test]
    fn ordering_and_matching_reject_duplicates() {
        assert_eq!(
            issues(json!({"kind":"ordering","prompt":"p","items":["a","A"]})),
            ["items[1]: повторяется «A»"]
        );
        assert_eq!(
            issues(
                json!({"kind":"matching","prompt":"p","pairs":[{"left":"a","right":"1"},{"left":"a","right":""}]})
            ),
            [
                "pairs[1].right: не должно быть пустым",
                "pairs.left[1]: повторяется «a»"
            ]
        );
    }

    #[test]
    fn answers_that_differ_by_a_sign_are_not_repeats() {
        for items in [
            json!(["x > 5", "x < 5"]),
            json!(["5", "-5"]),
            json!(["C", "C++", "C#"]),
            json!(["+", "-"]),
            json!(["e", "é", "è"]),
            json!(["все", "всё"]),
        ] {
            assert_eq!(
                issues(json!({"kind":"ordering","prompt":"p","items":items})),
                [""; 0]
            );
        }
        assert_eq!(
            issues(json!({"kind":"ordering","prompt":"p","items":["a  b"," A b "]})),
            ["items[1]: повторяется « A b »"]
        );
    }

    #[test]
    fn categorize_checks_every_level() {
        assert_eq!(
            issues(
                json!({"kind":"categorize","prompt":"p","categories":[{"name":"A","items":["x"]},{"name":"A","items":[]}]})
            ),
            [
                "categories[1].items: нужно хотя бы 1 элемент, сейчас 0",
                "categories[1]: повторяется «A»"
            ]
        );
        assert_eq!(
            issues(
                json!({"kind":"categorize","prompt":"p","categories":[{"name":"A","items":["x"]},{"name":"B","items":["x"]}]})
            ),
            ["categories.items[1]: повторяется «x»"]
        );
    }

    #[test]
    fn occlusion_regions_must_lie_inside_the_image() {
        assert_eq!(
            issues(json!({"kind":"image_occlusion","image":"a.png","regions":[{"x":0.9,"y":0.1,"width":0.2,"height":0.2,"label":"L"},{"x":0.1,"y":0.1,"width":0.0,"height":0.2,"label":"M"}]})),
            [
                "regions[0]: область должна лежать внутри картинки: x, y, width, height — доли от 0 до 1",
                "regions[1]: область должна лежать внутри картинки: x, y, width, height — доли от 0 до 1"
            ]
        );
        assert_eq!(
            issues(json!({"kind":"image_occlusion","image":"","regions":[]})),
            [
                "image: не должно быть пустым",
                "regions: нужно хотя бы 1 область, сейчас 0"
            ]
        );
    }

    #[test]
    fn free_recall_needs_a_reference() {
        assert_eq!(
            issues(json!({"kind":"free_recall","prompt":"p","reference":""})),
            ["reference: не должно быть пустым"]
        );
    }
}
