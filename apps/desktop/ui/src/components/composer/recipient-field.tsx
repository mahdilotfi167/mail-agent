import { useId, useMemo, useRef, useState } from 'react';
import type { Contact } from '@/api/types';
import { useI18n } from '@/i18n/i18n';
import { usePeople } from '@/data/hooks';
import { isExternalAddress } from '@/lib/account-setup';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Chip, ChipRemove } from '@/components/ui/chip';
import { PersonOption, SuggestionPopover, useSuggestedPeople, useSuggestionList, validAddress } from '@/components/ui/address-input';

export const validRecipientAddress = validAddress;

export function parseRecipients(value: string): Contact[] {
  return value
    .split(/[,;]+|\s{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = part.match(/^(.*?)\s*<([^>]+)>$/);
      if (match) return { name: match[1]!.trim() || match[2]!, email: match[2]!.trim() };
      if (part.includes('@')) return { name: part, email: part };
      return { name: part, email: part };
    });
}

export function RecipientField({
  label,
  value,
  onChange,
  autoFocus,
  onPendingChange,
  id,
  accountEmail,
}: {
  label: string;
  value: Contact[];
  onChange: (contacts: Contact[]) => void;
  autoFocus?: boolean;
  onPendingChange?: (pending: boolean) => void;
  id?: string;
  accountEmail?: string;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const taken = useMemo(() => value.map((contact) => contact.email), [value]);
  const { people: suggestions } = useSuggestedPeople(query, { scope: 'recipient', exclude: taken, typedAddress: true });
  const list = useSuggestionList(suggestions.length);

  const add = (contacts: Contact[]) => {
    const existing = new Set(value.map((contact) => contact.email.toLowerCase()));
    const next = [...value];
    for (const contact of contacts) {
      if (!contact.email || existing.has(contact.email.toLowerCase())) continue;
      existing.add(contact.email.toLowerCase());
      next.push(contact);
    }
    onChange(next);
    setQuery('');
    onPendingChange?.(false);
    list.setOpen(false);
  };

  const commit = () => {
    if (!query.trim()) return;
    add(parseRecipients(query));
  };

  return (
    <SuggestionPopover
      open={list.open && query.trim().length > 0}
      onOpenChange={list.setOpen}
      label={t('Suggested people')}
      anchor={<div data-address-anchor="" className="field-row relative flex min-h-9 items-start gap-2 border-b border-border-default-secondary px-3 py-1.5">
      <label htmlFor={id} className="w-16 shrink-0 pt-1 text-sm text-content-default-secondary">{t(label)}</label>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {value.map((contact) => {
          const valid = validRecipientAddress(contact.email);
          const external = isExternalAddress(contact.email, accountEmail);
          return (
            <Chip
              key={contact.email + contact.name}
              tone={valid ? 'quiet' : 'invalid'}
              className="max-w-[240px] ps-0.5 pe-1.5"
              title={valid ? contact.email : t('Invalid address')}
            >
              <Avatar name={contact.name} email={contact.email} size={18} />
              <bdi className="truncate" dir="auto">{contact.name || contact.email}</bdi>
              {external ? <Badge tone="warning" className="h-4 px-1 text-2xs">{t('External')}</Badge> : null}
              <ChipRemove label={`${t('Remove')} ${contact.name}`} onClick={() => onChange(value.filter((item) => item !== contact))} />
            </Chip>
          );
        })}
        <input
          id={id}
          data-bare="true"
          ref={inputRef}
          value={query}
          autoFocus={autoFocus}
          dir="auto"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={list.open}
          aria-controls={listId}
          aria-activedescendant={list.open ? `${listId}-${list.active}` : undefined}
          autoComplete="off"
          onFocus={() => list.setOpen(true)}
          onBlur={() => window.setTimeout(() => list.setOpen(false), 120)}
          onChange={(event) => {
            setQuery(event.target.value);
            onPendingChange?.(!!event.target.value.trim());
            list.setOpen(true);
          }}
          onKeyDown={(event) => {
            // CS-47: Escape closes the suggestions only. The list stops it so
            // the window keyboard controller does not escalate it into a
            // composer-dismiss ("Keep draft?") prompt.
            if (list.onKeyDown(event)) return;
            if (event.key === 'Enter' || event.key === 'Tab') {
              if (list.moved && suggestions[list.active]) {
                event.preventDefault();
                add([suggestions[list.active]!]);
              } else if (query.trim()) {
                event.preventDefault();
                commit();
              }
            } else if (event.key === ',' || event.key === ';') {
              if (query.trim()) {
                event.preventDefault();
                commit();
              }
            } else if (event.key === 'Backspace' && !query && value.length > 0) {
              onChange(value.slice(0, -1));
            } else if (event.key === 'Escape') {
              event.stopPropagation();
              event.preventDefault();
            }
          }}
          onPaste={(event) => {
            const text = event.clipboardData.getData('text');
            if (text.includes(',') || text.includes(';') || /\s<[^>]+>/.test(text)) {
              event.preventDefault();
              add(parseRecipients(text));
            }
          }}
          placeholder={value.length === 0 ? t('Type a name or address') : ''}
          className="h-6 min-w-[120px] flex-1 bg-transparent text-sm placeholder:text-content-default-tertiary"
        />
      </div>
    </div>}
    >
      <div id={listId}>
        {suggestions.map((person, index) => (
          <PersonOption
            key={`${person.email}-${index}`}
            id={`${listId}-${index}`}
            person={person}
            active={index === list.active}
            onPick={() => add([person])}
          />
        ))}
      </div>
    </SuggestionPopover>
  );
}
