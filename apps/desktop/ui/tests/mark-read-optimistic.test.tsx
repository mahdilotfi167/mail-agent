import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, GetConversationResponse, ListConversationsResponse } from '@/api/types';
import { useMessageActions } from '@/data/hooks';

const mailCommand = vi.fn();
vi.mock('@/api/client', () => ({ mailCommand: (...args: unknown[]) => mailCommand(...args) }));

function summary(id: string, unreadCount: number): ConversationSummary {
  return {
    id, accountId: 'acct', folderId: 'inbox', participants: [], subject: id, preview: '',
    receivedAt: '2026-01-02T08:00:00Z', unreadCount, messageCount: 1, hasAttachments: false,
    flagged: false, categories: [], importance: 'normal',
  };
}

const listKey = ['conversations', 'acct', 'inbox', '{}', 'infinite'];
const conversationKey = ['conversation', 'acct', 'one'];

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
  const page: ListConversationsResponse = { items: [summary('one', 1), summary('two', 1)], total: 2, hasMore: false };
  client.setQueryData(listKey, { pages: [page], pageParams: [0] });
  client.setQueryData<GetConversationResponse>(conversationKey, {
    summary: summary('one', 1),
    messages: [{ id: 'one-m', unread: true } as GetConversationResponse['messages'][number]],
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useMessageActions(), { wrapper });
  const unreadOf = (id: string) =>
    (client.getQueryData(listKey) as { pages: ListConversationsResponse[] }).pages[0]!.items.find((item) => item.id === id)!.unreadCount;
  const openUnread = () => (client.getQueryData(conversationKey) as GetConversationResponse).messages[0]!.unread;
  return { client, result, unreadOf, openUnread };
}

describe('marking read updates the screen before the request returns', () => {
  beforeEach(() => { mailCommand.mockReset(); });

  it('clears the badge in the list and in the open conversation while the request is pending', async () => {
    let finish: (value: unknown) => void = () => {};
    mailCommand.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { result, unreadOf, openUnread } = setup();

    act(() => { result.current.markRead.mutate({ accountId: 'acct', ids: ['one'], read: true }); });
    await waitFor(() => expect(unreadOf('one')).toBe(0));
    expect(openUnread()).toBe(false);
    expect(unreadOf('two')).toBe(1);
    expect(result.current.markRead.isPending).toBe(true);
    finish({ updated: 1 });
  });

  it('puts the badge back when the request fails', async () => {
    mailCommand.mockRejectedValue(new Error('Exchange rejected the change'));
    const { result, unreadOf, openUnread } = setup();

    await act(async () => {
      await result.current.markRead.mutateAsync({ accountId: 'acct', ids: ['one'], read: true }).catch(() => undefined);
    });
    expect(unreadOf('one')).toBe(1);
    expect(openUnread()).toBe(true);
  });

  it('shows a message marked unread as unread at once', async () => {
    mailCommand.mockImplementation(() => new Promise(() => {}));
    const { client, result, unreadOf } = setup();
    client.setQueryData(listKey, { pages: [{ items: [summary('one', 0)], total: 1, hasMore: false }], pageParams: [0] });

    act(() => { result.current.markRead.mutate({ accountId: 'acct', ids: ['one'], read: false }); });
    await waitFor(() => expect(unreadOf('one')).toBe(1));
  });
});
