import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * A row of whole buttons. Buttons never wrap their text; when the row is too
 * narrow the row wraps between buttons instead.
 */
export function ButtonRow({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="button-row" className={cn('flex flex-wrap items-center gap-2', className)} {...props} />;
}
