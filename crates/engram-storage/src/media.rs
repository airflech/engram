//! Pictures, addressed by their content.

use crate::{Result, Storage, StorageError};
use engram_core::media::MAX_MEDIA_BYTES;
use engram_core::{MediaInfo, MediaType};
use rusqlite::{params, OptionalExtension};
use sha2::{Digest, Sha256};
use std::fmt::Write;

/// A stored picture with its bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Media {
    pub media_type: MediaType,
    pub bytes: Vec<u8>,
}

fn name_of(bytes: &[u8], media_type: MediaType) -> String {
    let mut name = String::with_capacity(69);
    for b in Sha256::digest(bytes) {
        let _ = write!(name, "{b:02x}");
    }
    name.push('.');
    name.push_str(media_type.extension());
    name
}

impl Storage {
    /// Store a picture and return its name. The same bytes always get the
    /// same name and are stored once.
    pub fn add_media(&self, bytes: &[u8]) -> Result<MediaInfo> {
        Ok(self.add_media_once(bytes)?.0)
    }

    /// [`Self::add_media`], also telling whether the picture is new here.
    pub fn add_media_once(&self, bytes: &[u8]) -> Result<(MediaInfo, bool)> {
        if bytes.len() > MAX_MEDIA_BYTES {
            return Err(StorageError::Invalid("picture is larger than 10 MB"));
        }
        let media_type = MediaType::sniff(bytes).ok_or(StorageError::Invalid(
            "not a PNG, JPEG, WebP or GIF picture",
        ))?;
        let name = name_of(bytes, media_type);
        let added = self.conn.execute(
            "INSERT OR IGNORE INTO media (name, mime, bytes) VALUES (?1, ?2, ?3)",
            params![name, media_type.mime(), bytes],
        )?;
        let info = MediaInfo {
            name,
            media_type,
            // At most 10 MB, checked above.
            size: u32::try_from(bytes.len()).unwrap_or(u32::MAX),
        };
        Ok((info, added > 0))
    }

    /// A stored picture by name.
    pub fn get_media(&self, name: &str) -> Result<Media> {
        let media_type = MediaType::of_name(name).ok_or(StorageError::NotFound("picture"))?;
        let bytes: Option<Vec<u8>> = self
            .conn
            .query_row("SELECT bytes FROM media WHERE name = ?1", [name], |r| {
                r.get(0)
            })
            .optional()?;
        bytes
            .map(|bytes| Media { media_type, bytes })
            .ok_or(StorageError::NotFound("picture"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";

    #[test]
    fn stores_a_picture_once_under_its_hash() {
        let s = Storage::open_in_memory().unwrap();
        let a = s.add_media(PNG).unwrap();
        assert_eq!(a.media_type, MediaType::Png);
        assert_eq!(a.size, 16);
        assert_eq!(MediaType::of_name(&a.name), Some(MediaType::Png));
        assert_eq!(s.add_media(PNG).unwrap(), a);
        let count: u32 = s
            .conn
            .query_row("SELECT count(*) FROM media", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
        assert_eq!(
            s.get_media(&a.name).unwrap(),
            Media {
                media_type: MediaType::Png,
                bytes: PNG.to_vec()
            }
        );
    }

    #[test]
    fn name_is_the_sha256_of_the_bytes() {
        let s = Storage::open_in_memory().unwrap();
        assert_eq!(
            s.add_media(b"GIF89a").unwrap().name,
            "610f5ae4d76e332636a17bd357fd6ce99029316a99d320280d4d77a746bf29e8.gif"
        );
    }

    #[test]
    fn refuses_what_is_not_a_picture() {
        let s = Storage::open_in_memory().unwrap();
        assert!(matches!(
            s.add_media(b"<svg/>"),
            Err(StorageError::Invalid(_))
        ));
        let mut big = PNG.to_vec();
        big.resize(MAX_MEDIA_BYTES + 1, 0);
        assert!(matches!(s.add_media(&big), Err(StorageError::Invalid(_))));
    }

    #[test]
    fn unknown_names_are_not_found() {
        let s = Storage::open_in_memory().unwrap();
        let missing = format!("{}.png", "0".repeat(64));
        assert!(matches!(
            s.get_media(&missing),
            Err(StorageError::NotFound(_))
        ));
        assert!(matches!(
            s.get_media("../engram.db"),
            Err(StorageError::NotFound(_))
        ));
    }
}
