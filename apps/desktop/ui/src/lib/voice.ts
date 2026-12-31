import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeVoice, voiceApi, type VoiceStatus } from '@/api/voice';
import type { Language } from '@/api/types';

/* Models and downloads are shared by the composer and Settings, and a download
 * carries on when either of them closes. */

interface VoiceModels {
  status?: VoiceStatus;
  progress?: { language: string; done: number; total: number };
  error?: string;
}

let models: VoiceModels = {};
const watchers = new Set<() => void>();

function update(patch: VoiceModels) {
  models = { ...models, ...patch };
  for (const watcher of watchers) watcher();
}

subscribeVoice((event) => {
  if (event.type === 'progress') update({ progress: event });
});

export async function refreshVoice(): Promise<void> {
  try {
    update({ status: await voiceApi.status() });
  } catch (error) {
    update({ error: message(error) });
  }
}

export async function installVoice(language: string): Promise<void> {
  update({ error: undefined, progress: { language, done: 0, total: 0 } });
  try {
    await voiceApi.install(language);
  } catch (error) {
    if (message(error) !== 'Cancelled') update({ error: message(error) });
  }
  update({ progress: undefined });
  await refreshVoice();
}

export async function removeVoice(language: string): Promise<void> {
  update({ error: undefined });
  try {
    await voiceApi.remove(language);
  } catch (error) {
    update({ error: message(error) });
  }
  await refreshVoice();
}

export function resetVoiceModels(): void {
  models = {};
}

export function useVoiceModels(enabled = true): VoiceModels {
  const snapshot = useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => models,
  );
  useEffect(() => {
    if (enabled) void refreshVoice();
  }, [enabled]);
  return snapshot;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function voiceLanguage(chosen: string | undefined, ui: Language): string {
  return chosen || ui;
}

const VARIANTS: Record<string, [string, string]> = {
  'ku-Kurmanji': ['ku', 'Kurmanji'],
  'ku-Sorani': ['ku', 'Sorani'],
};

export function voiceLanguageName(code: string, ui: Language): string {
  const [base, variant] = VARIANTS[code] ?? [code, ''];
  let name = base;
  try {
    name = new Intl.DisplayNames([ui], { type: 'language' }).of(base) ?? base;
  } catch {
    /* keep the code */
  }
  return variant ? `${name} (${variant})` : name;
}

/* The shortcut can be pressed while the assistant panel is still closed. */

let toggleWaiting = false;
const toggleListeners = new Set<() => void>();

export function requestVoiceToggle(): void {
  toggleWaiting = toggleListeners.size === 0;
  toggleListeners.forEach((listener) => listener());
}

export function onVoiceToggle(listener: () => void): () => void {
  toggleListeners.add(listener);
  if (toggleWaiting) {
    toggleWaiting = false;
    listener();
  }
  return () => {
    toggleListeners.delete(listener);
  };
}

export type DictationPhase = 'idle' | 'starting' | 'listening' | 'transcribing';

export interface Dictation {
  phase: DictationPhase;
  level: number;
  seconds: number;
  preview: string;
  start: (language: string) => Promise<void>;
  finish: () => Promise<void>;
  cancel: () => void;
}

let lastSession = 0;

export function useDictation({ onText, onError }: {
  onText: (text: string) => void;
  onError: (error: 'no-speech' | 'device-lost' | 'limit' | { message: string }) => void;
}): Dictation {
  const [phase, setPhaseState] = useState<DictationPhase>('idle');
  const [level, setLevel] = useState(0);
  const [preview, setPreview] = useState('');
  const [seconds, setSeconds] = useState(0);
  const phaseRef = useRef<DictationPhase>('idle');
  /** 0 when nothing is wanted; replies for any other number are stale. */
  const session = useRef(0);
  const handlers = useRef({ onText, onError });
  handlers.current = { onText, onError };

  const setPhase = useCallback((next: DictationPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const cancel = useCallback(() => {
    if (phaseRef.current === 'idle') return;
    session.current = 0;
    setPhase('idle');
    void voiceApi.cancel().catch(() => undefined);
  }, [setPhase]);

  const start = useCallback(async (language: string) => {
    if (phaseRef.current !== 'idle') return;
    const current = (lastSession += 1);
    session.current = current;
    setLevel(0);
    setPreview('');
    setSeconds(0);
    setPhase('starting');
    try {
      await voiceApi.start(language, current);
      if (session.current === current) setPhase('listening');
      // Cancelled while the microphone was opening.
      else if (session.current === 0) await voiceApi.cancel();
    } catch (error) {
      if (session.current !== current) return;
      setPhase('idle');
      handlers.current.onError({ message: message(error) });
    }
  }, [setPhase]);

  const finish = useCallback(async () => {
    if (phaseRef.current !== 'listening') return;
    const current = session.current;
    setPhase('transcribing');
    try {
      const { text } = await voiceApi.finish();
      if (session.current !== current) return;
      setPhase('idle');
      if (text.trim()) handlers.current.onText(text.trim());
      else handlers.current.onError('no-speech');
    } catch (error) {
      if (session.current !== current) return;
      setPhase('idle');
      handlers.current.onError({ message: message(error) });
    }
  }, [setPhase]);

  useEffect(() => subscribeVoice((event) => {
    if (event.type === 'progress' || event.session !== session.current) return;
    if (event.type === 'level') setLevel(event.level);
    else if (event.type === 'preview') setPreview(event.text);
    else {
      handlers.current.onError(event.type);
      void finish();
    }
  }), [finish]);

  useEffect(() => {
    if (phase !== 'listening') return;
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Never leave the microphone open behind a closed panel.
  useEffect(() => cancel, [cancel]);

  return { phase, level, seconds, preview, start, finish, cancel };
}
