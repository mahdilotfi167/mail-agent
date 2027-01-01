import { Trash2 } from 'lucide-react';
import { useSettings } from '@/app/settings-context';
import { useI18n } from '@/i18n/i18n';
import { removeVoice, useVoiceModels, voiceLanguage, voiceLanguageName } from '@/lib/voice';
import { shortcutFor } from '@/lib/shortcuts';
import { VoiceLanguagePicker, VoiceModelDownload } from '@/components/ai/voice-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonRow } from '@/components/ui/button-row';
import { ShortcutKeys } from '@/components/ui/kbd';
import { Switch } from '@/components/ui/switch';

export function VoiceSettingsCard() {
  const { t, language: ui } = useI18n();
  const { settings, setSettings } = useSettings();
  const { status, error } = useVoiceModels();
  const code = voiceLanguage(settings.voiceLanguage, ui);
  const entry = status?.languages.find((item) => item.code === code);
  const shown = settings.voiceButton !== false;
  return (
    <section aria-label={t('Voice input')} className="grid gap-3 rounded-xl border border-border-default-secondary p-4">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <h2 className="text-sm font-medium">{t('Voice input')}</h2>
          <p className="text-2xs text-content-default-secondary">{t('Speech is turned into text on this computer. Audio is not saved or sent anywhere.')}</p>
        </div>
        <ShortcutKeys keys={shortcutFor('voice-input')!.keys} />
        <Switch checked={shown} onCheckedChange={(value) => setSettings({ voiceButton: value })} aria-label={t('Voice input')} />
      </div>
      {shown ? (
        <>
          <div className="grid grid-cols-[220px_1fr] items-start gap-4">
            <span className="pt-1 text-sm">{t('Voice language')}</span>
            <div className="grid justify-items-start gap-2">
              <VoiceLanguagePicker className="w-52" />
              {entry?.installed ? (
                <ButtonRow>
                  <Badge tone="positive">{t('Downloaded')}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => void removeVoice(code)}><Trash2 /> {t('Remove model')}</Button>
                </ButtonRow>
              ) : (
                <div className="w-52"><VoiceModelDownload /></div>
              )}
              {entry?.installed && error ? <p role="alert" className="text-xs text-content-negative-primary">{t(error)}</p> : null}
              <p className="text-2xs text-content-default-secondary">{t('Some languages share one model, so they are downloaded and removed together.')}</p>
              <p className="text-2xs text-content-default-secondary">{t('Installed: {languages}', { languages: status?.languages.filter((item) => item.installed).map((item) => voiceLanguageName(item.code, ui)).join(', ') || t('None') })}</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <div className="text-sm">{t('Send when I finish speaking')}</div>
              <div className="text-2xs text-content-default-secondary">{t('Off: the text goes into the message box so you can check it first.')}</div>
            </div>
            <Switch checked={Boolean(settings.voiceAutoSend)} onCheckedChange={(value) => setSettings({ voiceAutoSend: value })} aria-label={t('Send when I finish speaking')} />
          </div>
        </>
      ) : null}
    </section>
  );
}
