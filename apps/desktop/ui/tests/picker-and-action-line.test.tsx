import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resetMockRuntime } from '@/api/mock';
import type { TriageResult } from '@/api/types';
import { ActionProvider } from '@/app/actions';
import { AppProvider } from '@/app/app-context';
import { SettingsProvider } from '@/app/settings-context';
import { TriageCard } from '@/components/ai/triage-card';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n/i18n';
import { renderApp } from './render';

beforeEach(() => {
  localStorage.clear();
  resetMockRuntime();
});

describe('the context picker', () => {
  it('closes on a click outside, and its button still toggles it', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '1');
    renderApp('#/mail/f-inbox');
    const panel = await screen.findByRole('complementary', { name: 'Assistant' });
    const add = within(panel).getByRole('button', { name: 'Add context' });
    const picker = () => screen.queryByRole('dialog', { name: 'Add context' });

    await userEvent.click(add);
    expect(picker()).toBeInTheDocument();
    await userEvent.click(document.body);
    await waitFor(() => expect(picker()).not.toBeInTheDocument());

    await userEvent.click(add);
    expect(picker()).toBeInTheDocument();
    await userEvent.click(add);
    await waitFor(() => expect(picker()).not.toBeInTheDocument());
  });
});

describe('the action line of a summary', () => {
  const card = (summary: string, actionNeeded: string) => {
    const triage: TriageResult = {
      conversationId: 'c-1', status: 'ready', view: 'needs-action', viewSource: 'ai', summary,
      summaryState: 'present', actionNeeded, categories: [], actions: [],
    } as TriageResult;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SettingsProvider><I18nProvider><TooltipProvider><ActionProvider><AppProvider>
          <TriageCard accountId="acc-1" conversationId="c-1" triage={triage} />
        </AppProvider></ActionProvider></TooltipProvider></I18nProvider></SettingsProvider>
      </QueryClientProvider>,
    );
  };

  it('is labelled in the language of its text, even with an English interface', () => {
    card('درخواست اولیه مطرح شد.', 'جلسه را در تقویم هماهنگ کنید.');
    expect(screen.getByText('اقدام لازم:')).toBeInTheDocument();
    expect(screen.queryByText('Action needed:')).not.toBeInTheDocument();
  });

  it('is left out when the summary already says it', () => {
    card('Sara asks you to approve the budget by Friday.', 'Approve the budget by Friday');
    expect(screen.queryByText('Action needed:')).not.toBeInTheDocument();
  });
});
