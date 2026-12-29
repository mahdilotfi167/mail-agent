import { useMemo, useState } from 'react';
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import type { CalendarEvent } from '@/api/types';
import { useApp } from '@/app/app-context';
import { useSettings } from '@/app/settings-context';
import { useI18n } from '@/i18n/i18n';
import { navigate, useRoute } from '@/router';
import { useCalendarActions, useCalendarEvents } from '@/data/hooks';
import { addDays, sameDay, startOfWeek } from '@/i18n/format';
import { useMemo as useMemoAlias } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/tabs';
import { Select } from '@/components/ui/combobox';
import { Checkbox } from '@/components/ui/checkbox';
import { Avatar } from '@/components/ui/avatar';
import type { Contact } from '@/api/types';
import { MailContent } from '@/components/mail/content/mail-content';
import { NoteButton } from '@/components/notes/note-dialog';
import { MailErrorBoundary } from '@/components/states/error-boundary';
import { RecipientField } from '@/components/composer/recipient-field';
import { toLocalInput } from './calendar-utils';
import { addMonth, fromWall, sameMonth, startOfMonth } from '@/lib/time';

type View = 'day' | 'work-week' | 'week' | 'month' | 'agenda';

const WORK_START = 8;
const WORK_END = 20;
const HOUR_PX = 48;

