//! Model files on disk: download, verify, unpack and remove.

use std::fmt;
use std::fs::File;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use flate2::read::GzDecoder;
use sha2::{Digest, Sha256};

use crate::catalog::{self, ModelFile};

#[derive(Debug, PartialEq, Eq)]
pub enum VoiceError {
    UnknownLanguage,
    NotInstalled,
    Cancelled,
    /// The download did not match the pinned size or checksum.
    Corrupted,
    Network(String),
    Disk(String),
    Model(String),
}

impl fmt::Display for VoiceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownLanguage => f.write_str("This language is not supported"),
            Self::NotInstalled => f.write_str("The voice model is not downloaded"),
            Self::Cancelled => f.write_str("Cancelled"),
            Self::Corrupted => f.write_str("The download was damaged. Try again."),
            Self::Network(detail) => write!(f, "Could not download the voice model: {detail}"),
            Self::Disk(detail) => write!(f, "Could not save the voice model: {detail}"),
            Self::Model(detail) => write!(f, "Speech recognition failed: {detail}"),
        }
    }
}

impl std::error::Error for VoiceError {}

fn disk(error: io::Error) -> VoiceError {
    VoiceError::Disk(error.to_string())
}

fn network(error: reqwest::Error) -> VoiceError {
    VoiceError::Network(error.without_url().to_string())
}

#[derive(Clone, Debug)]
pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn path(&self, file: &ModelFile) -> PathBuf {
        self.dir.join(file.unpacked_name())
    }

    fn has(&self, file: &ModelFile) -> bool {
        self.path(file).is_file()
    }

    pub fn is_installed(&self, language: &str) -> bool {
        catalog::pack_for(language).is_some_and(|pack| self.has(pack) && self.has(&catalog::VAD))
    }

    /// Bytes still to download before `language` works; 0 when installed.
    pub fn missing_bytes(&self, language: &str) -> Result<u64, VoiceError> {
        Ok(self.missing(language)?.iter().map(|file| file.bytes).sum())
    }

    fn missing(&self, language: &str) -> Result<Vec<&'static ModelFile>, VoiceError> {
        let pack = catalog::pack_for(language).ok_or(VoiceError::UnknownLanguage)?;
        Ok([&catalog::VAD, pack]
            .into_iter()
            .filter(|file| !self.has(file))
            .collect())
    }

    /// Delete the model of `language`, which other languages in the same file
    /// lose too. The shared VAD goes with the last model.
    pub fn remove(&self, language: &str) -> Result<(), VoiceError> {
        let pack = catalog::pack_for(language).ok_or(VoiceError::UnknownLanguage)?;
        remove_if_present(&self.path(pack))?;
        if !catalog::LANGUAGES.iter().any(|(_, pack)| self.has(pack)) {
            remove_if_present(&self.path(&catalog::VAD))?;
        }
        Ok(())
    }

    /// Download what `language` still needs. `progress(done, total)` counts
    /// compressed bytes. Nothing is kept from a cancelled or failed file.
    pub async fn install(
        &self,
        language: &str,
        cancel: &AtomicBool,
        mut progress: impl FnMut(u64, u64),
    ) -> Result<(), VoiceError> {
        let files = self.missing(language)?;
        let total = files.iter().map(|file| file.bytes).sum();
        std::fs::create_dir_all(&self.dir).map_err(disk)?;
        let client = reqwest::Client::builder()
            .https_only(true)
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(60))
            .build()
            .map_err(network)?;
        let mut done = 0;
        progress(done, total);
        for file in files {
            let url = format!(
                "{}/resolve/{}/models/{}",
                catalog::REPOSITORY,
                catalog::REVISION,
                file.name
            );
            let part = self.dir.join(format!("{}.part", file.name));
            let result = async {
                let mut response = client
                    .get(url)
                    .send()
                    .await
                    .and_then(reqwest::Response::error_for_status)
                    .map_err(network)?;
                let mut writer = Verifier::create(&part, file)?;
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err(VoiceError::Cancelled);
                    }
                    let Some(chunk) = response.chunk().await.map_err(network)? else {
                        break;
                    };
                    writer.write(&chunk)?;
                    progress(done + writer.written, total);
                }
                writer.finish()?;
                unpack(&part, &self.path(file))
            }
            .await;
            let _ = std::fs::remove_file(&part);
            result?;
            done += file.bytes;
        }
        Ok(())
    }
}

