import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as client from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { renderApp } from './render';

describe('a suggested AI action', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('mailagent:agent-open:v1', '0');
    resetMockRuntime();
    vi.restoreAllMocks();
  });

  it('opens the closed side panel on a new chat with the email attached, and shows the prompt at once', async () => {
    const real = client.mailCommand;
    const sent: { threadId?: string; context?: { items: { id: string }[] }; text: string }[] = [];
    let release = () => {};
    // The reply is held back: everything must be visible while it is still coming.
    vi.spyOn(client, 'mailCommand').mockImplementation((async (op: string, input: never) => {
      if (op !== 'agent_send') return real(op as never, input);
      sent.push(input);
      await new Promise<void>((resolve) => { release = resolve; });
      return real(op as never, input);
    }) as unknown as typeof client.mailCommand);

    const setTimer = vi.spyOn(window, 'setTimeout');
    const clearTimer = vi.spyOn(window, 'clearTimeout');
    const { unmount } = renderApp('#/mail/f-inbox');
    const list = await screen.findByRole('region', { name: 'Messages' });
    await userEvent.click((await within(list).findAllByRole('option'))[0]!);
    const card = await screen.findByRole('complementary', { name: 'AI summary' });
    const conversationId = window.location.hash.split('/').at(-1)!;
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).not.toBeInTheDocument();

    const action = within(card).getAllByRole('button').find((button) => /Draft a|Add to calendar|Find related|Add a rule/.test(button.textContent ?? ''))!;
    await userEvent.click(action);

    const panel = await screen.findByRole('complementary', { name: 'Assistant' });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.context?.items.map((item) => item.id)).toEqual([conversationId]);
    expect(await within(panel).findByText(sent[0]!.text)).toBeVisible();
    release();

    // A timer left behind fires after the page is gone and fails the whole run.
    const guard = setTimer.mock.results[setTimer.mock.calls.findIndex((call) => call[1] === 600)]!.value;
    unmount();
    expect(clearTimer).toHaveBeenCalledWith(guard);
  });
});
