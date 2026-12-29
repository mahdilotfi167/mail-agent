import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resetMockRuntime } from '@/api/mock';
import type { TriageResult } from '@/api/types';
import { AppProvider } from '@/app/app-context';
import { SettingsProvider } from '@/app/settings-context';
import { TriageCard } from '@/components/ai/triage-card';
import { AppErrorBoundary } from '@/components/states/error-boundary';
import { I18nProvider } from '@/i18n/i18n';
import { TooltipProvider } from '@/components/ui/tooltip';

const base: TriageResult = { conversationId: 'c1', status: 'pending', categories: [], actions: [] };
const ready: TriageResult = {
  ...base,
  status: 'ready',
  view: 'needs-reply',
  viewSource: 'ai',
  summary: 'They ask for the report.',
  summaryState: 'present',
  actionNeeded: 'Send the report',
  actions: [{ id: 'a1', kind: 'draft_reply' }],
};

function Card({ triage }: { triage: TriageResult }) {
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsProvider>
        <I18nProvider>
          <TooltipProvider>
            <AppProvider>
              <AppErrorBoundary>
                <TriageCard accountId="acc-1" conversationId="c1" triage={triage} subject="Report" />
              </AppErrorBoundary>
            </AppProvider>
          </TooltipProvider>
        </I18nProvider>
      </SettingsProvider>
    </QueryClientProvider>
  );
}

describe('triage card while the conversation is being triaged', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps working when the result arrives after the message was opened', () => {
    const { rerender } = render(<Card triage={base} />);
    expect(screen.getByText('Reading the conversation…')).toBeVisible();
    rerender(<Card triage={ready} />);
    expect(document.querySelector('[data-app-error]')).toBeNull();
    expect(screen.getByText('They ask for the report.')).toBeVisible();
  });

  it('survives every change between its states in either direction', () => {
    const states: TriageResult[] = [
      base,
      ready,
      { ...base, status: 'failed', errorKind: 'timeout' },
      { ...base, status: 'off' },
      { ...ready, status: 'stale' },
      base,
    ];
    const { rerender } = render(<Card triage={states[0]!} />);
    for (const state of states) {
      rerender(<Card triage={state} />);
      expect(document.querySelector('[data-app-error]'), `crashed on ${state.status}`).toBeNull();
    }
  });
});
