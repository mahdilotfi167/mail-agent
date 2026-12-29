import { useEffect, useRef, useState } from 'react';

/**
 * How long each motion lasts, in milliseconds. These match the `--animate-*`
 * durations in `styles/index.css` (DESIGN.md §4.5); a test compares the two.
 */
export const MOTION = {
  panelIn: 220,
  panelOut: 180,
  fadeOut: 120,
} as const;

/** Slack added to a timer so the animation finishes before the node goes. */
const SLACK_MS = 30;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Keeps something on screen long enough to animate out.
 *
 * `mounted` is whether to render it at all. `leaving` is true while it plays
 * its exit, so the caller can switch to an exit animation and make it inert.
 * `entering` is true only for the length of an entrance that was started after
 * the first render: a panel that is open at start-up appears at once, and the
 * class that runs the entrance is gone again once it has finished, so a later
 * layout change does not replay it.
 */
export function usePresence(open: boolean, exitMs: number = MOTION.panelOut) {
  const [mounted, setMounted] = useState(open);
  const [previous, setPrevious] = useState(open);
  const [entering, setEntering] = useState(false);

  // Derived while rendering so the first frame already carries the right state.
  if (previous !== open) {
    setPrevious(open);
    setEntering(open);
  }
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open || !mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs + SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitMs]);

  useEffect(() => {
    if (!entering) return;
    const timer = window.setTimeout(() => setEntering(false), MOTION.panelIn + SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [entering]);

  return { mounted: open || mounted, leaving: !open && mounted, entering: open && entering };
}

export interface Leaving<T> {
  item: T;
  leaving: boolean;
}

/**
 * A list whose removed entries stay for `exitMs`, flagged as leaving and in the
 * place they were, so each can animate out. Entries that are added show at once.
 */
export function usePresenceList<T extends { id: string }>(items: T[], exitMs: number = MOTION.fadeOut): Leaving<T>[] {
  const [ghosts, setGhosts] = useState<{ item: T; index: number }[]>([]);
  const previous = useRef<T[]>(items);
  const timers = useRef(new Set<number>());

  useEffect(() => {
    const before = previous.current;
    previous.current = items;
    if (prefersReducedMotion()) return;
    const ids = new Set(items.map((item) => item.id));
    const removed = before.map((item, index) => ({ item, index })).filter(({ item }) => !ids.has(item.id));
    if (removed.length === 0) return;
    setGhosts((current) => [...current, ...removed]);
    // Not cleared when `items` changes again: the entry still has to go.
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      const gone = new Set(removed.map(({ item }) => item.id));
      setGhosts((current) => current.filter(({ item }) => !gone.has(item.id)));
    }, exitMs + SLACK_MS);
    timers.current.add(timer);
  }, [items, exitMs]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const shown: Leaving<T>[] = items.map((item) => ({ item, leaving: false }));
  const live = new Set(items.map((item) => item.id));
  for (const ghost of [...ghosts].sort((a, b) => a.index - b.index)) {
    if (live.has(ghost.item.id)) continue;
    shown.splice(Math.min(ghost.index, shown.length), 0, { item: ghost.item, leaving: true });
  }
  return shown;
}
