import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Cloud, HardDrive, Sparkles } from 'lucide-react';
import { mailCommand } from '@/api/client';
import type { ProviderKind, ProviderView, Settings, TriageModelConfig } from '@/api/types';
import { useApp } from '@/app/app-context';
import { useSettings } from '@/app/settings-context';
import { useBootstrap, useProviderList, useTriageStatus } from '@/data/hooks';
import { useI18n } from '@/i18n/i18n';
import { navigate } from '@/router';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ButtonRow } from '@/components/ui/button-row';
import { Combobox, Select, type ComboOption } from '@/components/ui/combobox';
import { NumberField } from '@/components/ui/number-field';
import { RadioGroup, RadioItem } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/tabs';
import { modelOptions } from '@/components/settings/providers/providers-section';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog';

type BackfillChoice = 'new' | '3' | '14';

function providerHost(provider: ProviderView | undefined): string {
  return provider?.host ?? 'local';
}

const CHOICE_SEPARATOR = '|';

function choiceValue(provider: string, model: string): string {
  return `${provider}${CHOICE_SEPARATOR}${model}`;
}

function splitChoice(value: string): [string, string] {
  const at = value.indexOf(CHOICE_SEPARATOR);
  return [value.slice(0, at), value.slice(at + 1)];
}

function backfillChoices(
  t: (key: string, values?: Record<string, string | number>) => string,
  number: (value: number) => string,
  three: number | undefined,
  fourteen: number | undefined,
): { value: BackfillChoice; label: string }[] {
  return [
    { value: 'new', label: t('Only new mail') },
    { value: '3', label: t('Last 3 days · about {count} conversations', { count: number(three ?? 0) }) },
    { value: '14', label: t('Last 14 days · about {count} conversations', { count: number(fourteen ?? 0) }) },
  ];
}

function isLocalHost(host: string): boolean {
  return host === 'local' || host === 'this computer';
}

