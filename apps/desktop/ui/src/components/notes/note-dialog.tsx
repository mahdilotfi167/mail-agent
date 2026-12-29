import { useEffect, useState } from 'react';
import { StickyNote, TriangleAlert } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { mailCommand } from '@/api/client';
import type { AgentSendContext, Note } from '@/api/types';
import { useApp } from '@/app/app-context';
import { queryKeys, useNotes } from '@/data/hooks';
import { useI18n } from '@/i18n/i18n';
import { detectDirection } from '@/i18n/direction';
import { askAgent } from '@/lib/agent-request';
import { Button } from '@/components/ui/button';
import { ButtonRow } from '@/components/ui/button-row';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';

export interface NoteTarget {
  /** Empty for a note that is being created. */
  noteKey: string;
  title: string;
  /** Kept with an attached note, to name it in lists. */
  label?: string;
  /** What to attach when the assistant is asked about this note. */
  context?: AgentSendContext;
}

export const reservedHints: Record<string, string> = {
  system: 'Sent with every chat message.',
  memory: 'Facts about you and your work, sent with every chat message.',
  composer: 'Read before the assistant writes a draft.',
  triage: 'Used when new mail is sorted.',
};

export function NoteWarning() {
  const { t } = useI18n();
  return (
    <div className="flex items-start gap-2 rounded-lg bg-surface-warning-secondary px-3 py-2 text-xs text-content-warning-on-secondary" role="note">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{t('The assistant keeps its notes itself. Edit by hand only if you need to: a wrong change affects how it behaves.')}</span>
    </div>
  );
}

/** Read a note; changing it by hand is a second, warned step. */
export function NoteDialog({ target, onClose, onAsk }: { target: NoteTarget; onClose: () => void; onAsk?: () => void }) {
  const { t, number } = useI18n();
  const { activeAccountId, toast, setAgentOpen } = useApp();
  const client = useQueryClient();
  const query = useNotes(activeAccountId);
  const creating = !target.noteKey;
  const note: Note | undefined = query.data?.notes?.find((item) => item.key === target.noteKey);
  const [editing, setEditing] = useState(creating);
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const custom = creating || note?.kind === 'custom';
  const limit = note?.limit ?? 8000;
  const hint = note?.kind === 'reserved' ? t(reservedHints[note.key] ?? '') : note?.description;

  useEffect(() => {
    setContent(note?.content ?? '');
    setDescription(note?.description ?? '');
  }, [note?.content, note?.description]);

  const save = async (text: string) => {
    setSaving(true);
    try {
      await mailCommand('save_note', {
        accountId: activeAccountId,
        key: creating ? name.trim() : target.noteKey,
        content: text,
        ...(custom ? { description } : {}),
        ...(target.label ? { label: target.label } : {}),
      });
      await client.invalidateQueries({ queryKey: queryKeys.notes(activeAccountId) });
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), { tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const ask = () => {
    askAgent({
      text: creating
        ? t('Help me create a new note. Ask me what it should hold.')
        : t('Help me update the note "{name}". Ask me what should change.', { name: target.context ? target.title : target.noteKey }),
      ...(target.context ? { context: target.context } : {}),
    });
    setAgentOpen(true);
    onClose();
    onAsk?.();
  };

  const stored = note?.content ?? '';
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent width={520}>
        <DialogHeader title={target.title} description={hint} onClose={onClose} closeLabel={t('Close')} />
        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-6 py-4">
          {editing ? (
            <>
              <NoteWarning />
              {creating ? <Input value={name} onChange={(event) => setName(event.target.value)} aria-label={t('Note name')} placeholder={t('Note name, such as weekly-report')} /> : null}
              {custom ? <Input value={description} maxLength={200} onChange={(event) => setDescription(event.target.value)} aria-label={t('When to use it')} placeholder={t('When to use it')} /> : null}
              <Textarea value={content} maxLength={limit} rows={8} onChange={(event) => setContent(event.target.value)} aria-label={t('Note text')} />
              <p className="text-2xs text-content-default-secondary">{t('{used} of {total} characters', { used: number(content.length), total: number(limit) })}</p>
            </>
          ) : stored ? (
            <p className="whitespace-pre-wrap break-words text-sm" dir={detectDirection(stored)}>{stored}</p>
          ) : (
            <p className="text-sm text-content-default-secondary">{t('No note yet. Ask the assistant to remember something.')}</p>
          )}
        </div>
        <DialogFooter>
          {editing && stored ? <Button variant="ghost" size="sm" disabled={saving} onClick={() => void save('')}>{t('Delete note')}</Button> : <span />}
          <ButtonRow>
            {editing ? (
              <Button
                variant="primary"
                size="sm"
                disabled={saving || !content.trim() || (creating && !name.trim()) || (custom && !description.trim())}
                onClick={() => void save(content)}
              >
                {t('Save')}
              </Button>
            ) : (
              <>
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>{t('Edit by hand')}</Button>
                <Button variant="primary" size="sm" onClick={ask}>{t('Ask the assistant')}</Button>
              </>
            )}
          </ButtonRow>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The note attached to a person, a conversation or an event. */
export function NoteButton({ noteKey, title, context, onAsk }: {
  noteKey: string;
  title: string;
  context?: AgentSendContext;
  /** Close whatever is covering the assistant. */
  onAsk?: () => void;
}) {
  const { t } = useI18n();
  const { activeAccountId } = useApp();
  const query = useNotes(activeAccountId);
  const [open, setOpen] = useState(false);
  const has = Boolean(query.data?.notes?.some((note) => note.key === noteKey && note.content));
  return (
    <>
      <Button variant={has ? 'secondary' : 'ghost'} size="sm" onClick={() => setOpen(true)}>
        <StickyNote className="size-3.5" /> {has ? t('Note') : t('Add note')}
      </Button>
      {open ? <NoteDialog target={{ noteKey, title, label: title, context }} onClose={() => setOpen(false)} onAsk={onAsk} /> : null}
    </>
  );
}
