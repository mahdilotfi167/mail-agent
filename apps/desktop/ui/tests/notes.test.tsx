import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as client from '@/api/client';
import { Diff, lineDiff } from '@/components/notes/note-diff';
import { I18nProvider } from '@/i18n/i18n';
import { SettingsProvider } from '@/app/settings-context';
import { render } from '@testing-library/react';
import { mailCommand } from '@/api/client';
import { renderApp } from './render';

const warning = /The assistant keeps its notes itself/;

describe('notes', () => {
  it('are listed in settings and edited by hand only past a warning', async () => {
    renderApp('#/settings/agent');
    await userEvent.click(await screen.findByRole('button', { name: 'Open: Memory' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(warning)).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Edit by hand' }));
    expect(within(dialog).getByText(warning)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Note text' }), 'Works in Tehran');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Works in Tehran')).toBeInTheDocument();
  });

  it('show on the person they are attached to', async () => {
    const boot = await mailCommand('bootstrap', {});
    const accountId = boot.accounts[0]!.id;
    const { people } = await mailCommand('list_people', {});
    const email = people[0]!.email;
    await mailCommand('save_note', { accountId, key: email, content: 'Prefers Persian' });
    renderApp(`#/people/${encodeURIComponent(email)}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Note' }));
    expect(within(await screen.findByRole('dialog')).getByText('Prefers Persian')).toBeInTheDocument();
  });
});

describe('a suggestion from an edited draft', () => {
  const suggestion = {
    id: 'd-1', subject: 'RE: Plan', written: 'Dear Sara,\nFine.', sent: 'Fine.',
    changes: [{ key: 'composer', old: null, new: 'No greeting', reason: 'You removed it' }],
  };

  it('waits as a card, shows the edit and saves the accepted rule', async () => {
    const real = client.mailCommand;
    let waiting = [suggestion];
    const decided: unknown[] = [];
    vi.spyOn(client, 'mailCommand').mockImplementation(((op: string, input: never) => {
      if (op === 'list_note_suggestions') return Promise.resolve({ suggestions: waiting, pending: 0 });
      if (op === 'decide_note_suggestion') {
        decided.push(input);
        waiting = [];
        return Promise.resolve({ remaining: 0 });
      }
      return real(op as never, input);
    }) as never);
    renderApp('#/settings/agent');

    await userEvent.click((await screen.findAllByRole('button', { name: 'Review' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('[data-diff="removed"]')).toHaveTextContent('Dear Sara,');
    const rule = within(dialog).getByRole('textbox', { name: 'Suggested rule' });
    await userEvent.clear(rule);
    await userEvent.type(rule, 'Never greet');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save to notes' }));

    await waitFor(() => expect(screen.queryByTestId('note-suggestion')).not.toBeInTheDocument());
    expect(decided).toEqual([expect.objectContaining({ id: 'd-1', change: 'No greeting', accept: true, text: 'Never greet' })]);
  });

  it('compares line by line', () => {
    expect(lineDiff('a\nb\nc', 'a\nc\nd')).toEqual([
      { kind: 'same', text: 'a' }, { kind: 'removed', text: 'b' }, { kind: 'same', text: 'c' }, { kind: 'added', text: 'd' },
    ]);
  });
});

describe('the diff', () => {
  it('marks changed lines and folds long unchanged runs', async () => {
    const before = ['one', 'two', 'three', 'four', 'five', 'old'].join('\n');
    render(<SettingsProvider><I18nProvider><Diff before={before} after={before.replace('old', 'new')} /></I18nProvider></SettingsProvider>);
    const diff = screen.getByTestId('diff');
    expect(diff.querySelector('[data-diff="removed"]')).toHaveTextContent(/^-Removed lineold$/);
    expect(diff.querySelector('[data-diff="added"]')).toHaveTextContent('new');
    expect(screen.queryByText('one')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Unchanged lines: \D?3/ }));
    expect(screen.getByText('one')).toBeInTheDocument();
  });
});

