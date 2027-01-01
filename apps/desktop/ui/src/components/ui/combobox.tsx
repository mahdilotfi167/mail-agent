import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useI18n } from '@/i18n/i18n';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface ComboOption {
  value: string;
  label: string;
  description?: string;
  /** Short text on the inline-end side of the row. */
  meta?: ReactNode;
  badge?: ReactNode;
  icon?: ReactNode;
  /** Options with the same group are listed under one heading, in order. */
  group?: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboOption[];
  /** The accessible name of the control. */
  label: string;
  placeholder?: string;
  /** Let the user type in the field to filter. Without it the control is a plain select. */
  searchable?: boolean;
  /** Extra choices built from the typed text (for example, a model id the catalog lacks). */
  custom?: (text: string) => ComboOption[];
  emptyText?: string;
  loading?: boolean;
  disabled?: boolean;
  /** Replaces the text shown in the field; a searchable control takes only a string. */
  display?: ReactNode;
  id?: string;
  className?: string;
  contentClassName?: string;
}

/**
 * The one dropdown control. `Select` is the same control without a search box.
 * It replaces the browser's `<select>` and `<datalist>`, so it looks the same
 * on every platform and in both themes.
 */
export function Combobox({
  value,
  onChange,
  options,
  label,
  placeholder,
  searchable = true,
  custom,
  emptyText,
  loading = false,
  disabled = false,
  display,
  id,
  className,
  contentClassName,
}: ComboboxProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const matches = needle
      ? options.filter((option) => `${option.label} ${option.value} ${option.description ?? ''}`.toLowerCase().includes(needle))
      : options;
    const exact = options.some((option) => option.value === query.trim() || option.label.toLowerCase() === needle);
    if (custom && needle && !exact) return [...matches, ...custom(query.trim())];
    return matches;
  }, [options, needle, query, custom]);

  const current = options.find((option) => option.value === value);
  const chosen = (typeof display === 'string' ? display : current?.label) ?? value;
  const optionId = (index: number) => `${id ?? label}-opt-${index}`;
  const listId = `${id ?? label}-list`;
  const shownLabel = display ?? current?.label ?? (value || (loading ? t('Loading…') : placeholder ?? t('Choose')));

  useEffect(() => {
    if (!open) return;
    const selected = shown.findIndex((option) => option.value === value && !option.disabled);
    setActive(selected >= 0 ? selected : Math.max(0, shown.findIndex((option) => !option.disabled)));
    // Reset only when the list or its open state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, needle]);

  useEffect(() => {
    if (open) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery('');
  };

  const pick = (option: ComboOption | undefined) => {
    if (!option || option.disabled) return;
    onChange(option.value);
    change(false);
  };

  const move = (step: 1 | -1) => {
    if (shown.length === 0) return;
    let next = active;
    for (let index = 0; index < shown.length; index += 1) {
      next = (next + step + shown.length) % shown.length;
      if (!shown[next]?.disabled) break;
    }
    setActive(next);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (searchable) {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Tab') return change(false);
      if (!open) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter') {
          event.preventDefault();
          change(true);
        }
        return;
      }
      // Home and End move the caret in the field.
      if (event.key === 'Home' || event.key === 'End') return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActive(Math.max(0, shown.findIndex((option) => !option.disabled)));
    } else if (event.key === 'End') {
      event.preventDefault();
      setActive(Math.max(0, shown.length - 1 - [...shown].reverse().findIndex((option) => !option.disabled)));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(shown[active]);
    }
  };

  let lastGroup: string | undefined;

  return (
    <Popover open={open} onOpenChange={change}>
      {searchable ? (
        <PopoverAnchor asChild>
          <div ref={anchorRef} className={cn('relative min-w-0', className)}>
            <Input
              ref={inputRef}
              id={id}
              type="text"
              role="combobox"
              aria-label={label}
              aria-expanded={open}
              aria-haspopup="listbox"
              aria-controls={open ? listId : undefined}
              aria-activedescendant={open && shown[active] ? optionId(active) : undefined}
              disabled={disabled}
              value={open ? query : chosen}
              placeholder={(open && chosen) || (loading ? t('Loading…') : placeholder ?? t('Choose'))}
              title={chosen || undefined}
              autoComplete="off"
              className="truncate pe-9 text-sm"
              onClick={() => change(true)}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => {
                const text = event.target.value;
                // Typing into the closed field starts a new search.
                setQuery(!open && text.startsWith(chosen) ? text.slice(chosen.length) : text);
                setOpen(true);
              }}
              onKeyDown={onKeyDown}
            />
            <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-content-default-secondary" aria-hidden="true" />
          </div>
        </PopoverAnchor>
      ) : (
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          data-field=""
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="listbox"
          disabled={disabled}
          className={cn(
            'flex h-[var(--control-h)] min-w-0 items-center gap-2 rounded-lg border border-border-default-primary bg-surface-default-primary px-3 text-start text-sm text-content-default-primary disabled:opacity-50',
            className,
          )}
        >
          <span className={cn('min-w-0 flex-1 truncate', !current && !value && !display && 'text-content-default-tertiary')} dir="auto">
            {shownLabel}
          </span>
          <ChevronDown className="size-4 shrink-0 text-content-default-secondary" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      )}
      <PopoverContent
        align="start"
        className={cn('w-[var(--radix-popover-trigger-width)] min-w-56 p-1.5', contentClassName)}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (searchable ? inputRef.current : listRef.current)?.focus();
        }}
        onCloseAutoFocus={searchable ? (event) => event.preventDefault() : undefined}
        // The field is outside the list but part of the control.
        onInteractOutside={(event) => {
          if (anchorRef.current?.contains(event.target as Node)) event.preventDefault();
        }}
        onKeyDown={searchable ? undefined : onKeyDown}
      >
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={!searchable && shown[active] ? optionId(active) : undefined}
          className="max-h-60 overflow-y-auto outline-none"
        >
          {shown.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-content-default-secondary">{emptyText ?? t('No matches.')}</p>
          ) : null}
          {shown.map((option, index) => {
            const heading = option.group && option.group !== lastGroup ? option.group : null;
            lastGroup = option.group;
            const selected = option.value === value;
            return (
              <div key={`${option.group ?? ''}:${option.value}`}>
                {heading ? (
                  <div className="px-2 pb-0.5 pt-1.5 text-2xs font-medium text-content-default-secondary" role="presentation">{heading}</div>
                ) : null}
                <button
                  id={optionId(index)}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={option.disabled}
                  data-active={index === active ? 'true' : undefined}
                  title={option.label}
                  onMouseMove={() => { if (index !== active && !option.disabled) setActive(index); }}
                  // Keeps the caret in the field.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(option)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm disabled:opacity-40',
                    index === active && 'bg-surface-hover',
                  )}
                >
                  {option.icon ? <span className="shrink-0 text-content-default-secondary">{option.icon}</span> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" dir="auto">{option.label}</span>
                    {option.description ? (
                      <span className="block truncate text-2xs text-content-default-secondary" dir="auto">{option.description}</span>
                    ) : null}
                  </span>
                  {option.meta ? <span className="shrink-0 text-2xs text-content-default-secondary">{option.meta}</span> : null}
                  {option.badge}
                  {selected ? <Check className="size-3.5 shrink-0 text-content-brand-primary" aria-hidden="true" /> : null}
                </button>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export type SelectProps = Omit<ComboboxProps, 'searchable' | 'custom'>;

/** A dropdown with a short, fixed list of choices. */
export function Select(props: SelectProps) {
  return <Combobox {...props} searchable={false} />;
}
