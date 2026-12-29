import { useRef, useState } from 'react';
import { useApp } from '@/app/app-context';
import type { Folder, Id } from '@/api/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { useMessageActions } from '@/data/hooks';
import { useI18n } from '@/i18n/i18n';

/** Where a message sits, which decides what can be done with it. */
export type Place = 'deleted' | 'junk' | 'archive' | 'other';
export type MailMove = 'archive' | 'delete' | 'restore' | 'purge';
export interface MailTarget { id: Id; folderId: Id }

export function placeOf(folders: Folder[], folderId: Id): Place {
  let folder = folders.find((item) => item.id === folderId);
  const own = folder?.kind;
  // Folders under Deleted Items are deleted too.
  for (let depth = 0; folder && depth < 16; depth += 1) {
    if (folder.kind === 'deleted') return 'deleted';
    const parentId: Id | null = folder.parentId;
    folder = folders.find((item) => item.id === parentId);
  }
  return own === 'junk' || own === 'archive' ? own : 'other';
}

export function placeActions(place: Place) {
  return {
    archive: place === 'other',
    restoreLabel: place === 'deleted' ? 'Restore' : place === 'junk' ? 'Not junk' : place === 'archive' ? 'Move to Inbox' : null,
    deleteLabel: place === 'deleted' ? 'Delete permanently' : 'Delete',
  } as const;
}

function byFolder(targets: MailTarget[]): [Id, Id[]][] {
  const groups = new Map<Id, Id[]>();
  for (const target of targets) groups.set(target.folderId, [...(groups.get(target.folderId) ?? []), target.id]);
  return [...groups];
}

export function useMailMoves() {
  const { folders, activeAccountId } = useApp();
  const { t, number } = useI18n();
  const actions = useMessageActions();
  const [pending, setPending] = useState<{ count: number; confirm: () => void } | null>(null);

  /**
   * Runs `kind` on the targets it applies to. `run` is told what to announce
   * and how to start the change; a permanent deletion asks first. Returns
   * false when there is nothing to do.
   */
  const perform = (kind: MailMove, targets: MailTarget[], run: (label: string, change: () => Promise<unknown>, ids: Id[]) => void) => {
    const accountId = activeAccountId;
    const places = targets.map((target) => placeOf(folders, target.folderId));
    const permanent = kind === 'purge' || (kind === 'delete' && places.every((place) => place === 'deleted'));
    const applies = targets.filter((_, index) =>
      kind === 'archive' ? places[index] === 'other'
        : kind === 'restore' ? places[index] !== 'other'
          // In a mixed selection, Delete leaves what is already deleted alone.
          : kind === 'purge' || permanent || places[index] !== 'deleted');
    if (applies.length === 0) return false;
    const ids = applies.map((target) => target.id);
    const each = (change: (folderId: Id, ids: Id[]) => Promise<unknown>) => () =>
      Promise.all(byFolder(applies).map(([folderId, group]) => change(folderId, group)));

    if (permanent) {
      setPending({
        count: ids.length,
        confirm: () => run(t('Permanently deleted'), each((folderId, group) => actions.purge.mutateAsync({ accountId, ids: group, folderId })), ids),
      });
    } else if (kind === 'archive') {
      run(t('Archived'), each((folderId, group) => actions.archive.mutateAsync({ accountId, ids: group, folderId })), ids);
    } else if (kind === 'delete') {
      run(t('Deleted'), each((folderId, group) => actions.remove.mutateAsync({ accountId, ids: group, folderId })), ids);
    } else {
      const inbox = folders.find((folder) => folder.accountId === accountId && folder.kind === 'inbox');
      run(t('Restored'), each((folderId, group) => {
        if (placeOf(folders, folderId) === 'deleted') return actions.restore.mutateAsync({ accountId, ids: group, folderId });
        if (!inbox) return Promise.reject(new Error(t('Destination folder not found')));
        return actions.move.mutateAsync({ accountId, ids: group, folderId: inbox.id, sourceFolderId: folderId });
      }), ids);
    }
    return true;
  };

  const dialog = pending ? (
    <ConfirmDeleteDialog
      title={t('Delete permanently')}
      description={t('Permanently delete {count} item(s)? You cannot undo this.', { count: number(pending.count) })}
      confirmLabel={t('Delete permanently')}
      onClose={() => setPending(null)}
      onConfirm={() => {
        setPending(null);
        pending.confirm();
      }}
    />
  ) : null;

  return { perform, dialog };
}

export function EmptyFolderDialog({ folder, onClose }: { folder: Folder; onClose: () => void }) {
  const { toast } = useApp();
  const { t, bdi } = useI18n();
  const actions = useMessageActions();
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const empty = async () => {
    if (started.current) return;
    started.current = true;
    setBusy(true);
    try {
      await actions.emptyFolder.mutateAsync({ accountId: folder.accountId, folderId: folder.id });
      toast(t('Folder emptied'));
    } catch (error) {
      toast(error instanceof Error ? t(error.message) : t('Something went wrong.'), { tone: 'negative' });
    }
    onClose();
  };
  return (
    <ConfirmDeleteDialog
      title={t('Empty folder')}
      description={t('Permanently delete everything in {folder}? Subfolders are kept. You cannot undo this.', { folder: bdi(t(folder.name)) })}
      confirmLabel={t('Empty folder')}
      busy={busy}
      onClose={() => { if (!started.current) onClose(); }}
      onConfirm={() => void empty()}
    />
  );
}

function ConfirmDeleteDialog({ title, description, confirmLabel, busy, onClose, onConfirm }: {
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent width={440}>
        <DialogHeader title={title} description={description} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Cancel')}</Button>
          <Button variant="destructive" loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
