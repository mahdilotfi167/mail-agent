import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as client from '@/api/client';
import { resetMockRuntime } from '@/api/mock';
import { SettingsProvider } from '@/app/settings-context';
import { ToolLine } from '@/components/ai/tool-line';
import { I18nProvider } from '@/i18n/i18n';
import type { ToolLine as ToolLineType } from '@/api/types';
import { liveTurns } from '@/lib/agent-live';
import { renderApp } from './render';

const line = (patch: Partial<ToolLineType>): ToolLineType => ({
  id: 't', name: 'save_category', label: 'Save category', summary: 'بهبود فنی', status: 'completed', input: [], ...patch,
});
const show = (tool: ToolLineType) => render(<SettingsProvider><I18nProvider><ToolLine tool={tool} /></I18nProvider></SettingsProvider>);

describe('assistant panel actions', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
    liveTurns.reset();
    vi.restoreAllMocks();
  });

  it('expands a tool row only when there is more than its result', () => {
    const { unmount } = show(line({ automatic: true }));
    expect(screen.getByRole('button')).toBeDisabled();
    expect(screen.getByText('Auto')).toBeVisible();
    unmount();
    show(line({ input: [{ label: 'color', value: 'purple' }] }));
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('sits beside every section, with no page or sidebar button of its own', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '0');
    renderApp('#/calendar/week');
    await screen.findByRole('button', { name: 'Calendar' });
    expect(screen.queryByRole('button', { name: 'Agent' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Control>}j{/Control}');
    expect(await screen.findByRole('complementary', { name: 'Assistant' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/calendar/week');
    expect(screen.getAllByText('AI can make mistakes. Check important details.')).toHaveLength(1);
  });

  const draftChip = () => waitFor(() => {
    const found = document.querySelector('[data-citation-ref="d1"]');
    expect(found).not.toBeNull();
    return found as HTMLElement;
  }, { timeout: 10000 });
  const serveDraft = (draft: unknown) => {
    const real = client.mailCommand;
    vi.spyOn(client, 'mailCommand').mockImplementation(((op: string, input: never) =>
      op === 'get_draft' ? Promise.resolve({ draft }) : real(op as never, input)) as never);
  };

  it('opens a saved draft from the server in the pop-up, with no hover card', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '1');
    serveDraft({ id: 'm-draft-1', subject: 'Saved subject', to: [], cc: [], bcc: [], attachments: [], body: { text: 'Saved text' }, content: {} });
    renderApp('#/mail/f-inbox');
    const chip = await draftChip();
    await userEvent.hover(chip);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(screen.queryByRole('button', { name: 'Open draft' })).not.toBeInTheDocument();
    await userEvent.click(chip);
    expect(await screen.findByDisplayValue('Saved subject')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('Saved text');
  });

  it('says so instead of opening an empty composer when the draft is gone', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '1');
    serveDraft(null);
    renderApp('#/mail/f-inbox');
    await userEvent.click(await draftChip());
    expect(await screen.findByText('This draft is no longer available.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
