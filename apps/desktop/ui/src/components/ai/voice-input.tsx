import { useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Mic, X } from 'lucide-react';
import { useSettings } from '@/app/settings-context';
import { useI18n } from '@/i18n/i18n';
import { installVoice, useVoiceModels, voiceLanguage, voiceLanguageName, type Dictation, type DictationPhase } from '@/lib/voice';
import { voiceApi } from '@/api/voice';
import { Button } from '@/components/ui/button';
import { ButtonRow } from '@/components/ui/button-row';
import { Combobox, Select } from '@/components/ui/combobox';
import { IconButton } from '@/components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { Tooltip } from '@/components/ui/tooltip';

/** The language to recognize in, with the choices the model list offers. */
export function VoiceLanguagePicker({ className }: { className?: string }) {
  const { t, language: ui } = useI18n();
  const { settings, setSettings } = useSettings();
  const { status } = useVoiceModels();
  const value = voiceLanguage(settings.voiceLanguage, ui);
  return (
    <Combobox
      label={t('Voice language')}
      value={value}
      onChange={(next) => setSettings({ voiceLanguage: next })}
      options={(status?.languages ?? []).map((item) => ({
        value: item.code,
        label: voiceLanguageName(item.code, ui),
        meta: item.installed ? t('Downloaded') : undefined,
      })).sort((a, b) => Number(Boolean(b.meta)) - Number(Boolean(a.meta)) || a.label.localeCompare(b.label, ui))}
      searchLabel={t('Search languages')}
      display={voiceLanguageName(value, ui)}
      className={className}
    />
  );
}

