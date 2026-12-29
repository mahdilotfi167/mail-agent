import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import { useApp } from '@/app/app-context';
import { useI18n } from '@/i18n/i18n';
import { navigate } from '@/router';

/**
 * Asks for a summary of one conversation and refreshes what shows it. Every
 * Summarize button goes through here, so each one queues the same job, says
 * what happened, and sends the user to settings when no model is chosen.
 */
export function useSummarize() {
  const { t } = useI18n();
  const { activeAccountId, toast } = useApp();
  const client = useQueryClient();

  return useCallback(
    async (conversationId: string, options: { force?: boolean } = {}) => {
      try {
        await mailCommand('triage_run', {
          accountId: activeAccountId,
          conversationId,
          forceSummary: options.force ?? true,
        });
        void client.invalidateQueries({ queryKey: ['conversation'] });
        void client.invalidateQueries({ queryKey: ['conversations'] });
        toast(t('Summarizing this conversation…'));
        return true;
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        if (reason === 'triage_off') {
          toast(t('Choose a triage model to summarize.'), {
            actionLabel: t('Settings'),
            action: () => navigate('/settings/agent'),
          });
        } else if (reason === 'triage_unavailable') {
          toast(t('The triage model is not available right now.'), { tone: 'negative' });
        } else {
          toast(reason || t('Something went wrong.'), { tone: 'negative' });
        }
        return false;
      }
    },
    [activeAccountId, client, t, toast],
  );
}
