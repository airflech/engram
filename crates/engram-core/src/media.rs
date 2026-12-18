//! Pictures in study material.
//!
//! A picture is stored once, under a name made of the SHA-256 of its bytes
//! and an extension that matches its real format: `<64 hex>.png`. Material
//! refers to it as `![подпись](media:<name>)`, and an image occlusion
//! exercise names it in `image`. The format is read from the bytes, never
//! from a file name, so a renamed file cannot pass for a picture.

use crate::{Content, Exercise};
use serde::{Deserialize, Serialize};

/// Largest picture accepted, in bytes.
pub const MAX_MEDIA_BYTES: usize = 10 * 1024 * 1024;

/// Prefix of a picture reference inside Markdown.
pub const SCHEME: &str = "media:";

/// Picture formats the app shows. SVG is left out: it is a document that
/// can carry scripts and links, not just pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum MediaType {
    Png,
    Jpeg,
    Webp,
    Gif,
}

impl MediaType {
    pub const ALL: [Self; 4] = [Self::Png, Self::Jpeg, Self::Webp, Self::Gif];

    /// Recognise a format by its signature bytes.
    pub fn sniff(bytes: &[u8]) -> Option<Self> {
        match bytes {
            [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some(Self::Png),
            [0xFF, 0xD8, 0xFF, ..] => Some(Self::Jpeg),
            [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some(Self::Webp),
            [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some(Self::Gif),
            _ => None,
        }
    }

    pub const fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Webp => "webp",
            Self::Gif => "gif",
        }
    }

    pub const fn mime(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
            Self::Gif => "image/gif",
        }
    }

    /// Format named by a stored picture's name, if the name is well formed.
    pub fn of_name(name: &str) -> Option<Self> {
        let (hash, ext) = name.split_once('.')?;
        let well_formed = hash.len() == 64
            && hash
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if !well_formed {
            return None;
        }
        Self::ALL.into_iter().find(|t| t.extension() == ext)
    }
}

/// A stored picture as the UI sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct MediaInfo {
    /// Name to refer to it by: `<sha256>.<ext>`.
    pub name: String,
    #[serde(rename = "type")]
    pub media_type: MediaType,
    pub size: u32,
}

/// Names referred to as `(media:<name>)` in a piece of Markdown, in order.
pub fn refs_in_text(text: &str) -> Vec<&str> {
    let needle = "](media:";
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(needle) {
        rest = &rest[at + needle.len()..];
        let end = rest
            .find(|c: char| c == ')' || c.is_whitespace())
            .unwrap_or(rest.len());
        if end > 0 {
            out.push(&rest[..end]);
        }
        rest = &rest[end..];
    }
    out
}

impl Exercise {
    /// The same exercise with each picture name replaced by `rename(name)`;
    /// names it returns `None` for stay as they are.
    #[must_use]
    pub fn with_media_renamed(&self, rename: impl Fn(&str) -> Option<String>) -> Self {
        fn walk(v: &mut serde_json::Value, rename: &dyn Fn(&str) -> Option<String>) {
            match v {
                serde_json::Value::String(text) => {
                    for old in refs_in_text(&text.clone()) {
                        if let Some(new) = rename(old) {
                            for end in [")", " "] {
                                *text = text.replace(
                                    &format!("](media:{old}{end}"),
                                    &format!("](media:{new}{end}"),
                                );
                            }
                        }
                    }
                }
                serde_json::Value::Array(items) => items.iter_mut().for_each(|x| walk(x, rename)),
                serde_json::Value::Object(map) => map.values_mut().for_each(|x| walk(x, rename)),
                _ => {}
            }
        }
        let mut out = self.clone();
        if let Content::ImageOcclusion { image, .. } = &mut out.content {
            if let Some(new) = rename(image) {
                *image = new;
            }
        }
        let mut value = serde_json::to_value(&out).expect("an exercise serializes");
        walk(&mut value, &rename);
        serde_json::from_value(value).expect("renaming keeps the shape")
    }

