import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Info, ShieldAlert, ShieldCheck, Users, X } from 'lucide-react';
import type { Approval } from '@/api/types';
import { useI18n } from '@/i18n/i18n';
import { detectDirection } from '@/i18n/direction';
import { deviceTimeZone } from '@/lib/time';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ButtonRow } from '@/components/ui/button-row';
import { RecipientChip } from '@/components/mail/recipient-chip';
import { AttachmentTile } from '@/components/mail/attachment-tile';
import { Diff } from '@/components/notes/note-diff';

function approveLabel(approval: Approval, t: ReturnType<typeof useI18n>['t']): string {
  if (approval.op === 'send' || approval.op === 'send_message') return t('Approve and send');
  if (approval.op === 'save_draft') return t('Approve and save draft');
  if (approval.op === 'move') return t('Approve and move {count}', { count: approval.affected?.length ?? 0 });
  if (approval.op === 'delete') return t('Approve and delete {count}', { count: approval.affected?.length ?? 0 });
  return t('Approve');
}

function approvalIcon(kind: Approval['warnings'][number]['kind']) {
  if (kind === 'external') return AlertTriangle;
  if (kind === 'new-recipient') return Users;
  if (kind === 'invitation') return Check;
  return Info;
}

type DateFormat = (value: Date, options?: Intl.DateTimeFormatOptions) => string;

function eventWhen(
  event: NonNullable<Approval['event']>,
  format: { date: DateFormat; wallDate: DateFormat; time: (value: string) => string },
): string {
  const day: Intl.DateTimeFormatOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  // An all-day event is a date as written, so its zone is not converted.
  if (event.allDay) return format.wallDate(new Date(`${event.start.slice(0, 10)}T12:00:00`), day);
  const start = format.date(new Date(event.start), day);
  const end = format.date(new Date(event.end), day);
  return start === end
    ? `${start} · ${format.time(event.start)}–${format.time(event.end)}`
    : `${start} ${format.time(event.start)} – ${end} ${format.time(event.end)}`;
}

