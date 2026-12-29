import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { ActionProvider } from '@/app/actions';
import { AppProvider } from '@/app/app-context';
import { SettingsProvider } from '@/app/settings-context';
import { AgentContextTray, type PickedContext } from '@/components/ai/agent-context-tray';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n/i18n';
import { renderApp } from './render';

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

function Picker({ onPick }: { onPick: (picked: PickedContext) => void }) {
  const [query, setQuery] = useState('');
  return (
    <AgentContextTray
      accountId="acc-1"
      items={[]}
      pickerOpen
      onPickerOpenChange={() => undefined}
      pickerQuery={query}
      onPickerQueryChange={setQuery}
      onRemove={() => undefined}
      onPin={() => undefined}
      onPick={onPick}
    />
  );
}

describe('the people in the context picker', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
  });

  const searchBox = () => screen.getByRole('textbox', { name: 'Search mail, people or events' });
  const personRows = () => {
    const heading = screen.queryByText('People');
    const group = heading?.parentElement;
    return group ? [...group.querySelectorAll('button')] : [];
  };

  it('lists each person once, however many messages mention them', async () => {
    const user = userEvent.setup();
    render(<Providers><Picker onPick={() => undefined} /></Providers>);
    await user.type(searchBox(), 'a');
    await waitFor(() => expect(personRows().length).toBeGreaterThan(1));
    const emails = personRows().map((row) => row.textContent!.match(/[\w.+-]+@[\w.-]+/)?.[0]?.toLowerCase());
    expect(emails.every(Boolean)).toBe(true);
    expect(new Set(emails).size).toBe(emails.length);
  });

  it('finds a person from part of an address and picks them', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const target = (await mailCommand('suggest_people', { accountId: 'acc-1', query: '' })).people[0]!;
    const fragment = target.email.split('@')[0]!.slice(0, 4);
    render(<Providers><Picker onPick={onPick} /></Providers>);
    await user.type(searchBox(), fragment);
    await waitFor(() => expect(personRows().some((row) => row.textContent!.includes(target.email))).toBe(true));
    await user.click(personRows().find((row) => row.textContent!.includes(target.email))!);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: 'person', id: target.email }));
  });

  it('a part of a dotted address such as d.soren is enough', async () => {
    const user = userEvent.setup();
    const dotted = (await mailCommand('suggest_people', { accountId: 'acc-1', query: '' })).people
      .find((person) => /^[^@]*\.[^@]*@/.test(person.email));
    expect(dotted, 'the mock mailbox has an address with a dot in it').toBeDefined();
    // A prefix that runs across the dot, the way "d.soren" does for "d.sorensen".
    const local = dotted!.email.split('@')[0]!;
    const typed = local.slice(0, local.indexOf('.') + 3);
    render(<Providers><Picker onPick={() => undefined} /></Providers>);
    await user.type(searchBox(), typed);
    await waitFor(() => expect(personRows().some((row) => row.textContent!.includes(dotted!.email))).toBe(true));
  });
});

describe('every Summarize button queues the same summary', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
  });

  it('the Summarize button in the message header asks for a summary', async () => {
    renderApp('#/mail/f-inbox/c-budget');
    let header: HTMLElement | null = null;
    await waitFor(() => {
      header = document.querySelector<HTMLElement>('[data-mail-reader] header');
      expect(header).not.toBeNull();
    });
    // The message header holds the subject; the summary card has its own button.
    const button = within(header!).getByRole('button', { name: 'Summarize' });
    fireEvent.click(button);
    await screen.findByText('Summarizing this conversation…');
  });

  it('the right-click menu entry asks for a summary of that conversation', async () => {
    renderApp('#/mail/f-inbox');
    const rows = await screen.findAllByRole('option');
    fireEvent.contextMenu(rows[0]!);
    const entry = await screen.findByRole('menuitem', { name: 'Summarize' });
    fireEvent.click(entry);
    await screen.findByText('Summarizing this conversation…');
  });

  it('says what to do when no triage model is chosen', async () => {
    await mailCommand('triage_set_model', { provider: null });
    renderApp('#/mail/f-inbox');
    const rows = await screen.findAllByRole('option');
    fireEvent.contextMenu(rows[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Summarize' }));
    const note = await screen.findByText('Choose a triage model to summarize.');
    expect(within(note.closest('[role="status"], [role="alert"], div')!.parentElement ?? document.body).getByText('Settings')).toBeVisible();
  });
});
