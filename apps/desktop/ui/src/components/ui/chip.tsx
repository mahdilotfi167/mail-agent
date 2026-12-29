import { X } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

const toneClass = {
  default: 'border-border-default-primary bg-surface-default-primary',
  quiet: 'border-border-default-secondary bg-surface-default-secondary',
  dashed: 'border-dashed border-border-default-secondary bg-surface-default-primary',
  invalid: 'border-content-negative-primary bg-surface-default-secondary',
} as const;

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: keyof typeof toneClass;
  size?: 'sm' | 'md';
  children?: ReactNode;
}

/**
 * A pill that holds a short value. It never wraps; long labels truncate inside
 * a `<bdi className="truncate">` child. Put a `ChipRemove` last to make it
 * removable.
 */
export function Chip({ tone = 'default', size = 'sm', className, children, ...props }: ChipProps) {
  return (
    <span
      data-slot="chip"
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1 whitespace-nowrap rounded-full border text-content-default-primary',
        size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-sm',
        toneClass[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/**
 * The close button of a chip. The visible hover disc is 16 px, so it always sits
 * inside the chip's border. An invisible extension keeps the click target at
 * 24 px.
 */
export function ChipRemove({
  label,
  onClick,
  disabled,
  icon,
  className,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Replaces the cross, for a chip action such as pin. */
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "relative -me-1 flex size-4 shrink-0 items-center justify-center rounded-full text-content-default-secondary transition-colors before:absolute before:-inset-1 before:content-[''] hover:bg-surface-hover hover:text-content-default-primary disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3",
        className,
      )}
    >
      {icon ?? <X aria-hidden="true" />}
    </button>
  );
}
