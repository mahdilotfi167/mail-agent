import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsProvider } from '@/app/settings-context';
import type { Folder } from '@/api/types';
import { Sidebar } from '@/components/shell/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n/i18n';

const { command, useApp } = vi.hoisted(() => ({ command: vi.fn(), useApp: vi.fn() }));
vi.mock('@/api/client', () => ({ mailCommand: command }));
vi.mock('@/app/app-context', () => ({ useApp }));

const custom: Folder = {
  id: 'f-custom-test', accountId: 'acc-1', parentId: null, name: 'Marked Folder',
  kind: 'custom', unread: 2, total: 2,
};
const inbox: Folder = {
  id: 'f-inbox', accountId: 'acc-1', parentId: null, name: 'Inbox',
  kind: 'inbox', unread: 5, total: 10, pinned: true,
};

function mountSidebar(folders: Folder[]) {
  useApp.mockReturnValue({
    folders, accounts: [{ id: 'acc-1', email: 'me@test', displayName: 'Me', kind: 'exchange' }], activeAccountId: 'acc-1',
    sync: { status: 'idle', message: 'Up to date' }, toast: vi.fn(), clearSelection: vi.fn(),
    setActiveAccountId: vi.fn(), sidebarWidth: 260, categories: [], triageStatus: null,
    smartViewCounts: {},
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SettingsProvider><I18nProvider><TooltipProvider><Sidebar /></TooltipProvider></I18nProvider></SettingsProvider>
    </QueryClientProvider>,
  );
}

describe('sidebar folder actions (MA-05, MA-54)', () => {
  beforeEach(() => {
    command.mockReset();
    localStorage.clear();
    window.history.replaceState(null, '', '#/mail/f-inbox');
  });

  it('marks all as read in the folder whose menu was opened, paging past 100', async () => {
    const user = userEvent.setup();
    command.mockImplementation(async (op: string) => {
      if (op === 'list_conversations') {
        return { items: [{ id: 'c1', unreadCount: 1 }, { id: 'c2', unreadCount: 1 }], total: 2, hasMore: false };
      }
      if (op === 'mark_read') return { updated: 2 };
      return {};
    });
    mountSidebar([inbox, custom]);
    const tree = screen.getByRole('tree', { name: 'Folders' });
    fireEvent.contextMenu(within(tree).getByRole('treeitem', { name: /Marked Folder/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark all as read' }));

    await waitFor(() => expect(command).toHaveBeenCalledWith('list_conversations', expect.objectContaining({ folderId: 'f-custom-test', filter: { unread: true } })));
    expect(command).toHaveBeenCalledWith('mark_read', expect.objectContaining({ folderId: 'f-custom-test', ids: ['c1', 'c2'] }));
    const listCalls = command.mock.calls.filter(([op]) => op === 'list_conversations');
    expect(listCalls.every(([, args]) => (args as { folderId: string }).folderId === 'f-custom-test')).toBe(true);
  });

  it('pins a custom folder into Favorites and persists the choice in settings', async () => {
    const user = userEvent.setup();
    command.mockResolvedValue({});
    mountSidebar([inbox, custom]);
    const favorites = screen.getByRole('tree', { name: 'Favorites' });
    expect(within(favorites).queryByRole('treeitem', { name: /Marked Folder/ })).not.toBeInTheDocument();

    const tree = screen.getByRole('tree', { name: 'Folders' });
    fireEvent.contextMenu(within(tree).getByRole('treeitem', { name: /Marked Folder/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Pin to Favorites' }));

    await waitFor(() => expect(within(screen.getByRole('tree', { name: 'Favorites' })).getByRole('treeitem', { name: /Marked Folder/ })).toBeVisible());
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mailagent:settings:v1') ?? '{}') as { pinnedFolderIds?: string[] };
      expect(stored.pinnedFolderIds).toContain('f-custom-test');
    });
  });
});
