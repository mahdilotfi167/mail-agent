import { useState } from 'react';
import type { Note } from '@/api/types';
import { useApp } from '@/app/app-context';
import { useSettings } from '@/app/settings-context';
import { useNotes } from '@/data/hooks';
import { useI18n } from '@/i18n/i18n';
import { detectDirection } from '@/i18n/direction';
import { NoteDialog, NoteWarning, reservedHints, type NoteTarget } from '@/components/notes/note-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { NoteSuggestions } from '@/components/notes/note-suggestions';

const reservedNames: Record<string, string> = {
  system: 'Instructions',
  memory: 'Memory',
  composer: 'Writing style',
  triage: 'Sorting preferences',
};

const kindNames: Record<Note['kind'], string> = {
  reserved: 'Built in',
  custom: 'Added',
  person: 'Person',
  conversation: 'Email',
  event: 'Event',
};

export function NotesSection() {
  const { t } = useI18n();
  const { activeAccountId } = useApp();
  const { settings, setSettings } = useSettings();
  const query = useNotes(activeAccountId);
  const [target, setTarget] = useState<NoteTarget | null>(null);
  const notes = query.data?.notes ?? [];
  const title = (note: Note) => (note.kind === 'reserved' ? t(reservedNames[note.key] ?? note.key) : note.label || note.key);

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">{t('Notes')}</h3>
        <p className="text-xs text-content-default-secondary">{t('What the assistant remembers. Tell it in the chat and approve the change.')}</p>
      </div>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <div className="text-sm">{t('Learn from my edits')}</div>
          <div className="text-2xs text-content-default-secondary">{t('When you change a draft the assistant wrote and send it, suggest notes from the change.')}</div>
        </div>
        <Switch checked={settings.agentLearnFromEdits !== false} onCheckedChange={(value) => setSettings({ agentLearnFromEdits: value })} aria-label={t('Learn from my edits')} />
      </div>
      <NoteSuggestions />
      <NoteWarning />
      <ul className="divide-y divide-border-default-secondary rounded-xl border border-border-default-secondary">
        {notes.map((note) => {
          const summary = note.content || t(reservedHints[note.key] ?? '');
          return (
            <li key={note.key} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm">
                  <span className="truncate" title={title(note)} dir={detectDirection(title(note))}>{title(note)}</span>
                  {note.kind === 'reserved' ? null : <Badge tone="neutral">{t(kindNames[note.kind])}</Badge>}
                </div>
                <div className="truncate text-xs text-content-default-secondary" title={summary} dir={detectDirection(summary)}>{summary}</div>
              </div>
              <Button variant="ghost" size="sm" aria-label={`${t('Open')}: ${title(note)}`} onClick={() => setTarget({ noteKey: note.key, title: title(note) })}>{t('Open')}</Button>
            </li>
          );
        })}
      </ul>
      <Button variant="secondary" size="sm" onClick={() => setTarget({ noteKey: '', title: t('New note') })}>{t('New note')}</Button>
      {target ? <NoteDialog key={target.noteKey} target={target} onClose={() => setTarget(null)} /> : null}
    </div>
  );
}