export function CalendarView() {
  const { t, wall, wallDate, system, timeZone } = useI18n();
  const { settings } = useSettings();
  const route = useRoute();
  const { activeAccountId, calendars, toast } = useApp();
  const actions = useCalendarActions();
  const [anchor, setAnchor] = useState(() => wall(new Date()));
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [editor, setEditor] = useState<{ event?: CalendarEvent; start?: Date } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set(calendars.filter((calendar) => !calendar.visible).map((calendar) => calendar.id)));

  const view: View = route.name === 'calendar' ? (route.view as View) : 'week';
  const weekStartsOn = settings.language === 'fa' ? 6 : 1;

  const range = useMemo(() => {
    if (view === 'day') return { start: new Date(anchor), end: addDays(anchor, 1) };
    if (view === 'month') {
      const start = startOfWeek(startOfMonth(anchor, system), weekStartsOn);
      return { start, end: addDays(start, 42) };
    }
    if (view === 'agenda') return { start: new Date(anchor), end: addDays(anchor, 30) };
    const start = startOfWeek(anchor, weekStartsOn);
    const days = view === 'work-week' ? 5 : 7;
    return { start, end: addDays(start, days) };
  }, [anchor, view, weekStartsOn, system]);

  const eventsQuery = useCalendarEvents(activeAccountId, fromWall(range.start, timeZone), fromWall(range.end, timeZone));
  const visibleEvents = (eventsQuery.data?.events ?? []).filter((event) => !hidden.has(event.calendarId));

  const days = view === 'day' ? [new Date(anchor)] : view === 'work-week' ? Array.from({ length: 5 }, (_, index) => addDays(startOfWeek(anchor, weekStartsOn), index)) : Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor, weekStartsOn), index));

  const move = (direction: -1 | 1) => {
    if (view === 'day') setAnchor((current) => addDays(current, direction));
    else if (view === 'month') setAnchor((current) => addMonth(current, direction, system));
    else setAnchor((current) => addDays(current, direction * 7));
  };

  const title =
    view === 'day'
      ? wallDate(anchor, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
      : view === 'month'
        ? wallDate(anchor, { month: 'long', year: 'numeric' })
        : `${wallDate(range.start, { month: 'short', day: 'numeric' })} – ${wallDate(addDays(range.end, -1), { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const saveEvent = async (input: Omit<CalendarEvent, 'id'> & { id?: string }) => {
    try {
      await actions.save.mutateAsync({ accountId: activeAccountId, event: input });
      setEditor(null);
      toast(t('Saved'));
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-default-primary">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border-default-secondary px-4">
        <h1 className="min-w-0 truncate text-lg font-medium">{title}</h1>
        <div className="ms-auto flex items-center gap-1">
          <IconButton label={t('Back')} onClick={() => move(-1)} size="sm"><ChevronLeft data-mirror-rtl /></IconButton>
          <Button variant="secondary" size="sm" onClick={() => setAnchor(wall(new Date()))}>{t('Today')}</Button>
          <IconButton label={t('Next')} onClick={() => move(1)} size="sm"><ChevronRight data-mirror-rtl /></IconButton>
          <SegmentedControl
            value={view}
            onChange={(next) => navigate(`/calendar/${next}/${anchor.toISOString().slice(0, 10)}`)}
            label={t('View')}
            className="ms-2"
            options={[
              { value: 'day', label: t('Day') },
              { value: 'work-week', label: t('Work week') },
              { value: 'week', label: t('Week') },
              { value: 'month', label: t('Month') },
              { value: 'agenda', label: t('Agenda') },
            ]}
          />
          <Button variant="primary" size="sm" className="ms-2" onClick={() => setEditor({ start: new Date(anchor) })}><CalendarPlus className="size-4" /> {t('New event')}</Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 flex-col gap-4 overflow-y-auto border-e border-border-default-secondary p-3 xl:flex">
          <MiniMonth anchor={anchor} onSelect={setAnchor} onPrev={() => move(-1)} onNext={() => move(1)} />
          <div>
            <div className="mb-1 px-1 text-2xs font-medium uppercase tracking-wide text-content-default-secondary">{t('Calendar')}</div>
            {calendars.map((calendar) => (
              <label key={calendar.id} className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-surface-hover">
                <Checkbox checked={!hidden.has(calendar.id)} onCheckedChange={(value) => setHidden((current) => {
                  const next = new Set(current);
                  if (value) next.delete(calendar.id);
                  else next.add(calendar.id);
                  return next;
                })} />
                <span className="size-2.5 rounded-full" style={{ background: `var(--cat-${calendar.color}-solid)` }} aria-hidden="true" />
                <span className="truncate">{t(calendar.name)}</span>
              </label>
            ))}
          </div>
        </aside>

        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          {view === 'month' ? (
            <MonthGrid
              anchor={anchor}
              days={Array.from({ length: 42 }, (_, index) => addDays(range.start, index))}
              events={visibleEvents}
              onOpenEvent={setSelectedEvent}
              onCreate={(start) => setEditor({ start })}
            />
          ) : view === 'agenda' ? (
            <Agenda days={days} events={visibleEvents} onOpenEvent={setSelectedEvent} />
          ) : (
            <WeekGrid days={days} events={visibleEvents} onOpenEvent={setSelectedEvent} onCreate={(start) => setEditor({ start })} onMoveEvent={(event, start) => void saveEvent({ ...event, start: start.toISOString(), end: new Date(start.getTime() + (Date.parse(event.end) - Date.parse(event.start))).toISOString() })} />
          )}
        </div>
      </div>

      <EventDialog
        open={Boolean(selectedEvent)}
        event={selectedEvent ?? undefined}
        onClose={() => setSelectedEvent(null)}
        onEdit={() => { setEditor({ event: selectedEvent ?? undefined }); setSelectedEvent(null); }}
        onDelete={async () => {
          if (!selectedEvent) return;
          await actions.remove.mutateAsync({ accountId: activeAccountId, eventId: selectedEvent.id });
          setSelectedEvent(null);
          toast(t('Deleted'));
        }}
      />
      <EventEditor open={Boolean(editor)} event={editor?.event} start={editor?.start} onClose={() => setEditor(null)} onSave={(event) => void saveEvent(event)} calendars={calendars} />
    </div>
  );
}

function WeekGrid({
  days,
  events,
  onOpenEvent,
  onCreate,
  onMoveEvent,
}: {
  days: Date[];
  events: CalendarEvent[];
  onOpenEvent: (event: CalendarEvent) => void;
  onCreate: (start: Date) => void;
  onMoveEvent: (event: CalendarEvent, start: Date) => void;
}) {
  const { t, wall, wallDate, timeZone } = useI18n();
  const now = wall(new Date());
  const hours = Array.from({ length: WORK_END - WORK_START }, (_, index) => WORK_START + index);
  const gridRef = { current: null as HTMLDivElement | null };

  const openAt = (day: Date, event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = event.clientY - rect.top;
    const hour = Math.floor(offset / HOUR_PX);
    const start = new Date(day);
    start.setHours(WORK_START + hour, 0, 0, 0);
    onCreate(start);
  };

  return (
    <div className="min-w-[720px]">
      <div className="sticky top-0 z-10 flex border-b border-border-default-secondary bg-surface-default-primary">
        <div className="w-14 shrink-0" />
        {days.map((day) => (
          <div key={day.toISOString()} className={cn('flex min-w-0 flex-1 flex-col items-center justify-center border-s border-border-default-secondary py-1.5', sameDay(day, now) && 'bg-surface-selected')}>
            <span className="text-2xs text-content-default-secondary">{wallDate(day, { weekday: 'short' })}</span>
            <span className={cn('flex size-7 items-center justify-center rounded-full text-sm', sameDay(day, now) ? 'bg-surface-brand-primary font-medium text-content-brand-on-primary' : 'text-content-default-primary')}>{wallDate(day, { day: 'numeric' })}</span>
          </div>
        ))}
      </div>
      <div className="flex border-b border-border-default-secondary">
        <div className="w-14 shrink-0 py-1 text-center text-2xs text-content-default-secondary">{t('All day')}</div>
        {days.map((day) => {
          const allDay = events.filter((event) => event.allDay && sameDay(dayOf(event, wall), day));
          return (
            <div key={day.toISOString()} className="min-h-7 min-w-0 flex-1 border-s border-border-default-secondary p-0.5">
              {allDay.map((event) => <EventPill key={event.id} event={event} onClick={() => onOpenEvent(event)} />)}
            </div>
          );
        })}
      </div>
      <div className="flex">
        <div className="w-14 shrink-0">
          {hours.map((hour) => (
            <div key={hour} className="border-b border-border-default-secondary pe-1 text-end text-2xs text-content-default-secondary" style={{ height: HOUR_PX }}>
              <span className="relative -top-2">{wallDate(new Date(2026, 0, 1, hour), { hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          ))}
        </div>
        {days.map((day) => (
          <div key={day.toISOString()} className="relative min-w-0 flex-1 border-s border-border-default-secondary">
            {hours.map((hour, index) => (
              <div key={hour} className={cn('border-b border-border-default-secondary', hour >= 9 && hour < 17 ? 'bg-surface-default-primary' : 'bg-surface-default-secondary/40')} style={{ height: HOUR_PX }} onClick={(event) => { const start = new Date(day); start.setHours(hour, 0, 0, 0); onCreate(start); }} />
            ))}
            {events.filter((event) => !event.allDay && sameDay(dayOf(event, wall), day)).map((event) => {
              const start = wall(event.start);
              const end = wall(event.end);
              const top = ((start.getHours() + start.getMinutes() / 60) - WORK_START) * HOUR_PX;
              const height = Math.max(20, ((end.getTime() - start.getTime()) / 3_600_000) * HOUR_PX - 2);
              return <EventBlock key={event.id} event={event} top={top} height={height} onClick={() => onOpenEvent(event)} onDrop={(dropped) => onMoveEvent(event, dropped)} />;
            })}
            {sameDay(day, now) && now.getHours() >= WORK_START && now.getHours() < WORK_END ? (
              <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: ((now.getHours() + now.getMinutes() / 60) - WORK_START) * HOUR_PX }}>
                <span className="size-2 rounded-full bg-[var(--now-line)]" />
                <span className="h-0.5 flex-1 bg-[var(--now-line)]" />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function EventBlock({ event, top, height, onClick, onDrop }: { event: CalendarEvent; top: number; height: number; onClick: () => void; onDrop: (start: Date) => void }) {
  const { t, time } = useI18n();
  const color = categoryOf(event.calendarId);
  return (
    <div
      draggable
      onDragStart={(native) => native.dataTransfer.setData('application/x-mailagent-event', event.id)}
      onDragOver={(native) => { if (native.dataTransfer.types.includes('application/x-mailagent-event')) native.preventDefault(); }}
      onDrop={(native) => {
        native.preventDefault();
        const original = new Date(event.start);
        onDrop(original);
      }}
      onClick={(native) => { native.stopPropagation(); onClick(); }}
      className={cn('absolute inset-x-0.5 z-[2] cursor-pointer overflow-hidden rounded-md border-s-[3px] px-1.5 py-0.5 text-xs shadow-sm hover:shadow-popover', event.declined && 'opacity-50 line-through', event.tentative && 'opacity-80')}
      style={{
        top,
        height,
        background: `var(--cat-${color}-tint)`,
        color: `var(--cat-${color}-text)`,
        borderInlineStartColor: `var(--cat-${color}-solid)`,
        backgroundImage: event.tentative ? `repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in oklab, var(--cat-${color}-solid) 15%, transparent) 6px 10px)` : undefined,
      }}
    >
      <div className="truncate font-medium">{event.title}</div>
      <div className="truncate text-2xs opacity-80">{time(event.start)}–{time(event.end)}{event.location ? ` · ${event.location}` : ''}</div>
    </div>
  );
}

function EventPill({ event, onClick }: { event: CalendarEvent; onClick: () => void }) {
  const color = categoryOf(event.calendarId);
  return (
    <button type="button" onClick={onClick} className="mb-0.5 flex h-4 w-full items-center gap-1 truncate rounded px-1 text-2xs" style={{ background: `var(--cat-${color}-tint)`, color: `var(--cat-${color}-text)` }}>
      <span className="size-1 rounded-full" style={{ background: `var(--cat-${color}-solid)` }} />
      <span className="truncate">{event.title}</span>
    </button>
  );
}

function MonthGrid({ anchor, days, events, onOpenEvent, onCreate }: { anchor: Date; days: Date[]; events: CalendarEvent[]; onOpenEvent: (event: CalendarEvent) => void; onCreate: (start: Date) => void }) {
  const { wall, wallDate, system } = useI18n();
  const [preview, setPreview] = useState<Date | null>(null);
  return (
    <div className="min-w-[720px]">
      <div className="grid grid-cols-7 border-b border-border-default-secondary">
        {Array.from({ length: 7 }, (_, index) => days[index]!).map((day) => (
          <div key={day.toISOString()} className="border-s border-border-default-secondary px-2 py-1 text-center text-2xs text-content-default-secondary first:border-s-0">{wallDate(day, { weekday: 'short' })}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const dayEvents = events.filter((event) => sameDay(dayOf(event, wall), day)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
          const isToday = sameDay(day, wall(new Date()));
          const outside = !sameMonth(day, anchor, system);
          return (
            <div key={day.toISOString()} onClick={() => onCreate(day)} className={cn('min-h-[110px] border-b border-s border-border-default-secondary p-1 first:border-s-0', outside && 'bg-surface-default-secondary/30')}>
              <div className={cn('mb-1 flex size-6 items-center justify-center rounded-full text-xs', isToday ? 'bg-surface-brand-primary font-medium text-content-brand-on-primary' : outside ? 'text-content-default-tertiary' : 'text-content-default-secondary')}>{wallDate(day, { day: 'numeric' })}</div>
              <div className="space-y-0.5">
                {dayEvents.slice(0, 3).map((event) => <EventPill key={event.id} event={event} onClick={() => onOpenEvent(event)} />)}
                {dayEvents.length > 3 ? <div className="px-1 text-2xs text-content-default-secondary">+{dayEvents.length - 3}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Agenda({ days, events, onOpenEvent }: { days: Date[]; events: CalendarEvent[]; onOpenEvent: (event: CalendarEvent) => void }) {
  const { t, time, wall, wallDate } = useI18n();
  const grouped = days.map((day) => ({ day, events: events.filter((event) => sameDay(dayOf(event, wall), day)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)) })).filter((group) => group.events.length > 0);
  if (grouped.length === 0) return <div className="p-6 text-center text-sm text-content-default-secondary">{t('No events')}</div>;
  return (
    <div className="mx-auto max-w-[760px] p-4">
      {grouped.map((group) => (
        <section key={group.day.toISOString()} className="mb-4">
          <h2 className="mb-1 text-sm font-medium">{wallDate(group.day, { weekday: 'long' })} · {wallDate(group.day, { month: 'short', day: 'numeric' })}</h2>
          <div className="divide-y divide-border-default-secondary rounded-xl border border-border-default-secondary">
            {group.events.map((event) => {
              const color = categoryOf(event.calendarId);
              return (
                <button key={event.id} type="button" onClick={() => onOpenEvent(event)} className="flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-surface-hover">
                  <span className="h-8 w-1 rounded-full" style={{ background: `var(--cat-${color}-solid)` }} />
                  <span className="w-24 shrink-0 text-xs text-content-default-secondary">{event.allDay ? t('All day') : `${time(event.start)}–${time(event.end)}`}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{event.title}</span>
                  {event.location ? <span className="shrink-0 text-xs text-content-default-secondary">{event.location}</span> : null}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function MiniMonth({ anchor, onSelect, onPrev, onNext }: { anchor: Date; onSelect: (date: Date) => void; onPrev: () => void; onNext: () => void }) {
  const { wall, wallDate, system } = useI18n();
  const { settings } = useSettings();
  const start = startOfWeek(startOfMonth(anchor, system), settings.language === 'fa' ? 6 : 1);
  const days = Array.from({ length: 42 }, (_, index) => addDays(start, index));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <IconButton label="Previous" size="sm" onClick={onPrev}><ChevronLeft data-mirror-rtl /></IconButton>
        <span className="text-sm font-medium">{wallDate(anchor, { month: 'long', year: 'numeric' })}</span>
        <IconButton label="Next" size="sm" onClick={onNext}><ChevronRight data-mirror-rtl /></IconButton>
      </div>
      <div className="grid grid-cols-7 text-center text-2xs text-content-default-secondary">
        {Array.from({ length: 7 }, (_, index) => <div key={index}>{wallDate(days[index]!, { weekday: 'narrow' })}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((day) => (
          <button key={day.toISOString()} type="button" onClick={() => onSelect(day)} className={cn('mx-auto flex size-6 items-center justify-center rounded-full text-xs', sameDay(day, wall(new Date())) ? 'bg-surface-brand-primary font-medium text-content-brand-on-primary' : !sameMonth(day, anchor, system) ? 'text-content-default-tertiary' : 'hover:bg-surface-hover')}>
            {wallDate(day, { day: 'numeric' })}
          </button>
        ))}
      </div>
    </div>
  );
}

export function EventDialog({ open, event, onClose, onEdit, onDelete }: { open: boolean; event?: CalendarEvent; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const { t, date, wallDate, time, bdi } = useI18n();
  const { activeAccountId, openComposer } = useApp();
  const { dark } = useSettings();
  if (!event) return null;
  const body = event.content ?? (event.notes ? { text: event.notes, split: 'none' as const, quoted: [] } : null);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent width={520}>
        <DialogHeader title={event.title} description={event.allDay ? wallDate(new Date(event.start), { weekday: 'long', month: 'long', day: 'numeric' }) : `${date(event.start, { weekday: 'long', month: 'long', day: 'numeric' })} · ${time(event.start)}–${time(event.end)}`} onClose={onClose} closeLabel={t('Close')} />
        <div className="space-y-2 px-6 py-4 text-sm">
          {event.location ? <div className="flex items-center gap-2"><MapPin className="size-4 text-content-default-secondary" />{event.location}</div> : null}
          {event.attendees?.length ? (
            <div className="flex items-start gap-2">
              <Users className="mt-0.5 size-4 text-content-default-secondary" />
              <div className="flex flex-wrap gap-1">{event.attendees.map((person) => <span key={person.email} className="inline-flex items-center gap-1 rounded-full bg-surface-default-secondary px-1.5 py-0.5 text-xs"><Avatar name={person.name} email={person.email} size={16} />{bdi(person.name)}</span>)}</div>
            </div>
          ) : null}
          {event.onlineUrl ? <a href={event.onlineUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-content-brand-primary"><Video className="size-4" />{t('Join')}</a> : null}
          <NoteButton key={event.id} noteKey={`event:${event.id}`} title={event.title} context={{ items: [{ kind: 'event', id: event.id }] }} onAsk={onClose} />
          {body ? (
            <div className="max-h-[50vh] overflow-y-auto pt-1" data-testid="event-body">
              <MailErrorBoundary text={body.text}>
                <MailContent
                  accountId={activeAccountId}
                  messageId={event.id}
                  content={body}
                  attachments={[]}
                  theme={dark ? 'dark' : 'light'}
                  onMailto={(href) => {
                    try {
                      const to: Contact[] = decodeURIComponent(new URL(href).pathname)
                        .split(',')
                        .map((address) => address.trim())
                        .filter(Boolean)
                        .map((email) => ({ name: email, email }));
                      onClose();
                      openComposer({ draft: { accountId: activeAccountId, to, cc: [], bcc: [], subject: '', body: '', attachments: [], kind: 'new' } });
                    } catch { /* ignore a malformed link */ }
                  }}
                />
              </MailErrorBoundary>
            </div>
          ) : null}
          {event.response && event.response !== 'needs-action' ? <Badge tone={event.response === 'accepted' ? 'positive' : 'warning'}>{t(event.response === 'accepted' ? 'Accept' : event.response === 'declined' ? 'Decline' : 'Tentative')}</Badge> : null}
        </div>
        <DialogFooter>
          <Button variant="destructive" onClick={onDelete}><Trash2 className="size-4" /> {t('Delete')}</Button>
          <Button variant="primary" onClick={onEdit}>{t('Edit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EventEditor({ open, event, start, onClose, onSave, calendars }: { open: boolean; event?: CalendarEvent; start?: Date; onClose: () => void; onSave: (event: Omit<CalendarEvent, 'id'> & { id?: string }) => void; calendars: { id: string; name: string; color: string; primary?: boolean }[] }) {
  const { t, wall, timeZone } = useI18n();
  const { accounts, activeAccountId } = useApp();
  const accountEmail = accounts.find((item) => item.id === activeAccountId)?.email;
  const [title, setTitle] = useState('');
  const [startValue, setStartValue] = useState('');
  const [endValue, setEndValue] = useState('');
  const [allDay, setAllDay] = useState(false);
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [calendarId, setCalendarId] = useState(calendars[0]?.id ?? 'cal-work');
  const [attendees, setAttendees] = useState<Contact[]>([]);
  const [onlineUrl, setOnlineUrl] = useState('');
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = `${event?.id ?? 'new'}-${start?.toISOString() ?? ''}`;
  if (open && initialized !== key) {
    setInitialized(key);
    const from = event ? dayOf(event, wall) : start ?? wall(new Date());
    const to = event ? (event.allDay ? new Date(event.end) : wall(event.end)) : new Date(from.getTime() + 3_600_000);
    setTitle(event?.title ?? '');
    setStartValue(toLocalInput(from));
    setEndValue(toLocalInput(to));
    setAllDay(Boolean(event?.allDay));
    setLocation(event?.location ?? '');
    setNotes(event?.notes ?? '');
    setCalendarId(event?.calendarId ?? calendars[0]?.id ?? 'cal-work');
    setAttendees(event?.attendees ?? []);
    setOnlineUrl(event?.onlineUrl ?? '');
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent width={640}>
        <DialogHeader title={event ? t('Edit') : t('New event')} onClose={onClose} closeLabel={t('Close')} />
        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-6 py-4">
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t('Title')} autoFocus />
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs text-content-default-secondary"><span>{t('Start')}</span><Input type="datetime-local" value={startValue} onChange={(event) => setStartValue(event.target.value)} /></label>
            <label className="space-y-1 text-xs text-content-default-secondary"><span>{t('End')}</span><Input type="datetime-local" value={endValue} onChange={(event) => setEndValue(event.target.value)} /></label>
          </div>
          {timeZone ? <div className="text-2xs text-content-default-secondary">{t('Time zone')}: <span dir="ltr">{timeZone}</span></div> : null}
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={allDay} onCheckedChange={(value) => setAllDay(Boolean(value))} /> {t('All day')}</label>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1 text-xs text-content-default-secondary">
              <span>{t('Calendar')}</span>
              <Select
                label={t('Calendar')}
                value={calendarId}
                onChange={setCalendarId}
                options={calendars.map((calendar) => ({ value: calendar.id, label: t(calendar.name) }))}
                className="w-full"
              />
            </div>
            <label className="space-y-1 text-xs text-content-default-secondary"><span>{t('Location')}</span><Input value={location} onChange={(event) => setLocation(event.target.value)} /></label>
          </div>
          <div className="space-y-1">
            <span className="text-xs text-content-default-secondary">{t('Attendees')}</span>
            <RecipientField id="event-attendees" accountEmail={accountEmail} label="Attendees" value={attendees} onChange={setAttendees} />
          </div>
          <label className="space-y-1 text-xs text-content-default-secondary"><span>{t('Online link')}</span><Input value={onlineUrl} onChange={(event) => setOnlineUrl(event.target.value)} dir="ltr" /></label>
          <label className="space-y-1 text-xs text-content-default-secondary"><span>{t('Notes')}</span><Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} /></label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" disabled={!title.trim() || !startValue || !endValue} onClick={() => onSave({
            id: event?.id,
            calendarId,
            title,
            start: fromWall(new Date(startValue), allDay ? undefined : timeZone).toISOString(),
            end: fromWall(new Date(endValue), allDay ? undefined : timeZone).toISOString(),
            allDay,
            location: location || undefined,
            notes: notes || undefined,
            attendees,
            onlineUrl: onlineUrl || undefined,
            tentative: event?.tentative,
            declined: event?.declined,
            response: event?.response,
          })}>{t('Save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** An all-day event is a date, not an instant, so it is not moved between zones. */
function dayOf(event: CalendarEvent, wall: (value: string) => Date): Date {
  return event.allDay ? new Date(event.start) : wall(event.start);
}

function categoryOf(calendarId: string): string {
  if (calendarId === 'cal-personal') return 'green';
  if (calendarId === 'cal-birthdays') return 'orange';
  return 'blue';
}
