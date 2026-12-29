import { useMemo, useSyncExternalStore } from 'react';
import type { TriageLabel } from '@/api/types';

export type View = 'mail' | 'calendar' | 'people' | 'tasks' | 'automations' | 'settings' | 'onboarding' | 'gallery' | 'composer';

/**
 * What narrows the mail list besides the folder. Different kinds combine with
 * AND; several values of one kind (views, categories) combine with OR.
 */
export interface MailFilters {
  views?: TriageLabel[];
  categories?: string[];
  unread?: boolean;
  flagged?: boolean;
  hasAttachments?: boolean;
  toMe?: boolean;
  from?: string;
  /** Search every mail folder instead of the one in the route. */
  allFolders?: boolean;
}

export type Route =
  | { name: 'mail'; folderId: string; conversationId?: string; messageId?: string; filters?: MailFilters }
  | { name: 'calendar'; view: 'day' | 'work-week' | 'week' | 'month' | 'agenda'; date?: string; eventId?: string }
  | { name: 'people'; id?: string }
  | { name: 'tasks' }
  | { name: 'automations' }
  | { name: 'settings'; section?: string }
  | { name: 'onboarding' }
  | { name: 'gallery' }
  | { name: 'composer'; draftId?: string };

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function getHash() {
  return window.location.hash || '#/mail/f-inbox';
}

const FLAG_KEYS = { unread: 'unread', flagged: 'flagged', hasAttachments: 'att', toMe: 'tome', allFolders: 'all' } as const;

function listParam(value: string | null): string[] {
  return (value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
}

export function parseFilters(search: string): MailFilters | undefined {
  const params = new URLSearchParams(search);
  const filters: MailFilters = {};
  const views = listParam(params.get('views'));
  const categories = listParam(params.get('cats'));
  if (views.length) filters.views = views as TriageLabel[];
  if (categories.length) filters.categories = categories;
  for (const [key, param] of Object.entries(FLAG_KEYS)) {
    if (params.get(param) === '1') (filters as Record<string, unknown>)[key] = true;
  }
  const from = params.get('from')?.trim();
  if (from) filters.from = from;
  return Object.keys(filters).length ? filters : undefined;
}

export function filtersQuery(filters: MailFilters | undefined): string {
  if (!filters) return '';
  const params = new URLSearchParams();
  if (filters.views?.length) params.set('views', filters.views.join(','));
  if (filters.categories?.length) params.set('cats', filters.categories.join(','));
  for (const [key, param] of Object.entries(FLAG_KEYS)) {
    if ((filters as Record<string, unknown>)[key]) params.set(param, '1');
  }
  if (filters.from?.trim()) params.set('from', filters.from.trim());
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function hasFilters(filters: MailFilters | undefined): boolean {
  return Boolean(filters && Object.keys(filters).length > 0);
}

export function parseHash(hash: string): Route {
  const [pathPart = '', search = ''] = hash.split('?', 2) as [string, string?];
  const clean = pathPart.replace(/^#\/?/, '');
  const parts = clean.split('/').filter(Boolean).map(decodeURIComponent);
  const [head, ...rest] = parts;
  switch (head) {
    case 'calendar': {
      const view = (rest[0] as Extract<Route, { name: 'calendar' }>['view']) ?? 'week';
      return { name: 'calendar', view: ['day', 'work-week', 'week', 'month', 'agenda'].includes(view) ? view : 'week', date: rest[1], eventId: rest[2] };
    }
    case 'people':
      return { name: 'people', id: rest[0] };
    case 'tasks':
      return { name: 'tasks' };
    case 'automations':
      return { name: 'automations' };
    case 'settings':
      return { name: 'settings', section: rest[0] };
    case 'onboarding':
      return { name: 'onboarding' };
    case 'gallery':
      return { name: 'gallery' };
    case 'composer':
      return { name: 'composer', draftId: rest[0] };
    case 'mail':
    default:
      // Older links: /mail/smart/<view> and /mail/category/<name>.
      if (rest[0] === 'smart' && rest[1]) {
        return { name: 'mail', folderId: 'f-inbox', filters: { views: [rest[1] as TriageLabel], allFolders: true } };
      }
      if (rest[0] === 'category' && rest[1]) {
        return { name: 'mail', folderId: 'f-inbox', filters: { categories: [rest[1]], allFolders: true } };
      }
      {
        const filters = parseFilters(search);
        return {
          name: 'mail',
          folderId: rest[0] || 'f-inbox',
          conversationId: rest[1],
          messageId: rest[1],
          ...(filters ? { filters } : {}),
        };
      }
  }
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHash, () => '#/mail/f-inbox');
  return useMemo(() => parseHash(hash), [hash]);
}

export function navigate(to: string): void {
  const hash = to.startsWith('#') ? to : `#${to.startsWith('/') ? to : `/${to}`}`;
  if (window.location.hash === hash) return;
  window.location.hash = hash;
}

/** A mail path in `folderId`, optionally on one conversation, that keeps the active filters. */
export function mailPath(folderId: string, conversationId?: string, filters?: MailFilters): string {
  return `/mail/${encodeURIComponent(folderId)}${conversationId ? `/${encodeURIComponent(conversationId)}` : ''}${filtersQuery(filters)}`;
}

export function pathFor(route: Route): string {
  switch (route.name) {
    case 'mail':
      return `/mail/${encodeURIComponent(route.folderId)}${route.conversationId ? `/${encodeURIComponent(route.conversationId)}` : ''}${filtersQuery(route.filters)}`;
    case 'calendar':
      return `/calendar/${route.view}${route.date ? `/${encodeURIComponent(route.date)}` : ''}${route.eventId ? `/${encodeURIComponent(route.eventId)}` : ''}`;
    case 'people':
      return `/people${route.id ? `/${encodeURIComponent(route.id)}` : ''}`;
    case 'settings':
      return `/settings${route.section ? `/${encodeURIComponent(route.section)}` : ''}`;
    case 'composer':
      return `/composer${route.draftId ? `/${encodeURIComponent(route.draftId)}` : ''}`;
    default:
      return `/${route.name}`;
  }
}
