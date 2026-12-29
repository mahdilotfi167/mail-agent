import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { addMonth, agentClock, calendarDate, fromWall, startOfMonth, toWall, zonedIso } from '@/lib/time';
import { buildLocaleTag, formatListTime } from '@/i18n/format';
import { dateGroup } from '@/lib/message-groups';
import { ApprovalCard } from '@/components/approval/approval-card';
import { SettingsProvider } from '@/app/settings-context';
import { I18nProvider } from '@/i18n/i18n';
import { ActionProvider } from '@/app/actions';

const instant = new Date('2026-12-25T22:00:00Z');

describe('time zone', () => {
  it('reads and writes the clock of the chosen zone', () => {
    const wall = toWall(instant, 'Asia/Tehran');
    expect([wall.getDate(), wall.getHours(), wall.getMinutes()]).toEqual([26, 1, 30]);
    expect(fromWall(wall, 'Asia/Tehran').toISOString()).toBe(instant.toISOString());
    expect(zonedIso(instant, 'Asia/Tehran')).toBe('2026-12-26T01:30:00+03:30');
    expect(zonedIso(instant, 'America/New_York')).toBe('2026-12-25T17:00:00-05:00');
  });

  it('shows list times and groups in that zone', () => {
    const now = new Date('2026-12-25T23:00:00Z');
    expect(formatListTime(instant, 'en-US', now, 'Asia/Tehran')).toBe('1:30 AM');
    expect(dateGroup(instant.toISOString(), (key) => key, now, { timeZone: 'Asia/Tehran', system: 'gregorian', wallDate: () => '' }).key).toBe('today');
  });
});

describe('Jalali calendar', () => {
  it('uses Jalali months', () => {
    const wall = new Date(2026, 11, 25, 12);
    expect(calendarDate(wall, 'jalali')).toEqual({ year: 1405, month: 10, day: 4 });
    expect(startOfMonth(wall, 'jalali').getDate()).toBe(22);
    expect(calendarDate(addMonth(wall, 1, 'jalali'), 'jalali')).toEqual({ year: 1405, month: 11, day: 4 });
    expect(calendarDate(addMonth(wall, -1, 'jalali'), 'jalali')).toEqual({ year: 1405, month: 9, day: 4 });
  });

  it('tells the assistant the date in both calendars', () => {
    const clock = agentClock('Asia/Tehran', buildLocaleTag('en', 'jalali'), instant);
    expect(clock.timeZone).toBe('Asia/Tehran');
    expect(clock.now).toBe('2026-12-26T01:30:00+03:30');
    expect(clock.today).toContain('1405');
    expect(clock.today).toContain('December 26, 2026');
  });
});

describe('event approval', () => {
  it('shows when the meeting is, in the chosen zone', () => {
    localStorage.setItem('mailagent:settings:v1', JSON.stringify({ language: 'en', calendar: 'gregorian', timeZone: 'Asia/Tehran' }));
    render(
      <SettingsProvider>
        <I18nProvider>
          <ActionProvider>
            <ApprovalCard
              onDecide={() => undefined}
              approval={{
                id: 'a', op: 'create_event', actionTitle: 'Create calendar event', source: 'Assistant chat',
                requestedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
                risk: 'normal', warnings: [],
                event: { title: 'Grooming', start: '2026-12-27T06:30:00Z', end: '2026-12-27T07:30:00Z', allDay: false },
              }}
            />
          </ActionProvider>
        </I18nProvider>
      </SettingsProvider>,
    );
    const event = screen.getByTestId('approval-event');
    expect(event.textContent).toContain('December 27, 2026');
    expect(event.textContent).toContain('10:00 AM–11:00 AM');
    expect(event.textContent).toContain('Asia/Tehran');
    localStorage.clear();
  });
});
