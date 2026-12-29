import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { SquarePen, X } from 'lucide-react';
import { mailCommand } from '@/api/client';
import type { MailMessage } from '@/api/types';
import { useApp } from '@/app/app-context';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { useI18n } from '@/i18n/i18n';
import { navigate, parseHash, useRoute } from '@/router';
import { Composer } from './composer';
import { ComposerDialog } from './composer-dialog';

/** What a place shows: the conversation if one is open, else the section. */
function placeOf(hash: string): string {
  const route = parseHash(hash);
  return route.name === 'mail' ? `mail:${route.conversationId ?? route.folderId}` : route.name;
}

/** True when an inline composer was opened somewhere else than here. */
export function useComposerAway(): boolean {
  const { composer } = useApp();
  const route = useRoute();
  const here = route.name === 'mail' ? `mail:${route.conversationId ?? route.folderId}` : route.name;
  return Boolean(composer?.inline) && placeOf(composer?.origin ?? '') !== here;
}

/** Where the inline composer appears inside the reader column. */
export function ComposerSlot({ host }: { host: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.appendChild(host);
    return () => { if (host.parentNode === node) host.remove(); };
  }, [host]);
  return <div ref={ref} className="contents" />;
}

export function ComposerBar({ subject, onContinue, onClose }: { subject: string; onContinue: () => void; onClose?: () => void }) {
  const { t } = useI18n();
  return (
    <div data-composer-bar className="flex shrink-0 items-center gap-2 border-t border-border-default-secondary bg-surface-default-secondary px-3 py-1.5 text-sm">
      <SquarePen className="size-4 shrink-0 text-content-brand-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate" title={subject}>
        {t('Unfinished message')}: <bdi>{subject || t('(no subject)')}</bdi>
      </span>
      <Button size="sm" variant="secondary" onClick={onContinue}>{t('Continue writing')}</Button>
      {onClose ? <IconButton label={t('Close message')} size="sm" onClick={onClose}><X /></IconButton> : null}
    </div>
  );
}

/** The reply or forward saved earlier for one of these messages, offered again. */
export function KeptReplyBar({ accountId, messages }: { accountId: string; messages: MailMessage[] }) {
  const { composer, openComposer } = useApp();
  const kept = useQuery({
    queryKey: ['local-drafts', accountId],
    queryFn: () => mailCommand('list_local_drafts', { accountId }),
    enabled: Boolean(accountId),
  });
  const draft = kept.data?.drafts?.find((item) => messages.some((message) => message.id === item.replyTo));
  const source = draft && messages.find((message) => message.id === draft.replyTo);
  if (!draft || !source || composer) return null;
  return (
    <ComposerBar
      subject={draft.subject}
      onContinue={() => openComposer({ inline: true, sourceMessageId: source.id, draft, originalText: source.body.text ?? source.content.text })}
    />
  );
}

/**
 * The one composer of the window. It stays mounted while the user moves around,
 * so what was typed is never lost; only where it is drawn changes.
 */
export function ComposerHost({ host }: { host: HTMLElement }) {
  const { composer, closeComposer, composerQueued, cancelQueuedComposer } = useApp();
  if (!composer || composer.popout) return null;
  return (
    <Mounted
      key={composer.key}
      host={host}
      composer={composer}
      closeComposer={closeComposer}
      replacing={composerQueued}
      onKeepEditing={cancelQueuedComposer}
    />
  );
}

function Mounted({ host, composer, closeComposer, replacing, onKeepEditing }: {
  host: HTMLElement;
  composer: NonNullable<ReturnType<typeof useApp>['composer']>;
  closeComposer: () => void;
  replacing: boolean;
  onKeepEditing: () => void;
}) {
  const away = useComposerAway();
  const [subject, setSubject] = useState(composer.draft.subject);
  const handle = useRef<{ requestClose: () => void } | null>(null);
  const shared = {
    initial: composer.draft,
    originalText: composer.originalText,
    onClose: closeComposer,
    replacing,
    onKeepEditing: () => {
      // Back to the message being kept, if the user had moved away from it.
      if (away && composer.inline) navigate((composer.origin ?? '').replace(/^#/, '') || '/mail/f-inbox');
      onKeepEditing();
    },
  };
  if (!composer.inline) return <ComposerDialog {...shared} />;
  return (
    <>
      {createPortal(<Composer {...shared} inline handle={handle} onSubjectChange={setSubject} />, host)}
      {away ? (
        <ComposerBar
          subject={subject}
          onContinue={() => navigate((composer.origin ?? '').replace(/^#/, '') || '/mail/f-inbox')}
          onClose={() => handle.current?.requestClose()}
        />
      ) : null}
    </>
  );
}
