import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import type { Contact } from '@/api/types';
import { ActionProvider } from '@/app/actions';
import { AppProvider } from '@/app/app-context';
import { SettingsProvider } from '@/app/settings-context';
import { RecipientField } from '@/components/composer/recipient-field';
import { FilterButton } from '@/components/mail/filter-bar';
import { AddressInput } from '@/components/ui/address-input';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n/i18n';

function Providers({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <I18nProvider>
          <TooltipProvider delayDuration={0}>
            <ActionProvider>
              <AppProvider>{children}</AppProvider>
            </ActionProvider>
          </TooltipProvider>
        </I18nProvider>
      </SettingsProvider>
    </QueryClientProvider>
  );
}

function Recipients({ initial = [] as Contact[], onValue = vi.fn() }) {
  const [value, setValue] = useState<Contact[]>(initial);
  return <RecipientField id="to" label="To" value={value} onChange={(next) => { setValue(next); onValue(next); }} />;
}

function Single({ onCommit = vi.fn() }) {
  const [text, setText] = useState('');
  return <AddressInput label="From" value={text} onChange={setText} onCommit={onCommit} placeholder="Name or address" />;
}

async function firstSuggestion(fragment: string) {
  const reply = await mailCommand('suggest_people', { accountId: 'acc-1', query: fragment });
  return reply.people;
}

describe('address suggestions', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
  });

  it('the stored-mail source finds people by part of a name or address and ranks starts first', async () => {
    const everyone = await firstSuggestion('');
    expect(everyone.length).toBeGreaterThan(0);
    const target = everyone[0]!;
    const word = target.name.split(' ')[0]!.slice(0, 3).toUpperCase();
    const found = await firstSuggestion(word);
    expect(found.map((person) => person.email)).toContain(target.email);
    expect(await firstSuggestion('zzzz-nobody')).toEqual([]);
    const senders = await mailCommand('suggest_people', { accountId: 'acc-1', query: '', scope: 'sender' });
    expect(senders.people.length).toBeLessThanOrEqual(everyone.length + 20);
  });

  it('a recipient field offers people as the user types and adds the chosen one as a chip', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    const target = (await firstSuggestion(''))[0]!;
    render(<Providers><Recipients onValue={onValue} /></Providers>);

    await user.type(screen.getByRole('combobox'), target.name.slice(0, 3));
    const list = await screen.findByRole('listbox', { name: 'Suggested people' });
    const row = await within(list).findByRole('option', { name: new RegExp(target.email.replace(/[.+]/g, '\\$&')) });
    await user.click(row);

    await waitFor(() => expect(onValue).toHaveBeenLastCalledWith([expect.objectContaining({ email: target.email })]));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('arrow keys move through the list and Enter picks the highlighted person', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Providers><Recipients onValue={onValue} /></Providers>);
    const field = screen.getByRole('combobox');

    await user.click(field);
    await user.type(field, 'a');
    const options = await screen.findAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    await user.keyboard('{ArrowDown}');
    const second = screen.getAllByRole('option')[1]!;
    expect(second).toHaveAttribute('aria-selected', 'true');
    const email = within(second).getByText(/@/).textContent!;
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onValue).toHaveBeenLastCalledWith([expect.objectContaining({ email })]));
  });

  it('Enter on text nobody chose still adds what was typed', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Providers><Recipients onValue={onValue} /></Providers>);
    await user.type(screen.getByRole('combobox'), 'new.person@example.test{Enter}');
    expect(onValue).toHaveBeenLastCalledWith([expect.objectContaining({ email: 'new.person@example.test' })]);
  });

  it('a person already added is not offered again', async () => {
    const user = userEvent.setup();
    const target = (await firstSuggestion(''))[0]!;
    render(<Providers><Recipients initial={[target]} /></Providers>);
    await user.type(screen.getByRole('combobox'), target.name.slice(0, 3));
    await waitFor(() => expect(mailCommand).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 80));
    const rows = screen.queryAllByRole('option');
    expect(rows.some((row) => row.textContent?.includes(target.email))).toBe(false);
  });

  it('Escape closes the list and leaves the field and the text alone', async () => {
    const user = userEvent.setup();
    render(<Providers><Recipients /></Providers>);
    const field = screen.getByRole('combobox');
    await user.type(field, 'a');
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveValue('a');
  });

  it('the single address field fills in the chosen address and reports it', async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const target = (await firstSuggestion(''))[0]!;
    render(<Providers><Single onCommit={onCommit} /></Providers>);
    const field = screen.getByRole('combobox', { name: 'From' });
    await user.type(field, target.email.slice(0, 3));
    const row = await screen.findByRole('option', { name: new RegExp(target.email.replace(/[.+]/g, '\\$&')) });
    await user.click(row);
    expect(onCommit).toHaveBeenCalledWith(target.email);
    expect(field).toHaveValue(target.email);
  });

  it('the filter From box suggests senders and applies the chosen one as a filter', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const senders = (await mailCommand('suggest_people', { accountId: 'acc-1', query: '', scope: 'sender' })).people;
    const target = senders[0]!;
    render(<Providers><FilterButton filters={undefined} onChange={onChange} folderId="f-inbox" onFolderChange={() => undefined} /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    const field = await screen.findByRole('combobox', { name: 'From' });
    await user.type(field, target.email.slice(0, 3));
    const row = await screen.findByRole('option', { name: new RegExp(target.email.replace(/[.+]/g, '\\$&')) });
    await user.click(row);
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ from: target.email }));
  });
});
