import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsProvider } from '@/app/settings-context';
import { I18nProvider } from '@/i18n/i18n';
import { AppProvider } from '@/app/app-context';
import { ActionProvider } from '@/app/actions';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toasts } from '@/components/states/toasts';
import { Composer } from '@/components/composer/composer';
import { KeyboardController } from '@/components/shell/keyboard-controller';
import { mockDispatch, resetMockRuntime } from '@/api/mock';
import type { ComposerDraft } from '@/api/types';

/**
 * CS-24 / CS-47 (e2e run e2e-20261216-cs04): Discard must delete the
 * autosaved server draft, and Escape inside a recipient field must close
 * suggestions only — not escalate into a composer dismiss. The Tauri invoke
 * is recorded so the test sees exactly which ops the composer issues.
 */
type Call = { op: string; draftId?: string; draft?: ComposerDraft };
const calls: Call[] = [];
let draftSeq = 0;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (_command: string, args?: { request?: Record<string, unknown> }) => {
    const request = args?.request as { op: string; draft?: ComposerDraft; draftId?: string } | undefined;
    if (!request) throw new Error('unexpected invoke');
    if (request.op === 'save_draft') {
      calls.push({ op: request.op, draft: structuredClone(request.draft) });
      draftSeq += 1;
      return { status: 'confirmed', draftId: request.draft?.id ?? `srv-draft-${draftSeq}`, savedAt: new Date().toISOString() };
    }
    if (request.op === 'delete_draft') {
      calls.push({ op: request.op, draftId: request.draftId });
      return { updated: 1 };
    }
    return mockDispatch(request as never);
  }),
}));

const BLANK: ComposerDraft = { accountId: 'acc-1', to: [], cc: [], bcc: [], subject: '', body: '', attachments: [], kind: 'new' };

function mount(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <I18nProvider>
          <TooltipProvider delayDuration={0}>
            <ActionProvider>
              <AppProvider>
                <KeyboardController />
                <Composer initial={BLANK} onClose={onClose} />
                <Toasts />
              </AppProvider>
            </ActionProvider>
          </TooltipProvider>
        </I18nProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
  return onClose;
}

describe('composer discard and Escape (CS-24, CS-47)', () => {
  beforeEach(() => {
    calls.length = 0;
    draftSeq = 0;
    resetMockRuntime();
    localStorage.clear();
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  });

  it('deletes the autosaved server draft on Discard', async () => {
    const user = userEvent.setup();
    const onClose = mount();
    const to = screen.getByPlaceholderText('Type a name or address');
    await user.type(to, 'mina@example.test{Enter}');
    await user.type(screen.getByLabelText('Subject'), 'Discard regression');
    await waitFor(() => expect(calls.some((call) => call.op === 'save_draft')).toBe(true), { timeout: 5000 });
    const savedId = calls.find((call) => call.op === 'save_draft')?.draft?.id;
    expect(savedId).toBeUndefined();

    const footerDiscard = screen.getAllByRole('button', { name: 'Discard' }).at(-1)!;
    await user.click(footerDiscard);
    const dialog = await screen.findByRole('dialog', { name: 'Keep draft?' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const deletes = calls.filter((call) => call.op === 'delete_draft');
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.draftId).toBeTruthy();
  });

  it('Escape in the recipient field closes suggestions without dismissing the composer', async () => {
    const user = userEvent.setup();
    const onClose = mount();
    const to = screen.getByPlaceholderText('Type a name or address');
    await user.type(to, 'min');
    await user.keyboard('{Escape}');
    expect(screen.getByPlaceholderText('Write your message…')).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Keep draft?' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
