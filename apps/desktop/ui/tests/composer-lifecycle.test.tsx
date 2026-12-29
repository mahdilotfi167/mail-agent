import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as client from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { renderApp } from './render';

const composer = () => document.querySelector<HTMLElement>('[data-composer]');
const bar = () => document.querySelector<HTMLElement>('[data-composer-bar]');
const go = (hash: string) => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); };

async function openReply() {
  renderApp('#/mail/f-inbox');
  const list = await screen.findByRole('region', { name: 'Messages' });
  await userEvent.click((await within(list).findAllByRole('option'))[0]!);
  const reader = await screen.findByRole('article', { name: 'Message' });
  await userEvent.click((await within(reader).findAllByRole('button', { name: 'Reply' }))[0]!);
  await waitFor(() => expect(composer()).not.toBeNull());
  return { list };
}

const write = (text: string) => fireEvent.change(within(composer()!).getByPlaceholderText('Write your message…'), { target: { value: text } });
const body = () => (within(composer()!).getByPlaceholderText('Write your message…') as HTMLTextAreaElement).value;

describe('a message being written', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('mailagent:agent-open:v1', '0');
    resetMockRuntime();
    vi.restoreAllMocks();
  });

  it('is tucked into a bar when the user leaves, and comes back with what was typed', async () => {
    await openReply();
    write('half an answer');
    const from = window.location.hash;

    go('#/mail/f-sent');
    await waitFor(() => expect(bar()).not.toBeNull());
    expect(composer()).toBeNull();

    await userEvent.click(within(bar()!).getByRole('button', { name: 'Continue writing' }));
    await waitFor(() => expect(composer()).not.toBeNull());
    expect(window.location.hash).toBe(from);
    expect(bar()).toBeNull();
    expect(body()).toBe('half an answer');
  });

  // jsdom has no layout, so these hold the rules that give each its size.
  it('keeps a reply at a usable height, and the bar as a strip under the columns', async () => {
    await openReply();
    expect(composer()!.className).toContain('shrink-0');
    expect(composer()!.className).toContain('max-h-[min(520px,65%)]');

    go('#/mail/f-sent');
    await waitFor(() => expect(bar()).not.toBeNull());
    const shell = bar()!.parentElement!;
    expect(shell.className).toContain('flex-col');
    expect(shell.firstElementChild).toContainElement(screen.getByRole('region', { name: 'Messages' }));
  });

  it('asks with three choices before another message replaces it', async () => {
    await openReply();
    write('do not lose me');
    await userEvent.click(screen.getAllByRole('button', { name: /^New message/ })[0]!);

    const dialog = await screen.findByRole('dialog', { name: 'Keep draft?' });
    for (const name of ['Discard', 'Continue editing', 'Save and close']) {
      expect(within(dialog).getByRole('button', { name })).toBeInTheDocument();
    }
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue editing' }));
    expect(body()).toBe('do not lose me');
    expect(screen.queryByRole('region', { name: 'New message' })).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: /^New message/ })[0]!);
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Keep draft?' })).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByRole('region', { name: 'New message' })).toBeInTheDocument();
  });

  it('a saved reply is still there when it is opened again, and is gone after Discard', async () => {
    const command = vi.spyOn(client, 'mailCommand');
    await openReply();
    write('finish this tomorrow');
    await userEvent.click(within(composer()!).getByRole('button', { name: 'Close' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Keep draft?' })).getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(composer()).toBeNull());
    expect(command.mock.calls.map(([op]) => op)).toContain('keep_local_draft');

    // Leaving and coming back offers it again, without pressing Reply.
    const here = window.location.hash;
    go('#/mail/f-sent');
    await waitFor(() => expect(bar()).toBeNull());
    go(here);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue writing' }));
    await waitFor(() => expect(body()).toBe('finish this tomorrow'));
    const reader = screen.getByRole('article', { name: 'Message' });

    await userEvent.click(within(composer()!).getAllByRole('button', { name: 'Discard' })[0]!);
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Keep draft?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(composer()).toBeNull());
    await userEvent.click(within(reader).getAllByRole('button', { name: 'Reply' })[0]!);
    await waitFor(() => expect(composer()).not.toBeNull());
    expect(body()).toBe('');
  });

  it('a click outside the new-message window does not close it', async () => {
    renderApp('#/mail/f-inbox');
    await userEvent.click((await screen.findAllByRole('button', { name: /^New message/ }))[0]!);
    await screen.findByRole('region', { name: 'New message' });
    write('still here');
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    expect(body()).toBe('still here');
  });
});
