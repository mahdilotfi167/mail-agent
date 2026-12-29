import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('inline-flex items-center gap-1 rounded-lg bg-surface-default-secondary p-0.5', className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex h-7 items-center justify-center rounded-md px-2.5 text-sm font-medium text-content-default-secondary transition-colors data-[state=active]:bg-surface-default-primary data-[state=active]:text-content-default-primary data-[state=active]:shadow-sm',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('outline-none', className)} {...props} />;
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

/**
 * Pick one of a few short options. Segments never wrap: a long label truncates
 * (its full text is the tooltip). If the options do not fit, the control scrolls
 * sideways instead of growing taller.
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
  disabled,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex max-w-full items-center overflow-x-auto rounded-lg border border-border-default-secondary bg-surface-default-primary p-0.5',
        disabled && 'opacity-50',
        className,
      )}
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled || option.disabled}
          title={option.label}
          onClick={() => onChange(option.value)}
          className={cn(
            'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-sm transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0',
            value === option.value
              ? 'bg-surface-selected font-medium text-content-brand-on-secondary'
              : 'text-content-default-secondary hover:bg-surface-hover hover:text-content-default-primary',
          )}
        >
          {option.icon}
          <span className="min-w-0 truncate">{option.label}</span>
        </button>
      ))}
    </div>
  );
}
