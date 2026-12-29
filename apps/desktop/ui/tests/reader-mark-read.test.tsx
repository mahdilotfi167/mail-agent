import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, MailMessage, Settings } from '@/api/types';
import { SettingsProvider } from '@/app/settings-context';
import { I18nProvider } from '@/i18n/i18n';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Reader } from '@/components/mail/reader';

const mailCommand = vi.fn();
vi.mock('@/api/client', () => ({ mailCommand: (...args: unknown[]) => mailCommand(...args) }));
vi.mock('@/app/app-context', () => ({
  useApp: () => ({ activeAccountId: 'acct', accounts: [], categories: [], folders: [], toast: vi.fn() }),
}));
vi.mock('@/app/actions', () => ({ useAction: () => {}, useRunAction: () => () => {} }));

const unread = new Map<string, boolean>();

function conversation(id: string) {
  const isUnread = unread.get(id) ?? false;
  const message: MailMessage = {
    id: `${id}-m`, conversationId: id, accountId: 'acct', folderId: 'inbox',
    from: { name: 'Example Sender', email: 'sender@example.test' }, to: [], cc: [], bcc: [], replyTo: [],
    subject: id, preview: 'Body', receivedAt: '2026-01-02T08:00:00Z', unread: isUnread, flagged: false,
    categories: [], importance: 'normal', body: { mode: 'paper', text: 'Body' },
    content: { text: 'Body', split: 'none', quoted: [] }, isMe: false, attachments: [],
    externalSender: false, remoteContent: false,
  };
  const summary: ConversationSummary = {
    id, accountId: 'acct', folderId: 'inbox', participants: [], subject: id, preview: '',
    receivedAt: message.receivedAt, unreadCount: isUnread ? 1 : 0, messageCount: 1,
    hasAttachments: false, flagged: false, categories: [], importance: 'normal',
  };
  return { summary, messages: [message] };
}

function mount(markRead: Settings['markRead'], conversationId = 'one') {
  localStorage.setItem('mailagent:settings:v1', JSON.stringify({ markRead }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (id: string) => (
    <QueryClientProvider client={client}>
      <SettingsProvider><I18nProvider><TooltipProvider>
        <Reader conversationId={id} folderId="inbox" />
      </TooltipProvider></I18nProvider></SettingsProvider>
    </QueryClientProvider>
  );
  const view = render(tree(conversationId));
  return { ...view, open: (id: string) => view.rerender(tree(id)) };
}

const marks = () => mailCommand.mock.calls.filter(([op]) => op === 'mark_read');
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('reader marks an opened message as read', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    localStorage.clear();
    unread.clear();
    unread.set('one', true);
    unread.set('two', true);
    mailCommand.mockReset();
    mailCommand.mockImplementation(async (op: string, input: { ids?: string[] }) => {
      if (op === 'get_conversation') return conversation((input as unknown as { conversationId: string }).conversationId);
      if (op === 'mark_read') for (const id of input.ids ?? []) unread.set(id, false);
      return { updated: 1 };
    });
  });
  afterEach(() => vi.useRealTimers());

  it('marks it read two seconds after it was opened by default', async () => {
    mount('after');
    await advance(100);
    expect(screen.getByRole('region', { name: 'one' })).toBeInTheDocument();
    await advance(1_500);
    expect(marks()).toEqual([]);
    await advance(600);
    expect(marks()).toEqual([['mark_read', { accountId: 'acct', folderId: 'inbox', ids: ['one'] }]]);
  });

  it('keeps a message unread when you move on before the delay', async () => {
    const view = mount('after');
    await advance(1_000);
    view.open('two');
    await advance(1_500);
    expect(marks()).toEqual([]);
    await advance(600);
    expect(marks()).toEqual([['mark_read', { accountId: 'acct', folderId: 'inbox', ids: ['two'] }]]);
  });

  it('marks it at once in immediate mode', async () => {
    mount('immediate');
    await advance(100);
    expect(marks()).toEqual([['mark_read', { accountId: 'acct', folderId: 'inbox', ids: ['one'] }]]);
  });

  it('never marks it in never mode', async () => {
    mount('never');
    await advance(10_000);
    expect(marks()).toEqual([]);
  });

  it('does not mark a message that is already read', async () => {
    unread.set('one', false);
    mount('immediate');
    await advance(5_000);
    expect(marks()).toEqual([]);
  });

  it('marks it once, and does not undo a later "mark unread" while it is open', async () => {
    mount('after');
    await advance(2_500);
    expect(marks()).toHaveLength(1);
    unread.set('one', true);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await advance(5_000);
    expect(marks()).toHaveLength(1);
  });
});
