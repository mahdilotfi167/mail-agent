//! Voice input: model downloads and microphone capture. Recognition lives in
//! `mail-agent-voice`; audio never reaches the webview or the disk.

use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, Sample, SampleFormat, SizedSample};
use mail_agent_voice::{catalog, Dictation, Input, Resampler, Store};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State, Window};
use tokio::sync::oneshot;

const EVENT: &str = "mailagent://voice";

pub struct VoiceState {
    store: Store,
    /// Set while a download runs; raising the flag cancels it.
    download: Mutex<Option<(String, Arc<AtomicBool>)>>,
    recording: Mutex<Option<Recording>>,
    /// The newest recording asked for; an older one that opens late is dropped.
    latest: AtomicU32,
}

impl VoiceState {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            store: Store::new(data_dir.join("voice")),
            download: Mutex::new(None),
            recording: Mutex::new(None),
            latest: AtomicU32::new(0),
        }
    }
}

type Reply = oneshot::Sender<Result<String, String>>;

/// The capture thread. Dropping the sender discards the recording.
struct Recording {
    stop: mpsc::Sender<Reply>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn ensure_main_window(window: &Window) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Voice input is only available in the main window".into())
    }
}

fn emit(app: &AppHandle, payload: Value) {
    let _ = app.emit_to("main", EVENT, payload);
}

#[tauri::command]
pub fn voice_status(window: Window, state: State<'_, VoiceState>) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let languages: Vec<Value> = catalog::LANGUAGES
        .iter()
        .map(|(code, _)| {
            json!({
                "code": code,
                "installed": state.store.is_installed(code),
                "downloadBytes": state.store.missing_bytes(code).unwrap_or(0),
            })
        })
        .collect();
    let downloading = lock(&state.download).as_ref().map(|(code, _)| code.clone());
    Ok(json!({ "languages": languages, "downloading": downloading }))
}

#[tauri::command]
pub async fn voice_install(
    app: AppHandle,
    window: Window,
    state: State<'_, VoiceState>,
    language: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut download = lock(&state.download);
        if download.is_some() {
            return Err("Another download is already running".into());
        }
        *download = Some((language.clone(), cancel.clone()));
    }
    let mut reported: Option<Instant> = None;
    let result = state
        .store
        .install(&language, &cancel, |done, total| {
            if done == total || reported.map_or(true, |at| at.elapsed() > Duration::from_millis(150)) {
                reported = Some(Instant::now());
                emit(
                    &app,
                    json!({ "type": "progress", "language": language, "done": done, "total": total }),
                );
            }
        })
        .await;
    *lock(&state.download) = None;
    result.map_err(|error| error.to_string())
}