/** One request in the chat: everything that will be done, with the answer. */
export function ApprovalCard({ approval, busy = false, onDecide }: {
  approval: Approval;
  /** Another request is being answered. */
  busy?: boolean;
  onDecide: (decision: 'approve' | 'deny') => void;
}) {
  const { t, bdi, date, wallDate, time, timeZone, number } = useI18n();
  const [ready, setReady] = useState(false);
  const [expired, setExpired] = useState(false);
  const [explanationOpen, setExplanationOpen] = useState(false);

  // A short pause, so a click meant for something else cannot approve.
  useEffect(() => {
    setReady(false);
    const delay = window.setTimeout(() => setReady(true), 1000);
    return () => window.clearTimeout(delay);
  }, [approval.id, approval.changeKey]);

  useEffect(() => {
    const left = Date.parse(approval.expiresAt) - Date.now();
    setExpired(left <= 0);
    if (left <= 0) return;
    const timer = window.setTimeout(() => setExpired(true), left);
    return () => window.clearTimeout(timer);
  }, [approval.expiresAt]);

  const disabled = !ready || busy;

  return (
    <section
      data-testid="approval-card"
      aria-label={`${t('Approval required')}: ${t(approval.actionTitle)}`}
      className="overflow-hidden rounded-xl border border-border-brand-primary bg-surface-default-primary"
    >
      <header className="flex min-h-9 items-center gap-2.5 px-2.5 py-1">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-brand-secondary text-content-brand-primary">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-xs">
          <span className="block font-medium text-content-default-primary" dir={detectDirection(t(approval.actionTitle))}>{t(approval.actionTitle)}</span>
          <span className="block text-2xs text-content-default-secondary">{t('Waiting for your approval')}</span>
        </span>
      </header>

      <div className="space-y-2.5 border-t border-border-default-secondary px-3 py-2.5">
        {approval.warnings.map((warning) => {
          const Icon = approvalIcon(warning.kind);
          return (
            <div
              key={warning.kind + warning.text}
              className={cn(
                'flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs',
                warning.kind === 'external' || warning.kind === 'bulk' || warning.kind === 'cross-thread'
                  ? 'bg-surface-warning-secondary text-content-warning-on-secondary'
                  : warning.kind === 'new-recipient'
                    ? 'bg-surface-special-secondary text-content-special-primary'
                    : 'bg-surface-default-secondary text-content-default-secondary',
              )}
            >
              <Icon className="mt-0.5 size-3.5 shrink-0" />
              <span>{t(warning.text)}</span>
            </div>
          );
        })}

        {approval.event ? (
          <div className="text-xs" data-testid="approval-event">
            <div className="text-sm font-medium" dir={detectDirection(approval.event.title)}>{bdi(approval.event.title)}</div>
            <div className="mt-0.5">{eventWhen(approval.event, { date, wallDate, time })}</div>
            {approval.event.allDay ? <div className="text-content-default-secondary">{t('All day')}</div> : (
              <div className="text-content-default-secondary">{t('Time zone')}: <span dir="ltr">{timeZone ?? deviceTimeZone()}</span></div>
            )}
            {approval.event.location ? <div className="mt-0.5" dir="auto">{approval.event.location}</div> : null}
          </div>
        ) : null}

        {approval.replyingTo ? (
          <Part label={t('Replying to')} testId="approval-replying-to">
            <div className="text-xs" dir={detectDirection(approval.replyingTo.subject)}>{bdi(approval.replyingTo.subject)}</div>
            <div className="text-2xs text-content-default-secondary">
              {bdi(approval.replyingTo.from)} · {date(approval.replyingTo.date, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </div>
          </Part>
        ) : null}

        {approval.recipients?.length ? (
          <Part label={t('To')}>
            <div className="flex flex-wrap gap-1.5">
              {approval.recipients.map((recipient) => (
                <RecipientChip key={recipient.contact.email + recipient.contact.name} contact={recipient.contact} external={recipient.external} newRecipient={recipient.newRecipient} compact />
              ))}
            </div>
          </Part>
        ) : null}

        {approval.subject ? (
          <Part label={t('Subject')}>
            <div className="break-words text-xs" dir={detectDirection(approval.subject)}>{bdi(approval.subject)}</div>
          </Part>
        ) : null}

        {approval.note ? (
          <Part label={approval.note.name}>
            {approval.note.description ? <p className="mb-1.5 text-xs text-content-default-secondary" dir={detectDirection(approval.note.description)}>{approval.note.description}</p> : null}
            <Diff before={approval.note.before} after={approval.note.after} />
          </Part>
        ) : null}

        {approval.body ? (
          <Part label={t(approval.op.endsWith('_category') ? 'Details' : 'Message')}>
            <div className="max-h-48 overflow-y-auto text-xs leading-relaxed">
              {approval.body.split(/\n{2,}/).map((paragraph, index) => (
                <p key={index} className="mb-2 whitespace-pre-wrap break-words last:mb-0" dir={detectDirection(paragraph)}>{paragraph}</p>
              ))}
            </div>
          </Part>
        ) : null}

        {approval.affected?.length ? (
          <Part label={t('Affected messages')}>
            <ul className="space-y-1">
              {approval.affected.slice(0, 25).map((item) => (
                <li key={item.id} className="flex items-center gap-2 text-xs">
                  <span className="max-w-[90px] truncate text-content-default-secondary">{bdi(item.sender)}</span>
                  <span className="min-w-0 flex-1 truncate" title={item.subject} dir={detectDirection(item.subject)}>{bdi(item.subject)}</span>
                </li>
              ))}
            </ul>
            {approval.affected.length > 25 ? <div className="mt-1 text-2xs text-content-default-secondary">{t('and {count} more', { count: number(approval.affected.length - 25) })}</div> : null}
          </Part>
        ) : null}

        {approval.attachments?.length ? (
          <Part label={t('Attachments')}>
            <div className="flex flex-wrap gap-2">
              {approval.attachments.map((attachment) => (
                <AttachmentTile key={attachment.id} attachment={attachment} />
              ))}
            </div>
          </Part>
        ) : null}

        {approval.explanation ? (
          <div>
            <button type="button" aria-expanded={explanationOpen} onClick={() => setExplanationOpen((current) => !current)} className="flex items-center gap-1.5 text-start text-2xs text-content-default-secondary">
              <ChevronDown className={cn('size-3.5 transition-transform', explanationOpen && 'rotate-180')} />
              {t("Agent's explanation")}
            </button>
            {explanationOpen ? (
              <div className="mt-1">
                <div className="mb-1 text-2xs text-content-default-secondary">{t('Written by the assistant. It may be wrong.')}</div>
                <p className="text-xs leading-relaxed" dir={detectDirection(approval.explanation)}>{approval.explanation}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {expired ? (
          <div className="flex items-start gap-2 rounded-lg bg-surface-negative-secondary px-2 py-1.5 text-xs text-content-negative-on-secondary">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
            {t('This approval expired. Ask the assistant again.')}
          </div>
        ) : null}

        <ButtonRow>
          <Button variant="primary" size="sm" disabled={disabled || expired} onClick={() => onDecide('approve')}>
            <ShieldCheck className="size-4" /> {approveLabel(approval, t)}
          </Button>
          {/* An expired request is still answered, so the chat can go on. */}
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => onDecide('deny')}>
            <X className="size-4" /> {t(expired ? 'Dismiss' : 'Deny')}
          </Button>
        </ButtonRow>
      </div>
    </section>
  );
}

function Part({ label, testId, children }: { label: string; testId?: string; children: React.ReactNode }) {
  return (
    <div data-testid={testId}>
      <div className="mb-0.5 text-2xs font-medium text-content-default-secondary">{label}</div>
      {children}
    </div>
  );
}
