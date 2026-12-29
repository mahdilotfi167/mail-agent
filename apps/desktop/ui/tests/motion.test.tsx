import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Dock } from '@/components/shell/dock';
import { MOTION, usePresence, usePresenceList } from '@/lib/motion';

const css = readFileSync(resolve(__dirname, '../src/styles/index.css'), 'utf8');

function reduceMotion(on: boolean) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    ...original(query),
    matches: on && /prefers-reduced-motion: reduce/.test(query),
  })) as typeof window.matchMedia;
  return () => { window.matchMedia = original; };
}

describe('usePresence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays mounted, flagged as leaving, until the exit has played', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open), { initialProps: { open: true } });
    expect(result.current).toMatchObject({ mounted: true, leaving: false, entering: false });

    rerender({ open: false });
    expect(result.current).toMatchObject({ mounted: true, leaving: true });
    act(() => { vi.advanceTimersByTime(MOTION.panelOut - 10); });
    expect(result.current.mounted).toBe(true);
    act(() => { vi.advanceTimersByTime(60); });
    expect(result.current).toMatchObject({ mounted: false, leaving: false });
  });

  it('plays an entrance only when opened after start-up, and only for its length', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open), { initialProps: { open: false } });
    expect(result.current.mounted).toBe(false);
    rerender({ open: true });
    expect(result.current).toMatchObject({ mounted: true, entering: true, leaving: false });
    act(() => { vi.advanceTimersByTime(MOTION.panelIn + 60); });
    expect(result.current.entering).toBe(false);
    expect(result.current.mounted).toBe(true);
  });

  it('does not slide a panel in that was already open when the app started', () => {
    const { result } = renderHook(() => usePresence(true));
    expect(result.current.entering).toBe(false);
  });

  it('reopening during the exit cancels it', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open), { initialProps: { open: true } });
    rerender({ open: false });
    act(() => { vi.advanceTimersByTime(60); });
    rerender({ open: true });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current).toMatchObject({ mounted: true, leaving: false });
  });

  it('removes it at once when the user prefers reduced motion', () => {
    const restore = reduceMotion(true);
    const { result, rerender } = renderHook(({ open }) => usePresence(open), { initialProps: { open: true } });
    rerender({ open: false });
    expect(result.current.mounted).toBe(false);
    restore();
  });
});

describe('usePresenceList', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a removed entry in its place for the fade, then drops it', () => {
    const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' };
    const { result, rerender } = renderHook(({ items }) => usePresenceList(items), { initialProps: { items: [a, b, c] } });
    rerender({ items: [a, c] });
    expect(result.current.map((entry) => [entry.item.id, entry.leaving])).toEqual([['a', false], ['b', true], ['c', false]]);
    act(() => { vi.advanceTimersByTime(MOTION.fadeOut + 60); });
    expect(result.current.map((entry) => entry.item.id)).toEqual(['a', 'c']);
  });

  it('shows an added entry at once and loses nothing when two go together', () => {
    const a = { id: 'a' }, b = { id: 'b' };
    const { result, rerender } = renderHook(({ items }) => usePresenceList(items), { initialProps: { items: [a] } });
    rerender({ items: [a, b] });
    expect(result.current.map((entry) => [entry.item.id, entry.leaving])).toEqual([['a', false], ['b', false]]);
    rerender({ items: [] });
    expect(result.current.every((entry) => entry.leaving)).toBe(true);
    act(() => { vi.advanceTimersByTime(MOTION.fadeOut + 60); });
    expect(result.current).toEqual([]);
  });
});

describe('Dock', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const panel = (open: boolean, mode: 'docked' | 'overlay' = 'docked', onScrimClick?: () => void) => (
    <Dock open={open} mode={mode} edge="end" width={400} className="flex" onScrimClick={onScrimClick}>
      <button type="button">Inside</button>
    </Dock>
  );

  it('grows a docked panel in, and shrinks it out while it is inert and hidden from assistive technology', () => {
    const { container, rerender } = render(panel(false));
    expect(container.querySelector('[data-dock]')).toBeNull();

    rerender(panel(true));
    let dock = container.querySelector<HTMLElement>('[data-dock]')!;
    expect(dock).toHaveClass('animate-dock-in');
    expect(dock.style.getPropertyValue('--dock-w')).toBe('400px');

    act(() => { vi.advanceTimersByTime(MOTION.panelIn + 60); });
    dock = container.querySelector<HTMLElement>('[data-dock]')!;
    expect(dock).not.toHaveClass('animate-dock-in');

    rerender(panel(false));
    dock = container.querySelector<HTMLElement>('[data-dock]')!;
    expect(dock).toHaveClass('animate-dock-out');
    expect(dock).toHaveAttribute('inert');
    expect(dock).toHaveAttribute('aria-hidden', 'true');
    act(() => { vi.advanceTimersByTime(MOTION.panelOut + 60); });
    expect(container.querySelector('[data-dock]')).toBeNull();
  });

  it('slides an overlay in from its edge, with a scrim that fades and closes it when clicked', () => {
    const close = vi.fn();
    const { container, rerender } = render(panel(false, 'overlay', close));
    rerender(panel(true, 'overlay', close));
    expect(container.querySelector('[data-dock]')).toHaveClass('animate-slide-in-end');
    const scrim = container.querySelector<HTMLElement>('[data-dock-scrim]')!;
    expect(scrim).toHaveClass('animate-fade-in');
    fireEvent.click(scrim);
    expect(close).toHaveBeenCalledTimes(1);

    rerender(panel(false, 'overlay', close));
    expect(container.querySelector('[data-dock]')).toHaveClass('animate-slide-out-end');
    expect(container.querySelector('[data-dock-scrim]')).toHaveClass('animate-fade-out');
  });

  it('does not animate a panel that is open at start-up', () => {
    const { container } = render(panel(true));
    const dock = container.querySelector('[data-dock]')!;
    expect(dock.className).not.toMatch(/animate-/);
    expect(screen.getByRole('button', { name: 'Inside' })).toBeVisible();
  });
});

