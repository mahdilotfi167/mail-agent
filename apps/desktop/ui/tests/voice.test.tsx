import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMockRuntime } from '@/api/mock';
import { resetMockVoice, voiceApi } from '@/api/voice';
import { AppProvider } from '@/app/app-context';
import { SettingsProvider } from '@/app/settings-context';
import { AgentPanel } from '@/components/ai/agent-panel';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n/i18n';
import { liveTurns } from '@/lib/agent-live';
import { requestVoiceToggle, resetVoiceModels } from '@/lib/voice';

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <I18nProvider>
          <TooltipProvider delayDuration={0}>
            <AppProvider>
              <AgentPanel width={420} />
            </AppProvider>
          </TooltipProvider>
        </I18nProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
}

const composer = () => screen.findByPlaceholderText('Ask about your mail…', {}, { timeout: 20000 });

async function installEnglish() {
  await voiceApi.install('en');
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '#/mail/f-inbox';
  resetMockRuntime();
  resetMockVoice();
  resetVoiceModels();
  liveTurns.reset();
});
afterEach(() => resetMockVoice());

describe('voice input', () => {
  it('downloads nothing until asked, then dictates', async () => {
    const user = userEvent.setup();
    mount();
    await composer();
    await user.click(screen.getByRole('button', { name: 'Dictate' }));
    const download = await screen.findByRole('button', { name: /^Download / });
    expect((await voiceApi.status()).downloading).toBeNull();
    await user.click(download);
    expect(await screen.findByRole('progressbar')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Start speaking' }, { timeout: 5000 }));
    const done = screen.getByRole('button', { name: 'Finish dictating' });
    await waitFor(() => expect(done).toBeEnabled());
    await user.click(done);
    expect(await composer()).toHaveValue('Summarize my unread mail.');
  });

  it('adds to what was typed, and Escape discards', async () => {
    const user = userEvent.setup();
    await installEnglish();
    mount();
    await user.type(await composer(), 'Please');
    await user.click(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish dictating' })).toHaveFocus());
    await user.keyboard('{Escape}');
    expect(await composer()).toHaveValue('Please');
    await user.click(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish dictating' })).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(await composer()).toHaveValue('Please Summarize my unread mail.');
  });

  it('starts and stops from the shortcut, without restarting', async () => {
    await installEnglish();
    mount();
    await composer();
    act(() => requestVoiceToggle());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish dictating' })).toBeEnabled());
    act(() => requestVoiceToggle());
    expect(await composer()).toHaveValue('Summarize my unread mail.');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByRole('button', { name: 'Finish dictating' })).not.toBeInTheDocument();
  });

  it('can send as soon as the user finishes', async () => {
    const user = userEvent.setup();
    localStorage.setItem('mailagent:settings:v1', JSON.stringify({ voiceAutoSend: true }));
    await installEnglish();
    const { container } = mount();
    await composer();
    await user.click(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish dictating' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Finish dictating' }));
    expect(await within(container).findByText('Summarize my unread mail.', {}, { timeout: 5000 })).toBeVisible();
    expect(await composer()).toHaveValue('');
  });

  it('keeps the language choice out of the message box', async () => {
    await installEnglish();
    await voiceApi.install('fa');
    mount();
    await composer();
    await screen.findByRole('button', { name: 'Dictate' });
    expect(screen.queryByRole('combobox', { name: 'Voice language' })).not.toBeInTheDocument();
  });

  it('grows the message box with wrapped text', async () => {
    const height = vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockReturnValue(72);
    mount();
    await userEvent.type(await composer(), 'one long line');
    expect(await composer()).toHaveStyle({ height: '72px' });
    height.mockRestore();
  });

  it('has no microphone when turned off', async () => {
    localStorage.setItem('mailagent:settings:v1', JSON.stringify({ voiceButton: false }));
    mount();
    await composer();
    expect(screen.queryByRole('button', { name: 'Dictate' })).not.toBeInTheDocument();
  });
});
