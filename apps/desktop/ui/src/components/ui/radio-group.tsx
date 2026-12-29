import { RadioGroup as RadioPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function RadioGroup({ className, ...props }: ComponentProps<typeof RadioPrimitive.Root>) {
  return <RadioPrimitive.Root className={cn('grid gap-2', className)} {...props} />;
}

/** One choice with its label. The whole row is the click target. */
export function RadioItem({
  value,
  children,
  description,
  disabled,
  className,
}: {
  value: string;
  children: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2 text-sm has-[:disabled]:cursor-default has-[:disabled]:opacity-50', className)}>
      <RadioPrimitive.Item
        value={value}
        disabled={disabled}
        className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-border-default-primary bg-surface-default-primary transition-colors data-[state=checked]:border-surface-brand-primary data-[state=checked]:bg-surface-brand-primary"
      >
        <RadioPrimitive.Indicator className="block size-1.5 rounded-full bg-content-brand-on-primary" />
      </RadioPrimitive.Item>
      <span className="min-w-0 flex-1">
        <span className="block">{children}</span>
        {description ? <span className="block text-2xs text-content-default-secondary">{description}</span> : null}
      </span>
    </label>
  );
}
