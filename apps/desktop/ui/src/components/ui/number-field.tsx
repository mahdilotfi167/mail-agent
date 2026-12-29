import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n/i18n';
import { cn } from '@/lib/utils';

/**
 * A whole-number field with stepper buttons. It never uses the browser's
 * number input. A value outside min..max is clamped when the field loses focus
 * or Enter is pressed; `onChange` only ever receives a valid number.
 */
export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  disabled,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const clamp = (next: number) => Math.min(max, Math.max(min, Math.round(next)));
  const commit = (text: string) => {
    const digits = text.replace(/[^\d-]/g, '');
    const parsed = Number(digits);
    const next = /\d/.test(digits) && Number.isFinite(parsed) ? clamp(parsed) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  const bump = (direction: 1 | -1) => {
    const next = clamp(value + direction * step);
    if (next !== value) onChange(next);
    setDraft(String(next));
  };

  const stepper = 'flex size-6 shrink-0 items-center justify-center rounded-md text-content-default-secondary transition-colors hover:bg-surface-hover hover:text-content-default-primary disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'field-shell inline-flex h-[var(--control-h)] w-28 items-center gap-0.5 rounded-lg border border-border-default-primary bg-surface-default-primary px-1',
        disabled && 'opacity-50',
        className,
      )}
    >
      <button type="button" className={stepper} aria-label={t('Decrease')} disabled={disabled || value <= min} onClick={() => bump(-1)}>
        <Minus aria-hidden="true" />
      </button>
      <input
        data-bare="true"
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        aria-label={label}
        disabled={disabled}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit(event.currentTarget.value);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            bump(1);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            bump(-1);
          }
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-center text-sm tabular-nums text-content-default-primary"
      />
      <button type="button" className={stepper} aria-label={t('Increase')} disabled={disabled || value >= max} onClick={() => bump(1)}>
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}
