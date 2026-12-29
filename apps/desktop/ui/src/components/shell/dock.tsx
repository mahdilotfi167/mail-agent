import type { CSSProperties, ReactNode } from 'react';
import { usePresence } from '@/lib/motion';
import { cn } from '@/lib/utils';

/**
 * A side panel that opens and closes with motion.
 *
 * `docked` sits in the layout and grows from its edge; `overlay` floats over
 * the content and slides in from `edge` (mirrored in RTL). While it leaves it
 * stays in place, inert and hidden from assistive technology, until its exit
 * has played. A panel that is open at start-up appears without any motion.
 */
export function Dock({
  open,
  mode,
  edge,
  width,
  className,
  onScrimClick,
  children,
}: {
  open: boolean;
  mode: 'docked' | 'overlay';
  edge: 'start' | 'end';
  /** The width of everything inside, in pixels, for the grow and shrink. */
  width: number;
  className?: string;
  /** An overlay with this dims what is behind it and closes when that is clicked. */
  onScrimClick?: () => void;
  children: ReactNode;
}) {
  const { mounted, leaving, entering } = usePresence(open);
  if (!mounted) return null;

  const motion = leaving
    ? mode === 'docked' ? 'animate-dock-out' : edge === 'end' ? 'animate-slide-out-end' : 'animate-slide-out-start'
    : entering
      ? mode === 'docked' ? 'animate-dock-in' : edge === 'end' ? 'animate-slide-in-end' : 'animate-slide-in-start'
      : undefined;

  return (
    <>
      {mode === 'overlay' && onScrimClick ? (
        <div
          data-dock-scrim=""
          aria-hidden="true"
          className={cn('absolute inset-0 z-30 bg-overlay/30', leaving ? 'animate-fade-out' : entering ? 'animate-fade-in' : undefined)}
          onClick={onScrimClick}
        />
      ) : null}
      <div
        data-dock={leaving ? 'leaving' : 'open'}
        inert={leaving}
        aria-hidden={leaving || undefined}
        style={{ '--dock-w': `${width}px` } as CSSProperties}
        className={cn(className, motion)}
      >
        {children}
      </div>
    </>
  );
}
