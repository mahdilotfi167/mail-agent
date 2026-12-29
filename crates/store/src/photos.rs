//! Profile pictures, cached by address so the list and reader can show them
//! without asking the server each time.

use rusqlite::{OptionalExtension, params};

use crate::store::Store;
use crate::{StoreResult, now_millis};

/// How long "the server has no picture for this address" is trusted. After
/// that the address is asked about again, so a picture someone just set shows up.
pub const MISSING_PHOTO_TTL_MILLIS: i64 = 7 * 24 * 60 * 60 * 1000;
/// How long a found picture is trusted before it is asked about again.
pub const FOUND_PHOTO_TTL_MILLIS: i64 = 30 * 24 * 60 * 60 * 1000;
/// Pictures larger than this are not stored (a thumbnail is a few kilobytes).
pub const MAX_PHOTO_BYTES: usize = 256 * 1024;

/// What the cache knows about one address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CachedPhoto {
    /// Never asked, or the answer has expired: ask the server.
    Unknown,
    /// Asked recently; the person has no picture.
    Missing,
    Found {
        bytes: Vec<u8>,
        content_type: String,
    },
}

pub fn normalize_photo_address(address: &str) -> String {
    address.trim().to_lowercase()
}

/// Recognize the image formats a profile picture is stored in.
pub fn sniff_content_type(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some("image/png"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some("image/webp"),
        _ => None,
    }
}

impl Store {
    /// What is known about `address` at time `now` (UNIX milliseconds).
    pub fn cached_photo_at(&self, address: &str, now: i64) -> StoreResult<CachedPhoto> {
        let key = normalize_photo_address(address);
        let connection = self.lock()?;
        let row: Option<(Option<Vec<u8>>, Option<String>, i64)> = connection
            .query_row(
                "SELECT bytes, content_type, checked_at FROM people_photos WHERE address = ?1",
                [&key],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        Ok(match row {
            None => CachedPhoto::Unknown,
            Some((Some(bytes), content_type, checked_at)) => {
                if now.saturating_sub(checked_at) > FOUND_PHOTO_TTL_MILLIS {
                    CachedPhoto::Unknown
                } else {
                    CachedPhoto::Found {
                        bytes,
                        content_type: content_type.unwrap_or_else(|| "image/jpeg".to_owned()),
                    }
                }
            }
            Some((None, _, checked_at)) => {
                if now.saturating_sub(checked_at) > MISSING_PHOTO_TTL_MILLIS {
                    CachedPhoto::Unknown
                } else {
                    CachedPhoto::Missing
                }
            }
        })
    }

    pub fn cached_photo(&self, address: &str) -> StoreResult<CachedPhoto> {
        self.cached_photo_at(address, now_millis())
    }

    /// Remember a picture the server returned. Bytes that are not a known image
    /// format, or that are too large, are remembered as "none" instead.
    pub fn put_photo(&self, address: &str, bytes: &[u8], now: i64) -> StoreResult<()> {
        let kind = sniff_content_type(bytes).filter(|_| bytes.len() <= MAX_PHOTO_BYTES);
        let key = normalize_photo_address(address);
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO people_photos (address, bytes, content_type, checked_at) \
             VALUES (?1, ?2, ?3, ?4) \
             ON CONFLICT(address) DO UPDATE SET bytes = excluded.bytes, \
              content_type = excluded.content_type, checked_at = excluded.checked_at",
            params![key, kind.map(|_| bytes), kind, now],
        )?;
        Ok(())
    }

    /// Remember that the server answered and has no picture for `address`.
    pub fn put_missing_photo(&self, address: &str, now: i64) -> StoreResult<()> {
        let key = normalize_photo_address(address);
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO people_photos (address, bytes, content_type, checked_at) \
             VALUES (?1, NULL, NULL, ?2) \
             ON CONFLICT(address) DO UPDATE SET bytes = NULL, content_type = NULL, \
              checked_at = excluded.checked_at",
            params![key, now],
        )?;
        Ok(())
    }

    /// Mark a found picture as still current without changing it.
    pub fn touch_photo(&self, address: &str, now: i64) -> StoreResult<()> {
        let key = normalize_photo_address(address);
        let connection = self.lock()?;
        connection.execute(
            "UPDATE people_photos SET checked_at = ?2 WHERE address = ?1",
            params![key, now],
        )?;
        Ok(())
    }

    /// Forget every cached picture (for example, when the person asks to refresh).
    pub fn clear_photos(&self) -> StoreResult<usize> {
        let connection = self.lock()?;
        Ok(connection.execute("DELETE FROM people_photos", [])?)
    }
}
