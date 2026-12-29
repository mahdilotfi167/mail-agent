import { useEffect, useRef, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import type { NoteChange, NoteSuggestion } from '@/api/types';
import { useApp } from '@/app/app-context';
import { queryKeys, useNoteSuggestions } from '@/data/hooks';
import { useI18n } from '@/i18n/i18n';
import { detectDirection } from '@/i18n/direction';
import { Diff } from '@/components/notes/note-diff';
import { Button } from '@/components/ui/button';
import { ButtonRow } from '@/components/ui/button-row';
import { Dialog, DialogContent, DialogHeader } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';

const noteNames: Record<string, string> = { composer: 'Writing style', memory: 'Memory' };

/** The note with the suggestion applied, as the app will save it. */
function applied(before: string, old: string | null | undefined, text: string): string {
  if (old && before.split(old).length === 2) return before.replace(old, () => text).trim();
  return before.trim() ? `${before.trimEnd()}\n${text}` : text;
}

function Change({ suggestion, change }: { suggestion: NoteSuggestion; change: NoteChange }) {
  const { t, bdi } = useI18n();
  const { activeAccountId, toast } = useApp();
  const client = useQueryClient();
  const [text, setText] = useState(change.new);
  const [busy, setBusy] = useState(false);
  const note = noteNames[change.key] ? t(noteNames[change.key]!) : change.key;

  const decide = async (accept: boolean) => {
    setBusy(true);
    try {
      await mailCommand('decide_note_suggestion', { accountId: activeAccountId, id: suggestion.id, change: change.new, accept, ...(accept ? { text } : {}) });
      await client.invalidateQueries({ queryKey: queryKeys.noteSuggestions(activeAccountId) });
      await client.invalidateQueries({ queryKey: queryKeys.notes(activeAccountId) });
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), { tone: 'negative' });
      setBusy(false);
    }
  };

  return (
    <li className="space-y-2 rounded-xl border border-border-default-secondary p-3" aria-label={change.new}>
      <div className="text-xs font-medium">{change.old ? t('Change in {note}', { note: bdi(note) }) : t('Add to {note}', { note: bdi(note) })}</div>
      <Diff before={change.before ?? ''} after={applied(change.before ?? '', change.old, text.trim())} />
      <Textarea value={text} rows={2} onChange={(event) => setText(event.target.value)} aria-label={t('Suggested rule')} />
      {change.reason ? <p className="text-2xs text-content-default-secondary" dir={detectDirection(change.reason)}>{change.reason}</p> : null}
      <ButtonRow>
        <Button variant="primary" size="sm" disabled={busy || !text.trim()} onClick={() => void decide(true)}>{t('Save to notes')}</Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void decide(false)}>{t('Dismiss')}</Button>
      </ButtonRow>
    </li>
  );
}

function ReviewDialog({ suggestion, onClose }: { suggestion: NoteSuggestion; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent width={560}>
        <DialogHeader title={t('Learned from your edit')} description={suggestion.subject} onClose={onClose} closeLabel={t('Close')} />
        <div className="max-h-[65vh] space-y-3 overflow-y-auto px-6 py-4">
          <div>
            <div className="mb-1 text-xs font-medium">{t('What you changed')}</div>
            <Diff before={suggestion.written} after={suggestion.sent} skipBlank />
          </div>
          <ul className="space-y-2">
            {suggestion.changes.map((change) => <Change key={change.new} suggestion={suggestion} change={change} />)}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The card that waits in the assistant panel and in the notes settings. */
export function NoteSuggestionCard({ suggestion, onReview }: { suggestion: NoteSuggestion; onReview: () => void }) {
  const { t, number } = useI18n();
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-border-default-secondary bg-surface-default-primary px-3 py-2" data-testid="note-suggestion">
      <Lightbulb className="size-4 shrink-0 text-content-ai-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-xs">
        <span className="block font-medium">{t('Learned from your edit')}</span>
        <span className="block truncate text-content-default-secondary" title={suggestion.subject} dir={detectDirection(suggestion.subject)}>
          {t('Suggestions: {count}', { count: number(suggestion.changes.length) })} · {suggestion.subject}
        </span>
      </span>
      <Button variant="secondary" size="sm" onClick={onReview}>{t('Review')}</Button>
    </div>
  );
}

export function NoteSuggestions({ className }: { className?: string }) {
  const { activeAccountId } = useApp();
  const query = useNoteSuggestions(activeAccountId);
  const [openId, setOpenId] = useState<string | null>(null);
  const suggestions = query.data?.suggestions ?? [];
  const first = suggestions[0];
  const open = suggestions.find((item) => item.id === openId);
  // One card at a time; the next one follows when this is answered.
  if (!first) return null;
  return (
    <div className={className}>
      <NoteSuggestionCard suggestion={first} onReview={() => setOpenId(first.id)} />
      {open ? <ReviewDialog suggestion={open} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

/** Says once that a new suggestion is waiting. */
export function NoteSuggestionNotice() {
  const { t } = useI18n();
  const { activeAccountId, toast, setAgentOpen } = useApp();
  const query = useNoteSuggestions(activeAccountId);
  const known = useRef<{ account: string; ids: Set<string> } | null>(null);
  const suggestions = query.data?.suggestions;
  useEffect(() => {
    if (!suggestions) return;
    const before = known.current?.account === activeAccountId ? known.current.ids : null;
    const fresh = before && suggestions.some((item) => !before.has(item.id));
    known.current = { account: activeAccountId, ids: new Set(suggestions.map((item) => item.id)) };
    if (fresh) toast(t('The assistant learned something from your edit.'), { actionLabel: t('Review'), action: () => setAgentOpen(true) });
  }, [suggestions, activeAccountId, toast, setAgentOpen, t]);
  return null;
}
