//! One recording: a live preview while the user speaks, then a more accurate
//! pass over the whole recording when they stop.
//!
//! Recognition runs on its own thread. [`Dictation::push`] only appends, so a
//! slow computer delays the preview and never loses audio.

use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::Instant;

use tinyasr::{Event, Models, Options, Session, Transcription, Word};

use crate::catalog;
use crate::store::{Store, VoiceError};

pub const SAMPLE_RATE: u32 = tinyasr::SAMPLE_RATE;
/// Longer recordings are cut here; audio is held in memory.
pub const MAX_SECONDS: u32 = 300;
const MAX_SAMPLES: usize = (MAX_SECONDS * SAMPLE_RATE) as usize;
/// How much audio the preview takes at once.
const STEP: usize = SAMPLE_RATE as usize / 5;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Signal {
    #[default]
    Record,
    Finish,
    Cancel,
}

#[derive(Default)]
struct State {
    audio: Vec<f32>,
    signal: Signal,
}

#[derive(Default)]
struct Shared {
    state: Mutex<State>,
    changed: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn signal(&self, signal: Signal) {
        self.lock().signal = signal;
        self.changed.notify_all();
    }
}

pub struct Input(Arc<Shared>);

impl Input {
    /// Append 16 kHz mono audio. Returns `false` once the recording is full.
    pub fn push(&self, samples: &[f32]) -> bool {
        let mut state = self.0.lock();
        let room = MAX_SAMPLES.saturating_sub(state.audio.len());
        state
            .audio
            .extend_from_slice(&samples[..samples.len().min(room)]);
        drop(state);
        self.0.changed.notify_all();
        samples.len() < room
    }
}

pub struct Dictation {
    shared: Arc<Shared>,
    worker: Option<JoinHandle<Result<String, VoiceError>>>,
}

impl Dictation {
    /// Start listening for `language`. The model loads on the new thread, so
    /// audio pushed meanwhile is kept. `preview` gets the text so far.
    pub fn start(
        store: &Store,
        language: &str,
        preview: impl FnMut(String) + Send + 'static,
    ) -> Result<Self, VoiceError> {
        let pack = catalog::pack_for(language).ok_or(VoiceError::UnknownLanguage)?;
        if !store.is_installed(language) {
            return Err(VoiceError::NotInstalled);
        }
        let asr = store.path(pack);
        let vad = store.path(&catalog::VAD);
        let language = language.to_owned();
        let shared = Arc::new(Shared::default());
        let input = shared.clone();
        let worker = std::thread::Builder::new()
            .name("voice-recognition".into())
            .spawn(move || {
                let mut models =
                    Models::load_file(asr, vad).map_err(|error| VoiceError::Model(error.into()))?;
                models.set_threads(
                    std::thread::available_parallelism().map_or(1, |n| n.get().min(4)),
                );
                recognize(&models, &language, &input, preview)
            })
            .map_err(|error| VoiceError::Model(error.to_string()))?;
        Ok(Self {
            shared,
            worker: Some(worker),
        })
    }

    /// Where the microphone writes. It can live on another thread.
    pub fn input(&self) -> Input {
        Input(self.shared.clone())
    }

    /// Stop and return the final text, empty when nothing was said. Blocks for
    /// as long as recognition takes.
    pub fn finish(mut self) -> Result<String, VoiceError> {
        self.shared.signal(Signal::Finish);
        match self.worker.take() {
            Some(worker) => worker
                .join()
                .unwrap_or_else(|_| Err(VoiceError::Model("the recognizer stopped".into()))),
            None => Ok(String::new()),
        }
    }
}

/// Dropping without [`Dictation::finish`] discards the recording.
impl Drop for Dictation {
    fn drop(&mut self) {
        if self.worker.is_some() {
            self.shared.signal(Signal::Cancel);
        }
    }
}

fn recognize(
    models: &Models,
    language: &str,
    shared: &Shared,
    mut preview: impl FnMut(String),
) -> Result<String, VoiceError> {
    let start = Instant::now();
    let options = Options {
        clock: Some(Box::new(move || start.elapsed().as_secs_f64())),
        beam: 1,
        low_cpu: true,
        ..Options::default()
    };
    let mut session = Session::new(models, language, options).map_err(VoiceError::Model)?;
    let mut committed: Vec<Word> = Vec::new();
    let mut pending: Vec<Word> = Vec::new();
    let mut shown = String::new();
    let mut heard = 0;
    loop {
        let (chunk, signal) = {
            let mut state = shared.lock();
            while state.signal == Signal::Record && state.audio.len() - heard < STEP {
                state = shared
                    .changed
                    .wait(state)
                    .unwrap_or_else(PoisonError::into_inner);
            }
            let end = state.audio.len().min(heard + STEP);
            (state.audio[heard..end].to_vec(), state.signal)
        };
        match signal {
            Signal::Cancel => return Ok(String::new()),
            // Whatever the preview has not reached is covered by the final pass.
            Signal::Finish => break,
            Signal::Record => {}
        }
        heard += chunk.len();
        for event in session.push(&chunk) {
            match event {
                Event::Commit(words) => committed.extend(words),
                Event::Replace(words) => committed = words,
                Event::Partial { open, tail } => pending = open.into_iter().chain(tail).collect(),
                Event::Eou { .. } => {}
            }
        }
        let text = join(committed.iter().chain(&pending));
        if text != shown {
            shown = text.clone();
            preview(text);
        }
    }
    drop(session);

    let audio = std::mem::take(&mut shared.lock().audio);
    let mut pass =
        Transcription::new(models, language, tinyasr::DEFAULT_BEAM).map_err(VoiceError::Model)?;
    pass.push(&audio);
    pass.finish();
    let words: Vec<Word> = pass.flatten().collect();
    Ok(join(words.iter()))
}

fn join<'a>(words: impl Iterator<Item = &'a Word>) -> String {
    let mut text = String::new();
    for word in words {
        if !(text.is_empty() || word.join || text.ends_with('\n') || word.text.starts_with('\n')) {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_spaced_unless_they_join() {
        let word = |text: &str, join| Word {
            text: text.into(),
            start: 0.0,
            end: 0.0,
            join,
        };
        let words = [word("Hello", false), word("you", false), word("好", true)];
        assert_eq!(join(words.iter()), "Hello you好");
    }

    #[test]
    fn starting_needs_a_downloaded_model() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path());
        let error = |language| Dictation::start(&store, language, |_| {}).err();
        assert_eq!(error("fa"), Some(VoiceError::NotInstalled));
        assert_eq!(error("xx"), Some(VoiceError::UnknownLanguage));
    }

    /// The whole path with a real model and recording:
    /// `VOICE_DIR=… VOICE_LANG=fa VOICE_PCM=clip.f32 cargo test --release -p mail-agent-voice -- --ignored --nocapture`,
    /// where the clip is raw little-endian f32, 16 kHz mono.
    #[test]
    #[ignore = "needs a downloaded model and a recording"]
    fn transcribes_a_recording() {
        let var = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("set {name}"));
        let audio: Vec<f32> = std::fs::read(var("VOICE_PCM"))
            .unwrap()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|bytes| f32::from_le_bytes(*bytes))
            .collect();
        let dictation =
            Dictation::start(&Store::new(var("VOICE_DIR")), &var("VOICE_LANG"), |text| {
                println!("preview: {text}");
            })
            .unwrap();
        let input = dictation.input();
        for chunk in audio.chunks(1600) {
            input.push(chunk);
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let text = dictation.finish().unwrap();
        println!("final: {text}");
        assert!(!text.is_empty());
    }
}
