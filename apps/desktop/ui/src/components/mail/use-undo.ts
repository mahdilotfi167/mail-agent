import { useQueryClient } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import type { WriteResponse } from '@/api/types';
import { useApp } from '@/app/app-context';
import { useI18n } from '@/i18n/i18n';

/** Toast options that put a move, archive or delete back, when it can be. */
export function useUndoOption() {
  const { toast } = useApp();
  const { t } = useI18n();
  const client = useQueryClient();
  return (accountId: string, result: unknown) => {
    const tokens = (Array.isArray(result) ? result : [result]).flatMap((item) => (item as WriteResponse | undefined)?.undoToken ?? []);
    if (tokens.length === 0) return undefined;
    return {
      actionLabel: t('Undo'),
      action: () => {
        Promise.all(tokens.map((token) => mailCommand('undo_mail_action', { accountId, token }))).then(
          () => {
            for (const key of ['conversations', 'conversation', 'bootstrap', 'search']) {
              void client.invalidateQueries({ queryKey: [key] });
            }
          },
          (error) => toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' }),
        );
      },
    };
  };
}
