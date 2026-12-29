import type { ConversationSummary } from '@/api/types';
import { calendarDate, sameMonth, toWall, type CalendarSystem } from '@/lib/time';

export type MessageRow =
  | { type: 'group'; key: string; label: string }
  | { type: 'item'; item: ConversationSummary };

/** How dates are read and written; see `useI18n`. */
export interface GroupDates {
  timeZone?: string;
  system: CalendarSystem;
  wallDate: (value: Date, options: Intl.DateTimeFormatOptions) => string;
}

const deviceDates: GroupDates = {
  system: 'gregorian',
  wallDate: (value, options) => new Intl.DateTimeFormat(undefined, options).format(value),
};

export function dateGroup(value: string, t: (key: string) => string, now = new Date(), dates = deviceDates): { key: string; label: string } {
  const date = toWall(value, dates.timeZone);
  const today = toWall(now, dates.timeZone);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.floor((start.getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000);
  if (diff <= 0) return { key: 'today', label: t('Today') };
  if (diff === 1) return { key: 'yesterday', label: t('Yesterday') };
  if (diff < 7) return { key: 'week', label: t('Earlier this week') };
  if (diff < 14) return { key: 'last-week', label: t('Last week') };
  if (sameMonth(date, today, dates.system)) return { key: 'month', label: t('Earlier this month') };
  const { year, month } = calendarDate(date, dates.system);
  return { key: `${year}-${month}`, label: dates.wallDate(date, { month: 'long', year: 'numeric' }) };
}

/**
 * The identity of a row in the virtualized list. Measured heights are cached by
 * this key, so it must belong to the row itself. The library's default is the
 * row's position, which hands a new message at the top the heights of whatever
 * row used to sit there and draws rows over each other until they are measured
 * again.
 */
export function rowKey(row: MessageRow | undefined, index: number): string | number {
  if (!row) return index;
  return row.type === 'group' ? `g-${row.key}` : row.item.id;
}

/**
 * Insert a date header whenever the group changes. Header keys are unique even
 * when the same group comes back later in the list, because rows are keyed by
 * them and duplicate keys make a virtualized list reuse and overlap rows.
 */
export function buildRows(items: ConversationSummary[], t: (key: string) => string, now = new Date(), dates?: GroupDates): MessageRow[] {
  const rows: MessageRow[] = [];
  let last: string | null = null;
  for (const item of items) {
    const group = dateGroup(item.receivedAt, t, now, dates);
    if (group.key !== last) {
      rows.push({ type: 'group', key: `${group.key}@${item.id}`, label: group.label });
      last = group.key;
    }
    rows.push({ type: 'item', item });
  }
  return rows;
}

/**
 * The date header that should stay pinned at the top of the list: the last
 * header at or above the first visible row. `undefined` before the first one.
 */
export function activeStickyIndex(rows: readonly MessageRow[], startIndex: number): number | undefined {
  for (let index = Math.min(startIndex, rows.length - 1); index >= 0; index -= 1) {
    if (rows[index]?.type === 'group') return index;
  }
  return undefined;
}

/**
 * The rows to render for a visible range. The pinned header is always included,
 * even when it has scrolled far above the window, because a sticky element
 * only works while it is in the DOM. Indexes stay sorted and unique.
 */
export function withStickyIndex(indexes: readonly number[], sticky: number | undefined): number[] {
  if (sticky === undefined || indexes.includes(sticky)) return [...indexes];
  return [sticky, ...indexes].sort((a, b) => a - b);
}