export function TriageSettingsCard() {
  const { t, number, time } = useI18n();
  const { activeAccountId, toast } = useApp();
  const { settings, setSettings } = useSettings();
  const bootstrap = useBootstrap();
  const triageQuery = useTriageStatus();
  const providersQuery = useProviderList();
  const client = useQueryClient();
  const status = triageQuery.data ?? bootstrap.data?.triageStatus;
  const profiles = providersQuery.data?.profiles ?? [];
  const configured = profiles.filter((profile) => profile.configured);
  const configuredModel = settings.triageModel ?? null;
  const providerKind = configuredModel?.provider ?? '';
  const providerView = configured.find((profile) => profile.kind === providerKind);

  const [modelError, setModelError] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    provider: string;
    model: string;
    contextWindow?: number;
    host: string;
    local: boolean;
  } | null>(null);
  const [consentBackfill, setConsentBackfill] = useState<BackfillChoice>('3');
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [backfillChoice, setBackfillChoice] = useState<BackfillChoice>('3');
  const [clearOpen, setClearOpen] = useState(false);
  const [savedField, setSavedField] = useState<string | null>(null);

  useEffect(() => {
    if (!savedField) return;
    const timer = window.setTimeout(() => setSavedField(null), 1500);
    return () => window.clearTimeout(timer);
  }, [savedField]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['triage-status'] });
    void client.invalidateQueries({ queryKey: ['bootstrap'] });
    void client.invalidateQueries({ queryKey: ['conversations'] });
    void client.invalidateQueries({ queryKey: ['conversation'] });
  };

  const catalogs = useQueries({
    queries: configured.map((profile) => ({
      queryKey: ['triage-provider-models', profile.kind],
      queryFn: () => mailCommand('provider_models', { kind: profile.kind }),
      staleTime: 60_000,
    })),
  });
  const loadingModels = catalogs.some((query) => query.isLoading);
  const modelsFailed = catalogs.some((query) => Boolean(query.data?.error) || query.isError);

  const modelChoices = useMemo<ComboOption[]>(() => {
    const none: ComboOption = { value: '', label: t('None · Triage is off') };
    const rows: ComboOption[] = [];
    configured.forEach((profile, index) => {
      const catalog = catalogs[index]?.data?.models ?? [];
      const own = profile.kind === providerKind ? configuredModel?.model : undefined;
      const list = own && !catalog.some((item) => item.id === own) ? [{ id: own, name: own, tools: true }, ...catalog] : catalog;
      for (const option of modelOptions(list, t, number, profile.name)) {
        rows.push({ ...option, value: choiceValue(profile.kind, option.value), badge: undefined, meta: undefined });
      }
    });
    return [none, ...rows];
    // `catalogs` is a new array each render; its data is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, catalogs.map((query) => query.dataUpdatedAt).join(','), providerKind, configuredModel?.model, t, number]);

  const customChoices = useMemo(
    () => (text: string): ComboOption[] =>
      configured.map((profile) => ({
        value: choiceValue(profile.kind, text),
        label: t('Use “{model}” on {provider}', { model: text, provider: profile.name }),
        group: t('Type a model id'),
      })),
    [configured, t],
  );

  const estimate3 = useQuery({
    queryKey: ['triage-backfill-estimate', 3],
    queryFn: () => mailCommand('triage_backfill_estimate', { days: 3 }),
    enabled: Boolean(pending) || backfillOpen,
  });
  const estimate14 = useQuery({
    queryKey: ['triage-backfill-estimate', 14],
    queryFn: () => mailCommand('triage_backfill_estimate', { days: 14 }),
    enabled: Boolean(pending) || backfillOpen,
  });

  const updateSetting = async (patch: Partial<Settings>, field: string) => {
    setSettings(patch);
    try {
      await mailCommand('update_settings', { patch });
      setSavedField(field);
      refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    }
  };

  const saveModel = async (provider: string, model: string, contextWindow: number | undefined, consentHost: string) => {
    try {
      await mailCommand('triage_set_model', {
        provider,
        model,
        contextWindow,
        consentHost,
      });
      refresh();
      return true;
    } catch (error) {
      setModelError(error instanceof Error ? error.message : t('Something went wrong.'));
      return false;
    }
  };

  const requestModelChange = (nextProvider: string, nextModel: string, nextWindow?: number) => {
    setModelError(null);
    const view = configured.find((profile) => profile.kind === nextProvider);
    if (!view) {
      setModelError(t('Set up this provider first.'));
      return;
    }
    const host = providerHost(view);
    const storedConsent = configuredModel?.consentHost;
    const sameHost = Boolean(storedConsent && storedConsent.toLowerCase() === host.toLowerCase());
    if (sameHost) {
      void saveModel(nextProvider, nextModel, nextWindow, host).then((ok) => {
        if (ok) setSettings({ triageModel: { provider: nextProvider, model: nextModel, contextWindow: nextWindow, consentHost: host } });
      });
      return;
    }
    setPending({
      provider: nextProvider,
      model: nextModel,
      contextWindow: nextWindow,
      host,
      local: view.local || isLocalHost(host),
    });
    setConsentBackfill('3');
  };

  const chooseModel = async (value: string) => {
    setModelError(null);
    if (!value) {
      try {
        await mailCommand('triage_set_model', { provider: null });
        setSettings({ triageModel: null });
        refresh();
      } catch (error) {
        toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
      }
      return;
    }
    const [provider, model] = splitChoice(value);
    if (provider === providerKind && model === configuredModel?.model) return;
    const window = catalogs[configured.findIndex((profile) => profile.kind === provider)]?.data?.models.find((item) => item.id === model)?.contextWindow;
    requestModelChange(provider, model, window);
  };

  const confirmConsent = async () => {
    if (!pending) return;
    const ok = await saveModel(pending.provider, pending.model, pending.contextWindow, pending.host);
    if (!ok) return;
    setSettings({
      triageModel: {
        provider: pending.provider,
        model: pending.model,
        contextWindow: pending.contextWindow,
        consentHost: pending.host,
      },
    });
    if (consentBackfill === '3' || consentBackfill === '14') {
      try {
        await mailCommand('triage_backfill', { days: consentBackfill === '3' ? 3 : 14 });
      } catch {
        /* the model is saved; backfill can be retried later */
      }
    }
    setPending(null);
    refresh();
  };

  const runBackfill = async () => {
    if (backfillChoice !== 'new') {
      try {
        await mailCommand('triage_backfill', { days: backfillChoice === '3' ? 3 : 14 });
      } catch (error) {
        toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
      }
    }
    setBackfillOpen(false);
    refresh();
  };

  const clearAll = async () => {
    try {
      await mailCommand('triage_clear', { accountId: activeAccountId });
      setClearOpen(false);
      toast(t('Cleared all triage results'));
      refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    }
  };

  const off = !configuredModel || status?.state === 'off';
  const unavailable = status?.state === 'unavailable';
  const statusText = (() => {
    if (off) return t('Triage is off. Choose a model to turn it on.');
    if (unavailable) return t('Model unavailable');
    if (status?.paused && status.capReachedUntil) return t('Paused: daily limit reached');
    if (status?.paused) return t('Triage is paused');
    if (status && (status.running || status.queued > 0)) return t('Triaging… {count} left', { count: status.queued });
    if (status?.lastError) return status.lastError;
    return t('Up to date');
  })();
  const unavailableCopy = unavailable && status?.unavailableReason
    ? status.unavailableReason === 'provider-removed'
      ? t('The provider was removed.')
      : status.unavailableReason === 'signed-out'
        ? t('The provider is signed out.')
        : t('The chosen model is no longer available.')
    : null;

  const selectedProvider = providerView;
  const host = selectedProvider ? providerHost(selectedProvider) : null;

  return (
    <section className="space-y-4 rounded-xl border border-border-default-secondary p-4">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-content-ai-primary" aria-hidden="true" />
        <h2 className="text-sm font-medium">{t('AI triage')}</h2>
        {savedField ? <span className="ms-auto text-2xs text-content-positive-primary">{t('Saved')}</span> : null}
      </div>

      <div
        className={cn(
          'rounded-lg px-3 py-2 text-sm',
          unavailable
            ? 'bg-surface-negative-secondary/50 text-content-negative-primary'
            : off
              ? 'bg-surface-default-secondary text-content-default-secondary'
              : 'bg-surface-ai-secondary text-content-ai-primary',
        )}
      >
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1">{statusText}</span>
          {unavailable ? (
            <button type="button" onClick={() => navigate('/settings/ai')} className="text-xs font-medium underline">
              {t('Fix')}
            </button>
          ) : null}
        </div>
        {unavailableCopy ? <div className="mt-1 text-2xs">{unavailableCopy}</div> : null}
        {status?.lastError && !unavailable ? (
          <div className="mt-2 flex items-center gap-2 text-xs">
            <AlertCircle className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{status.lastError}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (!configuredModel) return;
                void saveModel(
                  configuredModel.provider,
                  configuredModel.model,
                  configuredModel.contextWindow,
                  configuredModel.consentHost,
                );
              }}
            >
              {t('Try again')}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="grid gap-1.5">
        <label className="text-sm" htmlFor="triage-model">{t('Triage model')}</label>
        <Combobox
          id="triage-model"
          label={t('Triage model')}
          value={configuredModel ? choiceValue(providerKind, configuredModel.model) : ''}
          options={modelChoices}
          onChange={(value) => void chooseModel(value)}
          custom={customChoices}
          loading={loadingModels}
          placeholder={t('None · Triage is off')}
          searchLabel={t('Search models')}
          emptyText={configured.length === 0 ? t('Set up a provider first.') : t('No models match.')}
          display={configuredModel ? undefined : t('None · Triage is off')}
        />
        {selectedProvider ? (
          <div className="flex items-center gap-1 text-2xs text-content-default-secondary">
            {selectedProvider.local ? <HardDrive className="size-3" /> : <Cloud className="size-3" />}
            <span>
              {selectedProvider.local ? t('Runs on this computer') : t('Sends to {host}', { host: host ?? '' })}
            </span>
            {modelsFailed ? <span>· {t('Type a model id if the catalog is unavailable.')}</span> : null}
          </div>
        ) : (
          <div className="text-2xs text-content-default-secondary">
            {t('Triage reads every new message in your Inbox and Sent Items. A small, fast model is enough, and a model that runs on this computer keeps your mail private.')}
          </div>
        )}
        {modelError ? <div className="text-xs text-content-negative-primary">{modelError}</div> : null}
        <button type="button" onClick={() => navigate('/settings/ai')} className="self-start text-2xs text-content-brand-primary hover:underline">
          {t('Set up another provider')}
        </button>
      </div>

      <div className={cn('space-y-4', off && 'pointer-events-none opacity-50')} aria-disabled={off}>
        <div className="grid grid-cols-[220px_1fr] items-start gap-4">
          <span className="pt-1 text-sm">{t('Summary language')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              label={t('Summary language')}
              value={settings.triageSummaryLanguage ?? 'ui'}
              disabled={off}
              onChange={(value) => void updateSetting({ triageSummaryLanguage: value as 'ui' | 'thread' }, 'language')}
              options={[
                { value: 'ui', label: t('Interface language') },
                { value: 'thread', label: t('Language of the conversation') },
              ]}
              className="w-64"
            />
            {savedField === 'language' ? <span className="text-2xs text-content-positive-primary">{t('Saved')}</span> : null}
            <span className="w-full text-2xs text-content-default-secondary">
              {t('Applies to labels, reasons and summaries. Short conversations get no summary.')}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-[220px_1fr] items-start gap-4">
          <span className="pt-1 text-sm">{t('Categories')}</span>
          <div>
            <SegmentedControl
              label={t('Categories')}
              disabled={off}
              value={settings.triageApplyCategories ?? 'suggest'}
              onChange={(value) => void updateSetting({ triageApplyCategories: value }, 'categories')}
              options={[
                { value: 'suggest', label: t('Apply described, ask for the rest') },
                { value: 'auto', label: t('Apply all automatically') },
              ]}
            />
            <p className="mt-1 text-2xs text-content-default-secondary">
              {t('Adds categories from your list to your mail on the server. It never removes anything.')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-[220px_1fr] items-center gap-4">
          <span className="text-sm">{t('Mark as overdue after')}</span>
          <div className="flex items-center gap-2">
            <NumberField
              min={1}
              max={30}
              disabled={off}
              value={settings.triageWaitingDays ?? 3}
              onChange={(value) => void updateSetting({ triageWaitingDays: value }, 'waiting')}
              label={t('Mark as overdue after')}
            />
            <span className="text-sm">{t('days')}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex-1">
            <div className="text-sm">{t('Show AI summary instead of preview in the list')}</div>
          </div>
          <Switch
            aria-label={t('Show AI summary instead of preview in the list')}
            disabled={off}
            checked={settings.triageRowSummary ?? false}
            onCheckedChange={(checked) => void updateSetting({ triageRowSummary: checked }, 'row')}
          />
        </div>

        <div className="flex items-center gap-4">
          <div className="flex-1 text-sm">{t('Show all labels in the list')}</div>
          <Switch
            aria-label={t('Show all labels in the list')}
            disabled={off}
            checked={settings.triageShowAllLabels ?? false}
            onCheckedChange={(checked) => void updateSetting({ triageShowAllLabels: checked }, 'labels')}
          />
        </div>

        <div className="grid grid-cols-[220px_1fr] items-start gap-4">
          <span className="pt-1 text-sm">{t('Daily limit')}</span>
          <div>
            <div className="flex items-center gap-2">
              <NumberField
                min={10}
                max={2000}
                step={10}
                disabled={off}
                value={settings.triageDailyCap ?? 300}
                onChange={(value) => void updateSetting({ triageDailyCap: value }, 'cap')}
                label={t('Daily limit')}
              />
              <span className="text-sm">{t('conversations')}</span>
              {savedField === 'cap' ? <span className="text-2xs text-content-positive-primary">{t('Saved')}</span> : null}
            </div>
            {status ? (
              <div className="mt-1 text-2xs text-content-default-secondary">
                {t('Today: {calls} conversations · about {tokens} tokens', {
                  calls: number(status.today.calls),
                  tokens: number(Math.round((status.today.inputTokens + status.today.outputTokens) / 1000)),
                })}
                {status.capReachedUntil ? ` · ${t('Resets {time}', { time: time(status.capReachedUntil) })}` : ''}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex-1 text-sm">{t('Pause triage')}</div>
          <Switch
            aria-label={t('Pause triage')}
            disabled={off}
            checked={settings.triagePaused ?? false}
            onCheckedChange={(checked) => void updateSetting({ triagePaused: checked }, 'paused')}
          />
        </div>
      </div>

      <ButtonRow className="border-t border-border-default-secondary pt-3">
        <Button variant="secondary" size="sm" disabled={off} onClick={() => { setBackfillChoice('3'); setBackfillOpen(true); }}>
          {t('Triage recent mail…')}
        </Button>
        <Button variant="secondary" size="sm" disabled={off} onClick={() => { setBackfillChoice('3'); setBackfillOpen(true); }}>
          {t('Re-run on recent mail…')}
        </Button>
        <Button variant="destructive" size="sm" onClick={() => setClearOpen(true)}>
          {t('Clear all triage results')}
        </Button>
      </ButtonRow>

      <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <DialogContent width={480} className="rounded-sheet">
          <DialogHeader title={t('Turn on AI triage?')} onClose={() => setPending(null)} closeLabel={t('Close')} />
          {pending ? (
            <div className="space-y-3 px-6 py-4 text-sm">
              <p>
                {t('Each new message in your Inbox and Sent Items, together with the rest of its conversation, will be sent to {host} (model {model}) to be labeled and, when a conversation is long, summarized.', {
                  host: pending.host,
                  model: pending.model,
                })}
              </p>
              <div className="flex items-center gap-2 text-xs text-content-default-secondary">
                {pending.local ? <HardDrive className="size-3.5" /> : <Cloud className="size-3.5" />}
                <span>{pending.local ? t('Runs on this computer') : t('Leaves this computer')}</span>
              </div>
              <p className="text-xs text-content-default-secondary">
                {t('Secrets and passwords are hidden by a best-effort filter. Other data is sent unchanged.')}
              </p>
              <fieldset className="space-y-2 rounded-lg border border-border-default-secondary p-3">
                <legend className="px-1 text-xs font-medium">{t('Also triage recent mail?')}</legend>
                <RadioGroup value={consentBackfill} onValueChange={(value) => setConsentBackfill(value as BackfillChoice)} aria-label={t('Also triage recent mail?')}>
                  {backfillChoices(t, number, estimate3.data?.conversations, estimate14.data?.conversations).map((option) => (
                    <RadioItem key={option.value} value={option.value}>{option.label}</RadioItem>
                  ))}
                </RadioGroup>
                <p className="text-2xs text-content-default-secondary">
                  {t('One model call per conversation. Your provider decides the cost.')}
                </p>
              </fieldset>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPending(null)}>{t('Cancel')}</Button>
            <Button variant="primary" onClick={() => void confirmConsent()}>{t('Turn on triage')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={backfillOpen} onOpenChange={setBackfillOpen}>
        <DialogContent width={480}>
          <DialogHeader title={t('Triage recent mail')} onClose={() => setBackfillOpen(false)} closeLabel={t('Close')} />
          <div className="space-y-2 px-6 py-4 text-sm">
            <RadioGroup value={backfillChoice} onValueChange={(value) => setBackfillChoice(value as BackfillChoice)} aria-label={t('Triage recent mail')}>
              {backfillChoices(t, number, estimate3.data?.conversations, estimate14.data?.conversations).map((option) => (
                <RadioItem key={option.value} value={option.value}>{option.label}</RadioItem>
              ))}
            </RadioGroup>
            <p className="text-2xs text-content-default-secondary">{t('One model call per conversation. Your provider decides the cost.')}</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBackfillOpen(false)}>{t('Cancel')}</Button>
            <Button variant="primary" onClick={() => void runBackfill()}>{t('Start triage')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent width={420}>
          <DialogHeader title={t('Clear all triage results')} onClose={() => setClearOpen(false)} closeLabel={t('Close')} />
          <div className="px-6 py-4 text-sm">
            {t('Clears every stored label, summary and suggestion for this account. The queue is cleared too.')}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setClearOpen(false)}>{t('Cancel')}</Button>
            <Button variant="destructive" onClick={() => void clearAll()}>{t('Clear all triage results')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
