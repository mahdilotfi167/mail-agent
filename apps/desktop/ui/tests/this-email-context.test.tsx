import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as client from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { ActionProvider } from '@/app/actions';
import { SettingsProvider } from '@/app/settings-context';
import { ApprovalCard } from '@/components/approval/approval-card';
import { I18nProvider } from '@/i18n/i18n';
import { renderApp } from './render';

describe('"this email"', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('mailagent:agent-open:v1', '1');
    resetMockRuntime();
    vi.restoreAllMocks();
  });

  it('is pointed at with every message, even once it is in the chat', async () => {
    const command = vi.spyOn(client, 'mailCommand');
    const sent = () => command.mock.calls.filter(([op]) => op === 'agent_send').map(([, input]) => (input as { context?: { items: unknown[]; openConversationId?: string } }).context);
    renderApp('#/mail/f-inbox');
    const list = await screen.findByRole('region', { name: 'Messages' });
    await userEvent.click((await within(list).findAllByRole('option'))[0]!);
    const box = await screen.findByPlaceholderText('Ask about your mail…');
    const ask = async (text: string, count: number) => {
      await userEvent.type(box, `${text}{Enter}`);
      await waitFor(() => expect(sent()).toHaveLength(count));
    };

    await ask('Summarize', 1);
    expect(sent()[0]!.items).toHaveLength(1);
    await screen.findByText('This email · in chat');

    await ask('Write a reply', 2);
    expect(sent()[1]!.items).toHaveLength(0);
    expect(sent()[1]!.openConversationId).toBe(sent()[0]!.openConversationId);

    await userEvent.click(screen.getByRole('button', { name: /^Remove .*This email/ }));
    await ask('Something else', 3);
    expect(sent()[2]?.openConversationId).toBeUndefined();
  });

  it('a reply approval names the message it answers', () => {
    render(
      <SettingsProvider>
        <I18nProvider>
          <ActionProvider>
            <ApprovalCard
              onDecide={() => undefined}
              approval={{
                id: 'a', op: 'save_draft', actionTitle: 'Save reply draft', source: 'Assistant chat',
                requestedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
                risk: 'normal', warnings: [],
                replyingTo: { from: 'Sara', subject: 'Grooming', date: '2026-12-02T10:00:00Z' },
              }}
            />
          </ActionProvider>
        </I18nProvider>
      </SettingsProvider>,
    );
    const source = screen.getByTestId('approval-replying-to');
    expect(source.textContent).toContain('Grooming');
    expect(source.textContent).toContain('Sara');
  });
});
