import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { AppProvider } from '@/app/app-context';
import { SettingsProvider } from '@/app/settings-context';
import { TriageSettingsCard } from '@/components/settings/triage-settings-card';
import { I18nProvider } from '@/i18n/i18n';
import { TooltipProvider } from '@/components/ui/tooltip';

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <I18nProvider>
          <TooltipProvider>
            <AppProvider>
              <TriageSettingsCard />
            </AppProvider>
          </TooltipProvider>
        </I18nProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
}

describe('triage model field', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
    void mailCommand('triage_set_model', { provider: null });
  });

  it('is one model field, with no provider field and nothing native', async () => {
    renderCard();
    expect(await screen.findByRole('combobox', { name: 'Triage model' })).toBeVisible();
    expect(screen.queryByLabelText('Triage provider')).toBeNull();
    expect(document.querySelector('select, datalist, input[type="number"], input[type="radio"]')).toBeNull();
    expect((screen.getByRole('combobox', { name: 'Triage model' }) as HTMLInputElement).value).toContain('None · Triage is off');
    expect(screen.getByText('Triage is off. Choose a model to turn it on.')).toBeVisible();
  });

  it('lists models from every connected provider and turns triage on when one is chosen', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('combobox', { name: 'Triage model' }));
    expect(await screen.findByRole('option', { name: /Claude Sonnet 4/ })).toBeVisible();
    expect(screen.getByRole('option', { name: /None · Triage is off/ })).toBeVisible();
    fireEvent.click(screen.getByRole('option', { name: /GPT-4o mini/ }));

    // The first time for a host, consent names the host and model.
    expect(await screen.findByText(/openrouter\.ai.*\(model .*openai\/gpt-4o-mini/)).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: 'Only new mail' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on triage' }));

    await waitFor(async () => {
      const status = await mailCommand('triage_status', {});
      expect(status.state).not.toBe('off');
    });
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'Triage model' }) as HTMLInputElement).value).toContain('GPT-4o mini'));
  });

  it('turns triage off when None is chosen', async () => {
    await mailCommand('triage_set_model', { provider: 'openrouter', model: 'openai/gpt-4o-mini', consentHost: 'openrouter.ai' });
    renderCard();
    const field = await screen.findByRole('combobox', { name: 'Triage model' });
    await waitFor(() => expect((field as HTMLInputElement).value).not.toMatch(/None/));
    fireEvent.click(field);
    fireEvent.click(await screen.findByRole('option', { name: /None · Triage is off/ }));
    await waitFor(async () => expect((await mailCommand('triage_status', {})).state).toBe('off'));
  });

  it('offers a typed model id on each provider when the catalog lacks it', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('combobox', { name: 'Triage model' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Triage model' }), { target: { value: 'my-private-model' } });
    expect(await screen.findByRole('option', { name: /Use .*my-private-model.* on .*OpenRouter/ })).toBeVisible();
  });

  it('keeps the three action buttons whole on a narrow row', async () => {
    renderCard();
    const buttons = await screen.findAllByRole('button', { name: /Triage recent mail|Re-run on recent mail|Clear all triage results/ });
    expect(buttons.length).toBe(3);
    for (const button of buttons) expect(button.className).toContain('whitespace-nowrap');
    expect(buttons[0]!.parentElement!.className).toContain('flex-wrap');
  });

  it('sets the daily limit with the number field, clamped to its range', async () => {
    await mailCommand('triage_set_model', { provider: 'openrouter', model: 'openai/gpt-4o-mini', consentHost: 'openrouter.ai' });
    renderCard();
    const field = await screen.findByRole('textbox', { name: 'Daily limit' });
    await waitFor(() => expect(field).toBeEnabled());
    fireEvent.change(field, { target: { value: '99999' } });
    fireEvent.blur(field);
    await waitFor(() => expect(field).toHaveValue('2000'));
  });
});