export function ModelDownload({ bytes, progress, error, busy, onDownload, onCancel }: {
  bytes: number;
  /** Set while this model is downloading. */
  progress?: { done: number; total: number };
  error?: string;
  /** Another language is downloading. */
  busy?: boolean;
  onDownload: () => void;
  onCancel: () => void;
}) {
  const { t, fileSize, number } = useI18n();
  if (progress) {
    const percent = progress.total ? (progress.done / progress.total) * 100 : 0;
    return (
      <div className="grid gap-2">
        <Progress value={percent} />
        <div className="flex items-center justify-between gap-2">
          <span role="status" className="text-xs text-content-default-secondary">{t('Downloading… {percent}%', { percent: number(Math.floor(percent)) })}</span>
          <Button size="sm" variant="ghost" onClick={onCancel}>{t('Cancel')}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      {error ? <p role="alert" className="text-xs text-content-negative-primary">{t(error)}</p> : null}
      <ButtonRow>
        <Button size="sm" variant="primary" disabled={busy} onClick={onDownload}>
          <Download /> {t('Download {size}', { size: fileSize(bytes) })}
        </Button>
      </ButtonRow>
    </div>
  );
}

/** Download state for the chosen language, wired to the shared model store. */
export function VoiceModelDownload() {
  const { language: ui } = useI18n();
  const { settings } = useSettings();
  const { status, progress, error } = useVoiceModels();
  const code = voiceLanguage(settings.voiceLanguage, ui);
  const entry = status?.languages.find((item) => item.code === code);
  if (!entry) return null;
  return (
    <ModelDownload
      bytes={entry.downloadBytes}
      progress={progress?.language === code ? progress : undefined}
      busy={Boolean(progress) || Boolean(status?.downloading)}
      error={error}
      onDownload={() => void installVoice(code)}
      onCancel={() => void voiceApi.cancelInstall()}
    />
  );
}

/**
 * The microphone beside Send. It starts dictating, or first offers the model
 * download. `requested` is set when the keyboard shortcut asks for the same.
 */
export function VoiceButton({ dictation, requested, onRequestHandled }: {
  dictation: Dictation;
  requested: boolean;
  onRequestHandled: () => void;
}) {
  const { t, language: ui } = useI18n();
  const { settings, setSettings } = useSettings();
  const { status } = useVoiceModels();
  const [open, setOpen] = useState(false);
  const code = voiceLanguage(settings.voiceLanguage, ui);
  const entry = status?.languages.find((item) => item.code === code);
  const installed = status?.languages.filter((item) => item.installed) ?? [];
  const busy = dictation.phase !== 'idle';

  const press = () => {
    if (entry?.installed) {
      setOpen(false);
      void dictation.start(code);
    } else setOpen(true);
  };

  // The shortcut can arrive before the model list has loaded.
  useEffect(() => {
    if (!status || !requested) return;
    onRequestHandled();
    press();
  });

  if (busy) return null;
  return (
    <>
      {installed.length > 1 ? (
        <Select
          label={t('Voice language')}
          value={code}
          onChange={(next) => setSettings({ voiceLanguage: next })}
          options={installed.map((item) => ({ value: item.code, label: voiceLanguageName(item.code, ui) }))}
          display={code.toUpperCase()}
          className="w-20"
        />
      ) : null}
      <Popover open={open} onOpenChange={(next) => { if (!next) setOpen(false); }}>
        <Tooltip content={t('Dictate')}>
          <PopoverTrigger asChild>
            <IconButton label={t('Dictate')} size="sm" onClick={press}><Mic /></IconButton>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent align="end" className="grid w-72 gap-3">
          <div className="grid gap-1">
            <h3 className="text-sm font-medium">{t('Voice input')}</h3>
            <p className="text-xs text-content-default-secondary">{t('Speech is turned into text on this computer. Audio is not saved or sent anywhere.')}</p>
          </div>
          <VoiceLanguagePicker />
          {entry?.installed ? (
            <Button size="sm" variant="primary" onClick={press}><Mic /> {t('Start speaking')}</Button>
          ) : (
            <>
              <VoiceModelDownload />
              <p className="text-2xs text-content-default-secondary">{t('Downloads Telegram’s TinyASR model from Hugging Face, once.')}</p>
            </>
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}

const BARS = [0.5, 0.8, 1, 0.7, 0.45];

/** What the message box shows while the microphone is on. */
export function VoiceRecorder({ phase, level, seconds, text, onDone, onCancel }: {
  phase: Exclude<DictationPhase, 'idle'>;
  level: number;
  seconds: number;
  text: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t, number } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  // Focus stays in the recorder so that Escape and Enter reach it.
  useEffect(() => {
    if (phase === 'listening') done.current?.focus();
    else root.current?.focus();
  }, [phase]);
  // Speech rarely peaks above a third of full scale.
  const loudness = Math.min(1, level * 2.5);
  const label = phase === 'transcribing' ? t('Transcribing…') : phase === 'starting' ? t('Starting the microphone…') : t('Listening…');
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="grid gap-1.5 px-1 py-1"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <p dir="auto" className="max-h-40 min-h-8 overflow-y-auto whitespace-pre-wrap text-sm text-content-default-secondary">
        {text || t('Speak now. Press Enter when you are done.')}
      </p>
      <div className="flex items-center gap-2">
        {phase === 'transcribing' ? (
          <Loader2 className="size-4 animate-spin text-content-ai-primary" aria-hidden="true" />
        ) : (
          <span className="flex h-4 items-center gap-0.5" aria-hidden="true">
            {BARS.map((weight, index) => (
              <span
                key={index}
                className="h-4 w-0.5 rounded-full bg-surface-brand-primary transition-transform duration-120 motion-reduce:transition-none"
                style={{ transform: `scaleY(${0.2 + 0.8 * loudness * weight})` }}
              />
            ))}
          </span>
        )}
        <span role="status" className="truncate text-xs text-content-default-secondary">{label}</span>
        <span className="text-xs tabular-nums text-content-default-secondary" dir="ltr">
          {number(Math.floor(seconds / 60))}:{seconds % 60 < 10 ? number(0) : ''}{number(seconds % 60)}
        </span>
        <div className="ms-auto flex items-center gap-1">
          <IconButton label={t('Discard recording')} size="sm" onClick={onCancel}><X /></IconButton>
          <Button ref={done} variant="primary" size="icon-sm" aria-label={t('Finish dictating')} title={t('Finish dictating')} disabled={phase !== 'listening'} onClick={onDone}><Check /></Button>
        </div>
      </div>
    </div>
  );
}
