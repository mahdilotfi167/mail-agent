import { useState, type ReactNode } from 'react';
import { Check, Filter } from 'lucide-react';
import type { TriageLabel } from '@/api/types';
import { useCategories } from '@/data/hooks';
import { useApp } from '@/app/app-context';
import { useI18n } from '@/i18n/i18n';
import { hasFilters, type MailFilters } from '@/router';
import { cn } from '@/lib/utils';
import { categoryClasses } from '@/lib/category-colors';
import { Button } from '@/components/ui/button';
import { Chip, ChipRemove } from '@/components/ui/chip';
import { Select } from '@/components/ui/combobox';
import { AddressInput } from '@/components/ui/address-input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { smartViewMeta } from './smart-view-pill';

const STATUS_FILTERS = [
  { key: 'unread', label: 'Unread' },
  { key: 'flagged', label: 'Flagged' },
  { key: 'hasAttachments', label: 'Has attachments' },
  { key: 'toMe', label: 'To me' },
] as const;

const ALL_FOLDERS = '*';

const VIEW_ORDER: TriageLabel[] = ['needs-reply', 'waiting-reply', 'needs-action', 'fyi', 'newsletter', 'notification', 'done'];

/** How many separate filters are on; each chosen view or category counts once. */
export function filterCount(filters: MailFilters | undefined): number {
  if (!filters) return 0;
  return (
    (filters.views?.length ?? 0) +
    (filters.categories?.length ?? 0) +
    STATUS_FILTERS.filter(({ key }) => filters[key]).length +
    (filters.from ? 1 : 0) +
    (filters.allFolders ? 1 : 0)
  );
}

function toggleIn<T>(list: T[] | undefined, value: T): T[] | undefined {
  const current = list ?? [];
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  return next.length ? next : undefined;
}

/** Drops empty values so the URL and the request stay minimal. */
export function cleanFilters(filters: MailFilters): MailFilters | undefined {
  const next: MailFilters = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === false || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    (next as Record<string, unknown>)[key] = value;
  }
  return hasFilters(next) ? next : undefined;
}

/** The button that opens the filter picker. It shows how many filters are on. */
export function FilterButton({
  filters,
  onChange,
  folderId,
  onFolderChange,
}: {
  filters: MailFilters | undefined;
  onChange: (filters: MailFilters | undefined) => void;
  folderId: string;
  onFolderChange: (folderId: string) => void;
}) {
  const { t } = useI18n();
  const { activeAccountId, folders } = useApp();
  const categories = useCategories(activeAccountId).data?.categories ?? [];
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(filters?.from ?? '');
  const count = filterCount(filters);
  const current = filters ?? {};
  const update = (patch: Partial<MailFilters>) => onChange(cleanFilters({ ...current, ...patch }));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setFrom(filters?.from ?? '');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('Filter')}
          className={cn(
            'relative flex size-[var(--icon-btn)] shrink-0 items-center justify-center rounded-lg text-content-default-secondary hover:bg-surface-default-secondary',
            count > 0 && 'bg-surface-selected text-content-brand-on-secondary',
          )}
        >
          <Filter className="size-[18px]" />
          {count > 0 ? (
            <span className="absolute end-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-surface-brand-primary text-2xs font-bold text-content-brand-on-primary">
              {count}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[70vh] w-72 overflow-y-auto p-1.5" aria-label={t('Filter')}>
        <Group label={t('Status')}>
          {STATUS_FILTERS.map(({ key, label }) => (
            <ToggleRow key={key} checked={Boolean(current[key])} onToggle={() => update({ [key]: !current[key] })}>
              {t(label)}
            </ToggleRow>
          ))}
        </Group>
        <Group label={t('Smart view')}>
          {VIEW_ORDER.map((view) => {
            const Icon = smartViewMeta[view].icon;
            return (
              <ToggleRow
                key={view}
                checked={Boolean(current.views?.includes(view))}
                onToggle={() => update({ views: toggleIn(current.views, view) })}
                icon={<Icon className="size-3.5" />}
              >
                {t(smartViewMeta[view].label)}
              </ToggleRow>
            );
          })}
        </Group>
        <Group label={t('Category')}>
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-content-default-secondary">{t('No categories yet.')}</p>
          ) : (
            categories.map((category) => (
              <ToggleRow
                key={category.name}
                checked={Boolean(current.categories?.includes(category.name))}
                onToggle={() => update({ categories: toggleIn(current.categories, category.name) })}
                icon={<span className={cn('size-2 rounded-full', categoryClasses[category.color].solid)} aria-hidden="true" />}
              >
                {category.name}
              </ToggleRow>
            ))
          )}
        </Group>
        <Group label={t('Folder')}>
          <div className="px-1 pb-1">
            <Select
              label={t('Folder')}
              value={current.allFolders ? ALL_FOLDERS : folderId}
              onChange={(value) => {
                if (value === ALL_FOLDERS) update({ allFolders: true });
                else onFolderChange(value);
              }}
              options={[
                { value: ALL_FOLDERS, label: t('All folders') },
                ...folders
                  .filter((folder) => folder.accountId === activeAccountId)
                  .map((folder) => ({ value: folder.id, label: t(folder.name) })),
              ]}
              className="w-full"
            />
          </div>
        </Group>
        <Group label={t('From')}>
          <form
            className="flex items-center gap-1 px-1 pb-1"
            onSubmit={(event) => {
              event.preventDefault();
              update({ from: from.trim() || undefined });
              setOpen(false);
            }}
          >
            <AddressInput
              value={from}
              onChange={setFrom}
              onCommit={(address) => {
                update({ from: address.trim() || undefined });
                setOpen(false);
              }}
              placeholder={t('Name or address')}
              label={t('From')}
              scope="sender"
              className="flex-1"
            />
            <Button type="submit" size="sm" variant="secondary">{t('Apply')}</Button>
          </form>
        </Group>
        {count > 0 ? (
          <div className="mt-1 border-t border-border-default-secondary pt-1">
            <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => { onChange(undefined); setOpen(false); }}>
              {t('Clear filters')}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="pb-1">
      <div className="px-2 pb-0.5 pt-1.5 text-2xs font-medium text-content-default-secondary">{label}</div>
      {children}
    </div>
  );
}