    /// Every picture this exercise shows, without repeats.
    pub fn media_refs(&self) -> Vec<&str> {
        let mut texts: Vec<&str> = self
            .hint
            .iter()
            .chain(&self.explanation)
            .map(String::as_str)
            .collect();
        let mut out = Vec::new();
        match &self.content {
            Content::Flashcard { front, back, .. } => texts.extend([front.as_str(), back]),
            Content::Cloze { text } => texts.push(text),
            Content::MultipleChoice { prompt, options } => {
                texts.push(prompt);
                texts.extend(options.iter().map(|o| o.text.as_str()));
            }
            Content::TrueFalse { statement, .. } => texts.push(statement),
            Content::Ordering { prompt, items } => {
                texts.push(prompt);
                texts.extend(items.iter().map(String::as_str));
            }
            Content::Matching { prompt, pairs } => {
                texts.push(prompt);
                texts.extend(pairs.iter().flat_map(|p| [p.left.as_str(), &p.right]));
            }
            Content::TypeIn { prompt, .. } | Content::Categorize { prompt, .. } => {
                texts.push(prompt);
            }
            Content::ImageOcclusion { image, .. } => out.push(image.as_str()),
            Content::FreeRecall { prompt, reference } => texts.extend([prompt.as_str(), reference]),
        }
        out.extend(texts.into_iter().flat_map(refs_in_text));
        let mut seen = std::collections::HashSet::new();
        out.retain(|n| !n.is_empty() && seen.insert(*n));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HASH: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn formats_are_read_from_the_bytes() {
        assert_eq!(
            MediaType::sniff(b"\x89PNG\r\n\x1a\n...."),
            Some(MediaType::Png)
        );
        assert_eq!(
            MediaType::sniff(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(MediaType::Jpeg)
        );
        assert_eq!(
            MediaType::sniff(b"RIFF\0\0\0\0WEBPVP8 "),
            Some(MediaType::Webp)
        );
        assert_eq!(MediaType::sniff(b"GIF89a"), Some(MediaType::Gif));
        assert_eq!(MediaType::sniff(b"GIF87a"), Some(MediaType::Gif));
        assert_eq!(MediaType::sniff(b"<svg xmlns="), None);
        assert_eq!(MediaType::sniff(b"RIFF\0\0\0\0WAVE"), None);
        assert_eq!(MediaType::sniff(b""), None);
    }

    #[test]
    fn every_type_has_an_extension_and_mime() {
        for t in MediaType::ALL {
            assert_eq!(
                MediaType::of_name(&format!("{HASH}.{}", t.extension())),
                Some(t)
            );
            assert!(t.mime().starts_with("image/"));
        }
    }

    #[test]
    fn only_hash_names_are_media_names() {
        assert_eq!(MediaType::of_name(&format!("{HASH}.svg")), None);
        assert_eq!(
            MediaType::of_name(&format!("{}.png", HASH.to_uppercase())),
            None
        );
        assert_eq!(MediaType::of_name("../etc/passwd.png"), None);
        assert_eq!(MediaType::of_name("heart.png"), None);
        assert_eq!(MediaType::of_name(HASH), None);
    }

    #[test]
    fn finds_references_in_markdown() {
        let text = "Сердце: ![разрез](media:a.png) и ![](media:b.jpg \"t\"), ссылка (media:c.png), ![x](media:)";
        assert_eq!(refs_in_text(text), ["a.png", "b.jpg"]);
        assert_eq!(refs_in_text("без картинок"), Vec::<&str>::new());
    }

    #[test]
    fn renames_pictures_everywhere() {
        let ex = Exercise {
            content: Content::ImageOcclusion {
                image: "s.png".into(),
                regions: vec![],
            },
            explanation: Some("![a](media:s.png) и ![b](media:k.png \"t\") и (media:s.png)".into()),
            hint: None,
        };
        let renamed = ex.with_media_renamed(|n| (n != "k.png").then(|| format!("H{n}")));
        assert_eq!(renamed.media_refs(), ["Hs.png", "k.png"]);
        assert_eq!(
            renamed.explanation.as_deref(),
            Some("![a](media:Hs.png) и ![b](media:k.png \"t\") и (media:s.png)")
        );
    }

    #[test]
    fn collects_an_exercises_pictures_once() {
        let ex = Exercise {
            content: Content::ImageOcclusion {
                image: "s.png".into(),
                regions: vec![],
            },
            explanation: Some("![](media:s.png) ![](media:e.png)".into()),
            hint: Some("![](media:h.png)".into()),
        };
        assert_eq!(ex.media_refs(), ["s.png", "h.png", "e.png"]);

        let card = Exercise {
            content: Content::Flashcard {
                front: "![](media:f.png)".into(),
                back: "нет".into(),
                reversible: false,
            },
            explanation: None,
            hint: None,
        };
        assert_eq!(card.media_refs(), ["f.png"]);
    }
}