describe('motion constants match the stylesheet (DESIGN.md §4.5)', () => {
  const duration = (name: string) => {
    const match = css.match(new RegExp(`--animate-${name}:\\s*[\\w-]+\\s+(\\d+)ms`));
    return match ? Number(match[1]) : undefined;
  };

  it('uses the same milliseconds in code and CSS', () => {
    expect(duration('dock-in')).toBe(MOTION.panelIn);
    expect(duration('slide-in-end')).toBe(MOTION.panelIn);
    expect(duration('slide-in-start')).toBe(MOTION.panelIn);
    expect(duration('dock-out')).toBe(MOTION.panelOut);
    expect(duration('slide-out-end')).toBe(MOTION.panelOut);
    expect(duration('slide-out-start')).toBe(MOTION.panelOut);
    expect(duration('fade-out')).toBe(MOTION.fadeOut);
    expect(duration('slide-down')).toBe(MOTION.fadeOut);
  });

  it('exits are never slower than entrances', () => {
    expect(MOTION.panelOut).toBeLessThanOrEqual(MOTION.panelIn);
    expect(MOTION.fadeOut).toBeLessThanOrEqual(MOTION.panelOut);
  });

  it('mirrors overlay slides in right-to-left layouts and honours reduced motion', () => {
    expect(css).toMatch(/:root\[dir='rtl'\][^}]*--dir-sign:\s*-1/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation-duration: 0\.01ms/);
  });

  it('every exit animation has a matching entrance and a keyframe', () => {
    for (const name of ['dock', 'slide-in-end', 'slide-in-start', 'fade', 'slide']) {
      expect(css, name).toContain(`@keyframes ${name === 'dock' ? 'dock-in' : name}`);
    }
    for (const name of ['dock-out', 'slide-out-end', 'slide-out-start', 'fade-out', 'slide-down']) {
      expect(css, name).toContain(`@keyframes ${name}`);
    }
  });
});

describe('popups and toasts leave as well as arrive', () => {
  const read = (file: string) => readFileSync(resolve(__dirname, '../src/components', file), 'utf8');

  it('every popup with an entrance animation has a matching exit for the closed state', () => {
    for (const file of ['ui/tooltip.tsx', 'ui/hover-card.tsx', 'ui/popover.tsx', 'ui/dropdown-menu.tsx', 'ui/context-menu.tsx', 'ui/dialog.tsx']) {
      const source = read(file);
      const entrances = source.match(/animate-(?:fade-in|slide-up)\b/g)?.length ?? 0;
      const exits = source.match(/data-\[state=closed\]:animate-(?:fade-out|slide-down)\b/g)?.length ?? 0;
      expect(entrances, file).toBeGreaterThan(0);
      expect(exits, `${file} has ${entrances} entrances but ${exits} exits`).toBe(entrances);
    }
  });

  it('a dismissed toast fades out where it was, and cannot be used while it does', async () => {
    const { renderApp } = await import('./render');
    const { resetMockRuntime } = await import('@/api/mock');
    localStorage.clear();
    resetMockRuntime();
    renderApp('#/mail/f-inbox');
    await screen.findByRole('region', { name: 'Messages' });
    // Any action that toasts will do: mark the first conversation unread from its context menu.
    const rows = await screen.findAllByRole('option');
    fireEvent.contextMenu(rows[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Archive/ }));
    const toast = await screen.findByText('Archived');
    const card = toast.closest<HTMLElement>('[role="status"]')!;
    expect(card).toHaveClass('animate-slide-up');

    fireEvent.click(within(card).getByRole('button', { name: 'Close' }));
    const leaving = screen.getByText('Archived').closest<HTMLElement>('[role="status"]')!;
    expect(leaving).toHaveClass('animate-slide-down');
    expect(leaving).toHaveAttribute('inert');
    await waitFor(() => expect(screen.queryByText('Archived')).not.toBeInTheDocument(), { timeout: 2000 });
  });
});
