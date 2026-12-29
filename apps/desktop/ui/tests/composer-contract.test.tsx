import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsProvider } from '@/app/settings-context';
import { I18nProvider } from '@/i18n/i18n';
import { AppProvider } from '@/app/app-context';
import { ActionProvider } from '@/app/actions';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Composer } from '@/components/composer/composer';
import { mockDispatch, resetMockRuntime } from '@/api/mock';
import type { ComposerDraft } from '@/api/types';

/**
 * The UI-to-runtime contract: the exact `request` objects the composer hands
 * to the native `mail_command` IPC. The fixtures are the same files the Rust
 * runtime parses in `crates/app-runtime` (composer.rs and lib.rs tests), so a
 * field the UI adds that the runtime's strict parser rejects fails on both
 * sides, offline.
 */
const sent: Array<Record<string, unknown>> = [];
const autosavedDraftId = 'draft-1';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: { request?: Record<string, unknown> }) => {
    if (command !== 'mail_command' || !args?.request) throw new Error(`unexpected command ${command}`);
    const request = args.request;
    if (request.op === 'send_message' || request.op === 'save_draft') {
      sent.push(JSON.parse(JSON.stringify(request)));
      return request.op === 'send_message'
        ? { status: 'confirmed', messageId: 'sent-1', undoSeconds: 0 }
        : { status: 'confirmed', draftId: autosavedDraftId, savedAt: new Date().toISOString() };
    }
    return mockDispatch(request as never);
  }),
}));

function fixture(name: string): ComposerDraft {
  const path = resolve(__dirname, '../../../../crates/app-runtime/tests/fixtures/ui-contract', name);
  return JSON.parse(readFileSync(path, 'utf8'));
}

const BLANK: ComposerDraft = { accountId: 'acc-1', to: [], cc: [], bcc: [], subject: '', body: '', attachments: [], kind: 'new' };

function mount(initial: ComposerDraft = BLANK) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <I18nProvider>
          <TooltipProvider delayDuration={0}>
            <ActionProvider>
              <AppProvider>
                <Composer initial={initial} onClose={() => {}} />
              </AppProvider>
            </ActionProvider>
          </TooltipProvider>
        </I18nProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
}

async function pressSend(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Send' }));
  const anyway = await screen.findByRole('button', { name: 'Send anyway' }, { timeout: 1500 }).catch(() => null);
  if (anyway) await user.click(anyway);
  await waitFor(() => expect(sent.some((request) => request.op === 'send_message')).toBe(true), { timeout: 10000 });
  return sent.filter((request) => request.op === 'send_message').at(-1)!;
}

function sendFixture(name: string): ComposerDraft {
  const expected = fixture(name);
  // Slow runs can cross the autosave delay while filling out the composer.
  // Once a save has completed, sending must reuse that draft rather than leave a copy.
  if (sent.some((request) => request.op === 'save_draft')) expected.id = autosavedDraftId;
  return expected;
}

describe('composer to runtime contract', () => {
  beforeEach(() => {
    sent.length = 0;
    resetMockRuntime();
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    window.history.replaceState(null, '', '/?mock=0');
  });

  it('sends a plain message with the exact fields the runtime parses', async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByPlaceholderText('Type a name or address'), 'recipient.one@example.test{Enter}');
    await user.type(screen.getByLabelText('Subject'), 'Contract plain send');
    await user.type(screen.getByPlaceholderText('Write your message…'), 'Plain body with a link https://example.test/x');
    const request = await pressSend(user);
    expect(request).toEqual({ op: 'send_message', draft: sendFixture('send-plain.json') });
  });

  it('sends Cc, Bcc and a Persian body', async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByPlaceholderText('Type a name or address'), 'recipient.one@example.test{Enter}');
    await user.click(screen.getByRole('button', { name: 'Add Cc' }));
    await user.type(document.getElementById('composer-cc')!, 'recipient.two@example.test{Enter}');
    await user.click(screen.getByRole('button', { name: 'Add Bcc' }));
    await user.type(document.getElementById('composer-bcc')!, 'recipient.three@example.test{Enter}');
    await user.type(screen.getByLabelText('Subject'), 'Contract cc and bcc send');
    await user.type(screen.getByPlaceholderText('Write your message…'), 'سلام، body');
    const request = await pressSend(user);
    expect(request).toEqual({ op: 'send_message', draft: sendFixture('send-cc-bcc.json') });
  });

  it('sends an attachment with its bytes as the runtime must accept (CS-07)', async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByPlaceholderText('Type a name or address'), 'recipient.one@example.test{Enter}');
    await user.type(screen.getByLabelText('Subject'), 'Contract attachment send');
    await user.type(screen.getByPlaceholderText('Write your message…'), 'Body');
    await user.upload(screen.getByLabelText('Add attachment'), new File(['hello'], 'note.txt', { type: 'text/plain' }));
    // The file bytes are read asynchronously; the tile must be present
    // before Send, or the send would race an empty attachment list.
    await waitFor(() => expect(screen.getByRole('button', { name: 'note.txt' })).toBeVisible());
    const request = await pressSend(user);
    const draft = request.draft as ComposerDraft;
    const expected = sendFixture('send-with-attachment.json');
    expect({ ...draft, attachments: draft.attachments.map((item) => ({ ...item, id: 'att-new-ID' })) }).toEqual(expected);
  });
});
