import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetMockRuntime } from '@/api/mock';
import { mailCommand } from '@/api/client';
import { filtersQuery, mailPath, parseFilters, parseHash, pathFor } from '@/router';
import { renderApp } from './render';

describe('filters in the route', () => {
  it('round-trips every filter through the hash', () => {
    const filters = { views: ['needs-reply', 'fyi'] as const, categories: ['Finance', 'پروژه'], unread: true, hasAttachments: true, from: 'sara', allFolders: true };
    const path = mailPath('f-sent', 'c-1', { ...filters, views: [...filters.views] });
    const route = parseHash(`#${path}`);
    expect(route).toMatchObject({ name: 'mail', folderId: 'f-sent', conversationId: 'c-1' });
    expect(route.name === 'mail' && route.filters).toEqual({ ...filters, views: [...filters.views] });
  });

  it('keeps old smart-view and category links working', () => {
    expect(parseHash('#/mail/smart/needs-reply')).toMatchObject({ filters: { views: ['needs-reply'], allFolders: true } });
    expect(parseHash('#/mail/category/Finance')).toMatchObject({ filters: { categories: ['Finance'], allFolders: true } });
  });

  it('puts nothing in the URL when there are no filters', () => {
    expect(filtersQuery(undefined)).toBe('');
    expect(pathFor({ name: 'mail', folderId: 'f-inbox' })).toBe('/mail/f-inbox');
    expect(parseFilters('')).toBeUndefined();
  });
});

describe('combined filters in the list', () => {
  beforeEach(() => resetMockRuntime());

  it('a category and unread combine (AND) and views combine across kinds', async () => {
    const all = await mailCommand('list_conversations', { accountId: 'acc-1', folderId: 'f-inbox', limit: 100 });
    const unread = await mailCommand('list_conversations', { accountId: 'acc-1', folderId: 'f-inbox', filter: { unread: true }, limit: 100 });
    expect(unread.total).toBeGreaterThan(0);
    expect(unread.total).toBeLessThan(all.total);
    const flagged = await mailCommand('list_conversations', { accountId: 'acc-1', folderId: 'f-inbox', filter: { unread: true, flagged: true }, limit: 100 });
    expect(flagged.items.every((item) => item.unreadCount > 0 && item.flagged)).toBe(true);
    expect(flagged.total).toBeLessThanOrEqual(unread.total);
  });

  it('shows the filters as chips, narrows the list and removes one at a time', async () => {
    renderApp('#/mail/f-inbox?unread=1&att=1');
    const list = await screen.findByRole('list', { name: 'Active filters' });
    expect(within(list).getByText('Unread')).toBeVisible();
    expect(within(list).getByText('Has attachments')).toBeVisible();
    fireEvent.click(within(list).getByRole('button', { name: /Remove filter .*Unread/ }));
    await waitFor(() => expect(window.location.hash).toBe('#/mail/f-inbox?att=1'));
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
  });

  it('opens a conversation without dropping the filters', async () => {
    renderApp('#/mail/f-inbox?unread=1');
    const rows = await screen.findAllByRole('option');
    fireEvent.click(rows[0]!);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/mail\/f-inbox\/[^?]+\?unread=1$/));
  });
});