function ToggleRow({
  checked,
  onToggle,
  icon,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-start text-sm hover:bg-surface-hover"
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-content-default-secondary">{icon}</span>
      <span className="min-w-0 flex-1 truncate" dir="auto">{children}</span>
      {checked ? <Check className="size-3.5 shrink-0 text-content-brand-primary" aria-hidden="true" /> : null}
    </button>
  );
}

/** One removable chip per active filter. */
export function FilterChips({
  filters,
  onChange,
}: {
  filters: MailFilters | undefined;
  onChange: (filters: MailFilters | undefined) => void;
}) {
  const { t } = useI18n();
  const { activeAccountId } = useApp();
  const categories = useCategories(activeAccountId).data?.categories ?? [];
  if (!filters || filterCount(filters) === 0) return null;
  const update = (patch: Partial<MailFilters>) => onChange(cleanFilters({ ...filters, ...patch }));

  const chips: { id: string; label: string; remove: () => void; dot?: string }[] = [];
  if (filters.allFolders) chips.push({ id: 'all', label: t('All folders'), remove: () => update({ allFolders: false }) });
  for (const view of filters.views ?? []) {
    chips.push({
      id: `view:${view}`,
      label: `${t('Smart view')}: ${t(smartViewMeta[view]?.label ?? view)}`,
      remove: () => update({ views: filters.views?.filter((item) => item !== view) }),
    });
  }
  for (const name of filters.categories ?? []) {
    const color = categories.find((item) => item.name === name)?.color;
    chips.push({
      id: `cat:${name}`,
      label: `${t('Category')}: ${name}`,
      dot: color ? categoryClasses[color].solid : undefined,
      remove: () => update({ categories: filters.categories?.filter((item) => item !== name) }),
    });
  }
  for (const { key, label } of STATUS_FILTERS) {
    if (filters[key]) chips.push({ id: key, label: t(label), remove: () => update({ [key]: false }) });
  }
  if (filters.from) chips.push({ id: 'from', label: `${t('From')}: ${filters.from}`, remove: () => update({ from: undefined }) });

  return (
    <div className="flex flex-wrap items-center gap-1" role="list" aria-label={t('Active filters')}>
      {chips.map((chip) => (
        <Chip key={chip.id} tone="quiet" className="max-w-[220px] text-2xs" role="listitem">
          {chip.dot ? <span className={cn('size-1.5 shrink-0 rounded-full', chip.dot)} aria-hidden="true" /> : null}
          <bdi className="truncate" dir="auto">{chip.label}</bdi>
          <ChipRemove label={t('Remove filter {label}', { label: chip.label })} onClick={chip.remove} />
        </Chip>
      ))}
      {chips.length > 1 ? (
        <button
          type="button"
          onClick={() => onChange(undefined)}
          className="h-6 rounded-md px-1.5 text-2xs text-content-default-secondary hover:bg-surface-hover hover:text-content-default-primary"
        >
          {t('Clear filters')}
        </button>
      ) : null}
    </div>
  );
}
