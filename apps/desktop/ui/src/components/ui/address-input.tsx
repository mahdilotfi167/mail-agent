import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Contact } from '@/api/types';
import { useApp } from '@/app/app-context';
import { useAddressSuggestions } from '@/data/hooks';
import { useI18n } from '@/i18n/i18n';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';

/** Whether `value` is one well-formed address. */
export function validAddress(value: string) {
  return /^[^\s@<> ,;:"\p{Cc}]+@[^\s@<> ,;:"\p{Cc}]+\.[^\s@<> ,;:"\p{Cc}]+$/u.test(value.trim());
}

/**
 * The people matching `query`, as the suggestion list shows them. With `extra`
 * the typed text is offered last as a choice of its own when it is a complete
 * address nobody in the list already has.
 */
export function useSuggestedPeople(
  query: string,
  options: { scope?: 'recipient' | 'sender'; exclude?: string[]; typedAddress?: boolean; limit?: number } = {},
): { people: Contact[]; loading: boolean } {
  const { activeAccountId } = useApp();
  const text = query.trim();
  const found = useAddressSuggestions(activeAccountId, text, { scope: options.scope, limit: (options.limit ?? 7) + (options.exclude?.length ?? 0) });
  const exclude = options.exclude;
  const typedAddress = options.typedAddress;
  const limit = options.limit ?? 7;
  const people = useMemo(() => {
    const taken = new Set((exclude ?? []).map((email) => email.toLowerCase()));
    const list = (found.data?.people ?? []).filter((person) => !taken.has(person.email.toLowerCase())).slice(0, limit);
    if (typedAddress && validAddress(text) && !taken.has(text.toLowerCase()) && !list.some((person) => person.email.toLowerCase() === text.toLowerCase())) {
      list.push({ name: text, email: text });
    }
    return list;
  }, [found.data, exclude, typedAddress, text, limit]);
  return { people, loading: found.isFetching && !found.data };
}

/** One row in a list of people: picture, name, address and what kind of person. */
export function PersonOption({ person, active, onPick, id }: { person: Contact; active?: boolean; onPick: () => void; id?: string }) {
  const { t, bdi } = useI18n();
  return (
    <button
      id={id}
      type="button"
      role="option"
      aria-selected={Boolean(active)}
      data-active={active ? 'true' : undefined}
      // Pressing a row must not move focus out of the field before it is picked.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start', active && 'bg-surface-hover')}
    >
      <Avatar name={person.name} email={person.email} size={24} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm" dir="auto" title={person.name}>{bdi(person.name)}</span>
        <span className="block truncate text-2xs text-content-default-secondary" dir="ltr" title={person.email}>{person.email}</span>
      </span>
      {person.external ? <Badge tone="warning">{t('External')}</Badge> : null}
      {person.directory ? <Badge tone="neutral">{t('Directory')}</Badge> : null}
    </button>
  );
}

/**
 * Open/close and arrow-key behaviour for a text field with a list of people
 * under it. The field keeps focus the whole time. Arrow keys move a highlight
 * through the list; `moved` says whether the user did, so Enter can tell "take
 * the row I chose" from "keep what I typed". Escape closes only the list.
 */
export function useSuggestionList(count: number) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    setActive(0);
    setMoved(false);
  }, [count]);
  const visible = open && count > 0;

  /** Handles the keys the list owns. Returns true when it used the key. */
  const onKeyDown = (event: KeyboardEvent): boolean => {
    if (event.key === 'Escape' && visible) {
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
      return true;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (count === 0) return false;
      event.preventDefault();
      if (!visible) {
        setOpen(true);
        return true;
      }
      setMoved(true);
      setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
      return true;
    }
    return false;
  };

  return { open: visible, setOpen, active, moved, onKeyDown, reset: () => setMoved(false) };
}

/** The floating list that goes with `useSuggestionList`. */
export function SuggestionPopover({
  open,
  onOpenChange,
  anchor,
  label,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: ReactNode;
  label: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>{anchor}</PopoverAnchor>
      <PopoverContent
        align="start"
        className="max-h-64 w-[var(--radix-popover-trigger-width)] min-w-64 max-w-[min(28rem,90vw)] overflow-y-auto p-1"
        // The field keeps focus. Without this the popover grabs it on open.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          // Clicking the field itself is not "outside".
          if ((event.target as HTMLElement | null)?.closest?.('[data-address-anchor]')) event.preventDefault();
        }}
      >
        <div role="listbox" aria-label={label}>{children}</div>
        {footer}
      </PopoverContent>
    </Popover>
  );
}

/**
 * A single-line field that suggests people while the user types. Choosing a
 * person puts their address in the field. For several addresses as chips use
 * `RecipientField`.
 */
export function AddressInput({
  value,
  onChange,
  onCommit,
  label,
  placeholder,
  scope = 'sender',
  className,
  id,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Called with the final text, either typed or picked. */
  onCommit?: (value: string) => void;
  label: string;
  placeholder?: string;
  scope?: 'recipient' | 'sender';
  className?: string;
  id?: string;
  autoFocus?: boolean;
}) {
  const { t } = useI18n();
  const listId = useId();
  const { people } = useSuggestedPeople(value, { scope });
  const pick = (index: number) => {
    const person = people[index];
    if (!person) return;
    onChange(person.email);
    list.setOpen(false);
    onCommit?.(person.email);
  };
  const list = useSuggestionList(people.length);

  return (
    <SuggestionPopover
      open={list.open && value.trim().length > 0}
      onOpenChange={list.setOpen}
      label={t('Suggested people')}
      anchor={
        <div data-address-anchor="" className={cn('min-w-0', className)}>
          <Input
            id={id}
            value={value}
            autoFocus={autoFocus}
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-label={label}
            aria-autocomplete="list"
            aria-expanded={list.open}
            aria-controls={listId}
            aria-activedescendant={list.open ? `${listId}-${list.active}` : undefined}
            placeholder={placeholder}
            className="text-sm"
            onFocus={() => list.setOpen(true)}
            onBlur={() => window.setTimeout(() => list.setOpen(false), 120)}
            onChange={(event) => {
              onChange(event.target.value);
              list.setOpen(true);
            }}
            onKeyDown={(event) => {
              if (list.onKeyDown(event)) return;
              if (event.key === 'Enter' && list.moved) {
                event.preventDefault();
                pick(list.active);
              }
            }}
          />
        </div>
      }
    >
      <div id={listId}>
        {people.map((person, index) => (
          <PersonOption
            key={person.email}
            id={`${listId}-${index}`}
            person={person}
            active={index === list.active}
            onPick={() => pick(index)}
          />
        ))}
      </div>
    </SuggestionPopover>
  );
}