fn remove_if_present(path: &Path) -> Result<(), VoiceError> {
    match std::fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(disk(error)),
        _ => Ok(()),
    }
}

/// Writes a download while checking it against the catalog.
struct Verifier {
    out: File,
    hash: Sha256,
    written: u64,
    expected: &'static ModelFile,
}

impl Verifier {
    fn create(path: &Path, expected: &'static ModelFile) -> Result<Self, VoiceError> {
        Ok(Self {
            out: File::create(path).map_err(disk)?,
            hash: Sha256::new(),
            written: 0,
            expected,
        })
    }

    fn write(&mut self, chunk: &[u8]) -> Result<(), VoiceError> {
        self.written += chunk.len() as u64;
        if self.written > self.expected.bytes {
            return Err(VoiceError::Corrupted);
        }
        self.hash.update(chunk);
        self.out.write_all(chunk).map_err(disk)
    }

    fn finish(mut self) -> Result<(), VoiceError> {
        self.out.flush().map_err(disk)?;
        let digest: String = self
            .hash
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        if self.written != self.expected.bytes || digest != self.expected.sha256 {
            return Err(VoiceError::Corrupted);
        }
        Ok(())
    }
}

/// Unpack beside the destination, then rename, so a half-written model never
/// looks installed.
fn unpack(packed: &Path, destination: &Path) -> Result<(), VoiceError> {
    let temporary = destination.with_extension("unpacking");
    let result = (|| {
        let mut reader = GzDecoder::new(File::open(packed).map_err(disk)?);
        let mut out = File::create(&temporary).map_err(disk)?;
        io::copy(&mut reader, &mut out).map_err(disk)?;
        std::fs::rename(&temporary, destination).map_err(disk)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    static HELLO: ModelFile = ModelFile {
        name: "hello.gz",
        sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
        bytes: 5,
    };

    fn check(chunks: &[&[u8]]) -> Result<(), VoiceError> {
        let dir = tempfile::tempdir().unwrap();
        let mut verifier = Verifier::create(&dir.path().join("part"), &HELLO)?;
        for chunk in chunks {
            verifier.write(chunk)?;
        }
        verifier.finish()
    }

    #[test]
    fn a_download_must_match_size_and_checksum() {
        assert_eq!(check(&[b"hel", b"lo"]), Ok(()));
        assert_eq!(check(&[b"hell"]), Err(VoiceError::Corrupted));
        assert_eq!(check(&[b"hello!"]), Err(VoiceError::Corrupted));
        assert_eq!(check(&[b"jello"]), Err(VoiceError::Corrupted));
    }

    #[test]
    fn a_language_needs_its_model_and_the_vad_and_remove_cleans_up() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path());
        let fa = catalog::pack_for("fa").unwrap();
        let en = catalog::pack_for("en").unwrap();
        assert_eq!(store.missing_bytes("fa"), Ok(fa.bytes + catalog::VAD.bytes));
        std::fs::write(store.path(fa), b"x").unwrap();
        assert!(!store.is_installed("fa"));
        std::fs::write(store.path(&catalog::VAD), b"x").unwrap();
        std::fs::write(store.path(en), b"x").unwrap();
        assert!(store.is_installed("fa"));
        assert!(store.is_installed("ru"), "en, ru and uk share a model");

        store.remove("fa").unwrap();
        assert!(!store.is_installed("fa"));
        assert!(store.path(&catalog::VAD).exists());
        store.remove("en").unwrap();
        assert!(!store.path(&catalog::VAD).exists());
        assert_eq!(store.remove("xx"), Err(VoiceError::UnknownLanguage));
    }

    #[test]
    fn the_catalog_is_well_formed() {
        for (code, pack) in catalog::LANGUAGES {
            assert!(pack.name.ends_with(".tzf.gz"), "{code}");
            assert_eq!(pack.sha256.len(), 64, "{code}");
        }
        assert!(catalog::pack_for("fa").is_some());
        assert!(catalog::pack_for("../fa").is_none());
    }

    /// Network test: `cargo test -p mail-agent-voice -- --ignored`.
    #[tokio::test]
    #[ignore = "downloads about 36 MB from Hugging Face"]
    async fn installs_from_the_official_repository() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path());
        let mut last = (0, 0);
        store
            .install("fa", &AtomicBool::new(false), |done, total| {
                last = (done, total)
            })
            .await
            .unwrap();
        assert!(store.is_installed("fa"));
        assert_eq!(last.0, last.1);
    }
}
