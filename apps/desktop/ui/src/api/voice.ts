/**
 * Transport for voice input. The desktop app records and transcribes natively;
 * the browser preview and tests use a scripted stand-in.
 */
import { useMock } from './client';
import { nativeInvoke } from './native';

export const VOICE_EVENT = 'mailagent://voice';

export interface VoiceLanguage {
  code: string;
  installed: boolean;
  /** Bytes still to download; 0 when installed. */
  downloadBytes: number;
}

export interface VoiceStatus {
  languages: VoiceLanguage[];
  downloading: string | null;
}

export type VoiceEvent =
  | { type: 'progress'; language: string; done: number; total: number }
  | { type: 'level'; session: number; level: number }
  | { type: 'preview'; session: number; text: string }
  | { type: 'limit' | 'device-lost'; session: number };

type Listener = (event: VoiceEvent) => void;

const listeners = new Set<Listener>();
let nativeStarted = false;

function emit(event: VoiceEvent) {
  for (const listener of listeners) listener(event);
}

export function subscribeVoice(listener: Listener): () => void {
  listeners.add(listener);
  if (!useMock() && !nativeStarted) {
    nativeStarted = true;
    void import('@tauri-apps/api/event')
      .then(({ listen }) => listen<VoiceEvent>(VOICE_EVENT, (event) => emit(event.payload)))
      .catch(() => {
        nativeStarted = false;
      });
  }
  return () => {
    listeners.delete(listener);
  };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (useMock()) return mock(command, args ?? {}) as T;
  try {
    return await nativeInvoke<T>(command, args);
  } catch (error) {
    if (typeof error === 'string' && error) throw new Error(error);
    throw error;
  }
}

export const voiceApi = {
  status: () => call<VoiceStatus>('voice_status'),
  install: (language: string) => call<void>('voice_install', { language }),
  cancelInstall: () => call<void>('voice_cancel_install'),
  remove: (language: string) => call<void>('voice_remove', { language }),
  start: (language: string, session: number) => call<void>('voice_start', { language, session }),
  finish: () => call<{ text: string }>('voice_finish'),
  cancel: () => call<void>('voice_cancel'),
};

// Browser preview

const MOCK_LANGUAGES = ['ar', 'de', 'en', 'es', 'fa', 'fr', 'ru', 'tr'];
const MOCK_BYTES = 37_800_000;
const MOCK_TEXT: Record<string, string> = {
  fa: 'ایمیل‌های خوانده‌نشده را خلاصه کن.',
  en: 'Summarize my unread mail.',
};

const installed = new Set<string>();
let downloading: { language: string; timer: ReturnType<typeof setInterval>; reject: (error: Error) => void } | null = null;
let recording: { language: string; timer: ReturnType<typeof setInterval> } | null = null;

function stopRecording() {
  if (recording) clearInterval(recording.timer);
  recording = null;
}

export function resetMockVoice(): void {
  stopRecording();
  if (downloading) clearInterval(downloading.timer);
  downloading = null;
  installed.clear();
}

function mock(command: string, args: Record<string, unknown>): unknown {
  const language = String(args.language ?? '');
  switch (command) {
    case 'voice_status':
      return {
        languages: MOCK_LANGUAGES.map((code) => ({
          code,
          installed: installed.has(code),
          downloadBytes: installed.has(code) ? 0 : MOCK_BYTES,
        })),
        downloading: downloading?.language ?? null,
      } satisfies VoiceStatus;
    case 'voice_install':
      return new Promise<void>((resolve, reject) => {
        let done = 0;
        const timer = setInterval(() => {
          done = Math.min(MOCK_BYTES, done + MOCK_BYTES / 10);
          emit({ type: 'progress', language, done, total: MOCK_BYTES });
          if (done < MOCK_BYTES) return;
          clearInterval(timer);
          downloading = null;
          installed.add(language);
          resolve();
        }, 100);
        downloading = { language, timer, reject };
      });
    case 'voice_cancel_install':
      if (downloading) {
        clearInterval(downloading.timer);
        downloading.reject(new Error('Cancelled'));
        downloading = null;
      }
      return undefined;
    case 'voice_remove':
      installed.delete(language);
      return undefined;
    case 'voice_start': {
      stopRecording();
      const session = Number(args.session);
      const words = (MOCK_TEXT[language] ?? MOCK_TEXT.en!).split(' ');
      let tick = 0;
      recording = {
        language,
        timer: setInterval(() => {
          tick += 1;
          emit({ type: 'level', session, level: 0.15 + 0.5 * Math.abs(Math.sin(tick)) });
          emit({ type: 'preview', session, text: words.slice(0, Math.ceil(tick / 3)).join(' ') });
        }, 120),
      };
      return undefined;
    }
    case 'voice_finish': {
      if (!recording) throw new Error('Nothing is being recorded');
      const text = MOCK_TEXT[recording.language] ?? MOCK_TEXT.en!;
      stopRecording();
      return { text };
    }
    case 'voice_cancel':
      stopRecording();
      return undefined;
    default:
      return undefined;
  }
}