#[tauri::command]
pub fn voice_cancel_install(window: Window, state: State<'_, VoiceState>) -> Result<(), String> {
    ensure_main_window(&window)?;
    if let Some((_, cancel)) = lock(&state.download).as_ref() {
        cancel.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub fn voice_remove(
    window: Window,
    state: State<'_, VoiceState>,
    language: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    state
        .store
        .remove(&language)
        .map_err(|error| error.to_string())
}

/// Open the default microphone. Returns once it is capturing.
#[tauri::command]
pub async fn voice_start(
    app: AppHandle,
    window: Window,
    state: State<'_, VoiceState>,
    language: String,
    session: u32,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    // A recording left over from a reloaded page is discarded.
    lock(&state.recording).take();
    state.latest.store(session, Ordering::Relaxed);
    let store = state.store.clone();
    let (ready_tx, ready_rx) = oneshot::channel();
    let (stop_tx, stop_rx) = mpsc::channel();
    // The audio stream stays on the thread that made it.
    std::thread::Builder::new()
        .name("voice-capture".into())
        .spawn(move || capture(app, store, &language, session, ready_tx, stop_rx))
        .map_err(|error| error.to_string())?;
    ready_rx
        .await
        .map_err(|_| "The microphone stopped unexpectedly".to_string())??;
    if state.latest.load(Ordering::Relaxed) == session {
        *lock(&state.recording) = Some(Recording { stop: stop_tx });
    }
    Ok(())
}

/// Stop recording and return what was said.
#[tauri::command]
pub async fn voice_finish(window: Window, state: State<'_, VoiceState>) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let recording = lock(&state.recording)
        .take()
        .ok_or("Nothing is being recorded")?;
    let (reply, text) = oneshot::channel();
    recording
        .stop
        .send(reply)
        .map_err(|_| "Nothing is being recorded".to_string())?;
    let text = text
        .await
        .map_err(|_| "Speech recognition stopped unexpectedly".to_string())??;
    Ok(json!({ "text": text }))
}

#[tauri::command]
pub fn voice_cancel(window: Window, state: State<'_, VoiceState>) -> Result<(), String> {
    ensure_main_window(&window)?;
    lock(&state.recording).take();
    Ok(())
}

/// What the audio callback shares with the capture thread.
#[derive(Default)]
struct Meter {
    /// The loudest sample since the last report, as `f32` bits.
    peak: AtomicU32,
    full: AtomicBool,
    failed: AtomicBool,
}

fn capture(
    app: AppHandle,
    store: Store,
    language: &str,
    session: u32,
    ready: oneshot::Sender<Result<(), String>>,
    stop: mpsc::Receiver<Reply>,
) {
    let preview_app = app.clone();
    let dictation = Dictation::start(&store, language, move |text| {
        emit(
            &preview_app,
            json!({ "type": "preview", "session": session, "text": text }),
        );
    });
    let meter = Arc::new(Meter::default());
    let started = dictation
        .map_err(|error| error.to_string())
        .and_then(|dictation| {
            let stream = open_microphone(dictation.input(), meter.clone())?;
            Ok((dictation, stream))
        });
    let (dictation, stream) = match started {
        Ok(started) => started,
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    if ready.send(Ok(())).is_err() {
        return;
    }

    let mut stream = Some(stream);
    loop {
        match stop.recv_timeout(Duration::from_millis(100)) {
            Ok(reply) => {
                drop(stream);
                let _ = reply.send(dictation.finish().map_err(|error| error.to_string()));
                return;
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        if stream.is_none() {
            continue;
        }
        let level = f32::from_bits(meter.peak.swap(0, Ordering::Relaxed));
        emit(
            &app,
            json!({ "type": "level", "session": session, "level": level.min(1.0) }),
        );
        let full = meter.full.load(Ordering::Relaxed);
        if full || meter.failed.load(Ordering::Relaxed) {
            // Release the microphone now; the UI then asks for the text.
            stream = None;
            let kind = if full { "limit" } else { "device-lost" };
            emit(&app, json!({ "type": kind, "session": session }));
        }
    }
}

fn microphone_error(error: cpal::Error) -> String {
    match error.kind() {
        cpal::ErrorKind::PermissionDenied => {
            "Microphone access is blocked. Allow it in your system settings.".into()
        }
        cpal::ErrorKind::DeviceBusy => "The microphone is in use by another app.".into(),
        _ => format!("Could not open the microphone: {error}"),
    }
}

fn open_microphone(input: Input, meter: Arc<Meter>) -> Result<cpal::Stream, String> {
    let device = cpal::default_host()
        .default_input_device()
        .ok_or("No microphone was found")?;
    let supported = device.default_input_config().map_err(microphone_error)?;
    let format = supported.sample_format();
    let config = supported.config();
    let stream = match format {
        SampleFormat::F32 => build::<f32>(&device, config, input, meter),
        SampleFormat::I16 => build::<i16>(&device, config, input, meter),
        SampleFormat::I32 => build::<i32>(&device, config, input, meter),
        SampleFormat::U16 => build::<u16>(&device, config, input, meter),
        SampleFormat::U8 => build::<u8>(&device, config, input, meter),
        other => return Err(format!("The microphone format {other} is not supported")),
    }
    .map_err(microphone_error)?;
    stream.play().map_err(microphone_error)?;
    Ok(stream)
}

fn build<T>(
    device: &cpal::Device,
    config: cpal::StreamConfig,
    input: Input,
    meter: Arc<Meter>,
) -> Result<cpal::Stream, cpal::Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = usize::from(config.channels.max(1));
    let mut resampler = Resampler::new(config.sample_rate);
    let mut mono = Vec::new();
    let errors = meter.clone();
    device.build_input_stream(
        config,
        move |data: &[T], _| {
            mono.clear();
            mono.extend(data.chunks(channels).map(|frame| {
                frame
                    .iter()
                    .map(|&sample| f32::from_sample(sample))
                    .sum::<f32>()
                    / frame.len() as f32
            }));
            let peak = mono.iter().fold(0.0_f32, |peak, s| peak.max(s.abs()));
            // Non-negative floats order the same as their bits.
            meter.peak.fetch_max(peak.to_bits(), Ordering::Relaxed);
            if !input.push(&resampler.push(&mono)) {
                meter.full.store(true, Ordering::Relaxed);
            }
        },
        move |error| match error.kind() {
            cpal::ErrorKind::Xrun
            | cpal::ErrorKind::DeviceChanged
            | cpal::ErrorKind::RealtimeDenied => {}
            _ => errors.failed.store(true, Ordering::Relaxed),
        },
        None,
    )
}
