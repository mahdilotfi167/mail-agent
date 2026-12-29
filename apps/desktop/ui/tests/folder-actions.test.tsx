import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as client from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { folders } from '@/api/mock-data';
import { placeActions, placeOf } from '@/components/mail/use-mail-moves';
import { renderApp } from './render';

describe('actions that depend on the folder', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
    vi.restoreAllMocks();
  });

  const calls = (spy: { mock: { calls: unknown[][] } }, op: string) => spy.mock.calls.filter(([name]) => name === op).map(([, input]) => input);
  const firstRow = async () => (await within(await screen.findByRole('region', { name: 'Messages' })).findAllByRole('option'))[0]!;

  it('treats folders under Deleted Items as deleted', () => {
    const nested = [...folders, { ...folders.find((folder) => folder.id === 'f-team')!, id: 'f-old', parentId: 'f-deleted' }];
    expect(placeOf(nested, 'f-old')).toBe('deleted');
    expect(placeOf(nested, 'f-junk')).toBe('junk');
    expect(placeOf(nested, 'f-team')).toBe('other');
    expect(placeActions('archive')).toMatchObject({ archive: false, restoreLabel: 'Move to Inbox', deleteLabel: 'Delete' });
    expect(placeActions('other').restoreLabel).toBeNull();
  });

  it('restores from Deleted Items, and deletes for good only after a confirmation', async () => {
    const command = vi.spyOn(client, 'mailCommand');
    renderApp('#/mail/f-inbox');
    await userEvent.click(within(await firstRow()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(command, 'delete_messages')).toHaveLength(1));

    window.location.hash = '#/mail/f-deleted';
    await screen.findByRole('heading', { name: 'Deleted' });
    const row = await firstRow();
    expect(within(row).queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls(command, 'delete_messages_permanently')).toHaveLength(0);

    await userEvent.click(within(await firstRow()).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(calls(command, 'restore_messages')).toHaveLength(1));
    expect(calls(command, 'restore_messages')[0]).toMatchObject({ folderId: 'f-deleted' });
  });

  it('confirms Shift+Delete from the Inbox', async () => {
    const command = vi.spyOn(client, 'mailCommand');
    renderApp('#/mail/f-inbox');
    await userEvent.click(await firstRow());
    await userEvent.keyboard('{Shift>}{Delete}{/Shift}');
    const dialog = await screen.findByRole('dialog');
    expect(calls(command, 'delete_messages')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(calls(command, 'delete_messages_permanently')).toHaveLength(1));
    expect(calls(command, 'delete_messages_permanently')[0]).toMatchObject({ confirmed: true });
  });

  it('empties Deleted Items after a confirmation', async () => {
    const command = vi.spyOn(client, 'mailCommand');
    renderApp('#/mail/f-inbox');
    await userEvent.click(within(await firstRow()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(command, 'delete_messages')).toHaveLength(1));
    await userEvent.pointer({ keys: '[MouseRight]', target: await screen.findByRole('treeitem', { name: /Deleted/ }) });
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Empty folder' }));
    const dialog = await screen.findByRole('dialog');
    expect(calls(command, 'empty_folder')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Empty folder' }));
    await waitFor(() => expect(calls(command, 'empty_folder')).toHaveLength(1));
  });

  it('offers Empty folder above the list of Deleted Items only', async () => {
    renderApp('#/mail/f-inbox');
    await firstRow();
    expect(screen.queryByRole('button', { name: 'Empty folder' })).not.toBeInTheDocument();
    window.location.hash = '#/mail/f-deleted';
    await userEvent.click(await screen.findByRole('button', { name: 'Empty folder' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Subfolders are kept');
  });
});
