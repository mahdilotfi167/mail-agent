//! Optional on-device voice input: downloading the TinyASR models and turning
//! recorded audio into text. Audio stays on this computer and is never written
//! to disk. Microphone capture belongs to the desktop shell.

pub mod catalog;
pub mod dictation;
pub mod resample;
pub mod store;

pub use dictation::{Dictation, Input, MAX_SECONDS, SAMPLE_RATE};
pub use resample::Resampler;
pub use store::{Store, VoiceError};
