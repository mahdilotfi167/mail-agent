import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Filter,
  FolderInput,
  Inbox,
  Mail,
  MailOpen,
  Search,
  Sparkles,
  SquarePen,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@/app/app-context';
import { useAction } from '@/app/actions';
import { useSummarize } from '@/components/ai/use-summarize';
import { useSettings } from '@/app/settings-context';
import { useI18n } from '@/i18n/i18n';
import { formatShortcut } from '@/lib/shortcuts';
import { hasFilters, mailPath, navigate, useRoute, type MailFilters } from '@/router';
import { mailCommand } from '@/api/client';
import { isTauri } from '@/api/native';
import type { ConversationFilter, ConversationSort, ConversationSummary, TriageLabel } from '@/api/types';
import { useInfiniteConversations, useMessageActions, useSearch, useNoteSuggestions } from '@/data/hooks';
import { cn } from '@/lib/utils';
import { responseDraft, responseSource, type ResponseKind } from '@/lib/response-draft';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogHeader } from '@/components/ui/dialog';
import { Tooltip } from '@/components/ui/tooltip';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/states/empty-state';
import { useUndoOption } from './use-undo';
import { EmptyFolderDialog, placeActions, placeOf, useMailMoves, type MailMove } from './use-mail-moves';
import { MessageRow as MessageRowView } from './message-row';
import { CategoryPicker } from './category-picker';
import { smartViewMeta } from './smart-view-pill';
import { FilterButton, FilterChips, filterCount } from './filter-bar';
import { activeStickyIndex, buildRows, rowKey, withStickyIndex, type MessageRow } from '@/lib/message-groups';
import { usePullToRefresh } from '@/lib/use-pull-to-refresh';
import { PullIndicator } from './pull-indicator';
import { useListCursor } from './list-cursor';
import { useQueryClient } from '@tanstack/react-query';

type FilterState = ConversationFilter;
type Row = MessageRow;

export function MessageList({ folderId, width }: { folderId: string; width: number | 'fill' }) {
  const { t, number, timeZone, system, wallDate } = useI18n();
  const { settings } = useSettings();
  const summarize = useSummarize();
  const route = useRoute();
  const {
    accounts,
    folders,
    activeAccountId,
    selectedIds,
    toggleSelected,
    selectRange,
    selectAll,
    clearSelection,
    toast,
    agentOpen,
    setAgentOpen,
    openComposer,
    composer,
    setSidebarCollapsed,
    sidebarCollapsed,
  } = useApp();
  const suggestionCount = useNoteSuggestions(activeAccountId).data?.suggestions.length ?? 0;
  const [sort, setSort] = useState<ConversationSort>('date-desc');
  const [focusedTab, setFocusedTab] = useState<'focused' | 'other'>('focused');
  const [search, setSearch] = useState('');
  const [searchMode, setSearchMode] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveIds, setMoveIds] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [categoryPicker, setCategoryPicker] = useState<{ open: boolean; ids: string[]; summaries: ConversationSummary[] }>({
    open: false,
    ids: [],
    summaries: [],
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const flagPending = useRef(false);
  const responsePending = useRef(false);
  const actions = useMessageActions();
  const client = useQueryClient();

  const filters = route.name === 'mail' ? route.filters : undefined;
  const setFilters = useCallback(
    (next: MailFilters | undefined) => navigate(mailPath(folderId, undefined, next)),
    [folderId],
  );
  const smartViews = filters?.views;
  const categories = filters?.categories;
  const allFolders = Boolean(filters?.allFolders || smartViews?.length || categories?.length);
  const filter = useMemo<FilterState>(
    () => ({
      unread: filters?.unread,
      flagged: filters?.flagged,
      hasAttachments: filters?.hasAttachments,
      toMe: filters?.toMe,
      from: filters?.from,
    }),
    [filters?.unread, filters?.flagged, filters?.hasAttachments, filters?.toMe, filters?.from],
  );
  const folder = folders.find((item) => item.id === folderId);
  const singleView = smartViews?.length === 1 && !categories?.length ? smartViews[0] : undefined;
  const singleCategory = categories?.length === 1 && !smartViews?.length ? categories[0] : undefined;
  const folderLabel = allFolders
    ? singleView
      ? t(smartViewMeta[singleView].label)
      : singleCategory
        ? singleCategory
        : t('All folders')
    : folder
      ? t(folder.name)
      : folderId === 'f-unified'
        ? t('Unified Inbox')
        : t('Inbox');
  const showTriageTabs = !allFolders && !hasFilters(filters) && (folder?.kind === 'inbox' || folderId === 'f-unified');
  const isSearch = search.trim().length > 0;

  const listQuery = useInfiniteConversations(activeAccountId, folderId, {
    filter,
    sort,
    focused: showTriageTabs && !isSearch ? focusedTab : undefined,
    smartViews,
    categories,
    allFolders,
    unifiedAccountIds: accounts.map((item) => item.id),
    enabled: !isSearch,
  });
  const otherUnread = useQuery({
    queryKey: ['conversations-other-unread', activeAccountId, folderId],
    queryFn: () => mailCommand('list_conversations', { accountId: activeAccountId, folderId, focused: 'other', filter: { unread: true }, limit: 1 }),
    enabled: showTriageTabs && !isSearch,
    staleTime: 10_000,
  });
  const searchQuery = useSearch(activeAccountId, isSearch ? search : '');
  const items = useMemo(
    () => (isSearch ? searchQuery.data?.items ?? [] : listQuery.data?.pages.flatMap((page) => page.items) ?? []),
    [isSearch, searchQuery.data, listQuery.data],
  );
  const total = isSearch ? searchQuery.data?.total ?? 0 : listQuery.data?.pages[0]?.total ?? 0;
  const loading = isSearch ? searchQuery.isLoading : listQuery.isLoading;
  const delayedLoading = useDelayed(loading, 150);

  // Opening a folder pulls its changes, so Sent Items and other folders do not
  // wait for the periodic full sync. The runtime merges repeated requests.
  useEffect(() => {
    if (!isTauri() || !folderId || folderId === 'f-unified' || folderId === 'f-inbox') return;
    let cancelled = false;
    void mailCommand('sync_action', { action: 'folder', folderId })
      .then(() => {
        if (cancelled) return;
        void client.invalidateQueries({ queryKey: ['conversations'] });
        void client.invalidateQueries({ queryKey: ['bootstrap'] });
      })
      .catch(() => {
        // The periodic sync still runs; a failed refresh must not interrupt reading.
      });
    return () => {
      cancelled = true;
    };
  }, [folderId, client]);

  const refreshMailbox = async () => {
    try {
      await mailCommand('sync_action', { action: 'now' });
      await Promise.all([
        client.invalidateQueries({ queryKey: ['conversations'] }),
        client.invalidateQueries({ queryKey: ['bootstrap'] }),
      ]);
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    }
  };
  const pullToRefresh = usePullToRefresh(parentRef, refreshMailbox, { enabled: !isSearch });

  const rows = useMemo(() => {
    if (sort !== 'date-desc' || !settings.conversationView) {
      return items.map((item) => ({ type: 'item', item }) as Row);
    }
    return buildRows(items, t, new Date(), { timeZone, system, wallDate });
  }, [items, sort, settings.conversationView, t, timeZone, system, wallDate]);

  const getRowKey = useCallback((index: number) => rowKey(rows[index], index), [rows]);
  // The date header pinned at the top is rendered in normal flow with
  // `position: sticky`; every other row is absolutely positioned. A sticky
  // element only works while it is in the DOM, so keep that header in the
  // rendered window even after it has scrolled far above it.
  const rangeExtractor = useCallback(
    (range: Parameters<typeof defaultRangeExtractor>[0]) =>
      withStickyIndex(defaultRangeExtractor(range), activeStickyIndex(rows, range.startIndex)),
    [rows],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getItemKey: getRowKey,
    rangeExtractor,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => {
      const row = rows[index];
      if (!row) return 76;
      if (row.type === 'group') return 28;
      return settings.density === 'compact' ? 36 : 76;
    },
    overscan: 10,
    initialRect: { width: 400, height: 800 },
  });

  const pinnedIndex = activeStickyIndex(rows, virtualizer.range?.startIndex ?? 0);

  useEffect(() => {
    const focus = () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    const clear = () => {
      setSearch('');
      setSearchMode(false);
    };
    window.addEventListener('mailagent:focus-search', focus);
    window.addEventListener('mailagent:clear-search', clear);
    return () => {
      window.removeEventListener('mailagent:focus-search', focus);
      window.removeEventListener('mailagent:clear-search', clear);
    };
  }, []);

  const allLoadedIds = useMemo(() => items.map((item) => item.id), [items]);
  const selectedInFolder = allLoadedIds.filter((id) => selectedIds.has(id));
  const activeFilterCount = filterCount(filters);

  const moves = useMailMoves();
  const [emptying, setEmptying] = useState(false);
  const moveTargets = useMemo(
    () => folders.filter((folder) => folder.accountId === activeAccountId && folder.id !== folderId && folder.kind !== 'outbox'),
    [activeAccountId, folderId, folders],
  );
  const targetsFor = (ids: string[]) => ids.map((id) => ({ id, folderId: items.find((item) => item.id === id)?.folderId ?? folderId }));
  // One set of actions for a selection; a mix of folders gets the ordinary ones.
  const selectionPlaces = new Set(targetsFor(selectedInFolder).map((target) => placeOf(folders, target.folderId)));
  const selectionActions = placeActions(selectionPlaces.size === 1 ? [...selectionPlaces][0]! : 'other');
  const emptiable = !isSearch && !allFolders && (folder?.kind === 'deleted' || folder?.kind === 'junk');

  const openItem = useCallback(
    (item: ConversationSummary) => {
      navigate(mailPath(folderId, item.id, filters));
      parentRef.current?.focus({ preventScroll: true });
    },
    [filters, folderId],
  );

  const openNewMessage = () =>
    openComposer({ draft: { accountId: activeAccountId, to: [], cc: [], bcc: [], subject: '', body: '', attachments: [], kind: 'new' } });

  const openById = useCallback(
    (id: string) => {
      const item = items.find((candidate) => candidate.id === id);
      if (item) openItem(item);
    },
    [items, openItem],
  );

  const openId = route.name === 'mail' ? route.conversationId : undefined;
  const rowIndexOf = useCallback(
    (id: string) => rows.findIndex((row) => row.type === 'item' && row.item.id === id),
    [rows],
  );
  const scrollToIndex = useCallback(
    (index: number) => {
      virtualizer.scrollToIndex(index, { align: 'auto', behavior: 'auto' });
    },
    [virtualizer],
  );
  const listCursor = useListCursor(
    {
      itemIds: allLoadedIds,
      openId,
      selectedCount: selectedIds.size,
      rowIndexOf,
      scrollToIndex,
      onSelectRange: selectRange,
      onClearSelection: clearSelection,
      onOpen: openById,
    },
    parentRef,
  );

  const undoOption = useUndoOption();

  const applyAction = async (
    label: string,
    action: () => Promise<unknown>,
    options?: { ids?: string[]; advance?: boolean; announcement?: string },
  ) => {
    try {
      const result = await action();
      if (options?.advance && options.ids?.length) listCursor.advanceAfterMutation(options.ids);
      clearSelection();
      toast(label, undoOption(activeAccountId, result));
      if (options?.announcement) setAnnouncement(options.announcement);
      await client.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    }
  };

  const actionTargetIds = useCallback(() => {
    if (selectedIds.size > 0) return [...selectedIds];
    const current = listCursor.cursorId ?? openId;
    return current ? [current] : [];
  }, [listCursor.cursorId, openId, selectedIds]);

  const openCategoryPicker = (targets: ConversationSummary[]) => {
    if (targets.length === 0) return;
    setCategoryPicker({ open: true, ids: targets.map((item) => item.id), summaries: targets });
  };
  const refreshTriage = () => {
    void client.invalidateQueries({ queryKey: ['conversations'] });
    void client.invalidateQueries({ queryKey: ['conversation'] });
    void client.invalidateQueries({ queryKey: ['bootstrap'] });
  };
  const setLabel = async (conversationId: string, view: TriageLabel | null) => {
    try {
      await mailCommand('triage_set_view', { conversationId, view });
      refreshTriage();
      toast(t('Label changed'), {
        actionLabel: t('Undo'),
        action: () => {
          void mailCommand('triage_set_view', { conversationId, view: null }).then(refreshTriage);
        },
      });
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    }
  };
  const markDone = async (ids: string[]) => {
    if (ids.length === 0) return false;
    await applyAction(
      t('Marked as done'),
      () => Promise.all(ids.map((conversationId) => mailCommand('triage_mark_done', { conversationId, done: true }))),
      { ids, advance: true },
    );
    return true;
  };
  const applyCategoryNames = async (names: string[] | null, remove: boolean) => {
    const targetIds = actionTargetIds();
    if (targetIds.length === 0) return false;
    if (!names) {
      const targets = items.filter((item) => targetIds.includes(item.id));
      openCategoryPicker(targets);
      return true;
    }
    await applyAction(t('Categorized'), () =>
      mailCommand('categorize_messages', {
        accountId: activeAccountId,
        ids: targetIds,
        ...(remove ? { remove: names } : { add: names }),
        source: 'user',
        folderId,
      }), { ids: targetIds },
    );
    return true;
  };

  const replyToList = async (kind: ResponseKind, currentId = listCursor.cursorId ?? openId) => {
    const item = items.find((candidate) => candidate.id === currentId);
    if (!item || responsePending.current) return false;
    const accountId = item.accountId || activeAccountId;
    const accountEmail = accounts.find((account) => account.id === accountId)?.email ?? '';
    responsePending.current = true;
    try {
      const { messages } = await mailCommand('get_conversation', { accountId, conversationId: item.id });
      const message = responseSource(messages, accountId, item.folderId);
      const draft = message && responseDraft(message, kind, accountEmail);
      if (!draft || !message) {
        toast(t('This message cannot be replied to or forwarded.'), { tone: 'negative' });
      } else {
        openComposer({ inline: true, sourceMessageId: message.id, draft, originalText: message.body.text ?? message.content.text });
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : t('The message is no longer available.'), { tone: 'negative' });
    } finally {
      responsePending.current = false;
    }
    return true;
  };

  const moveMail = (kind: MailMove, ids: string[]) =>
    moves.perform(kind, targetsFor(ids), (label, change, applied) => {
      const left = { count: Math.max(0, items.length - applied.length) };
      const announcement = kind === 'archive' ? t('Archived. {count} left.', left) : kind === 'restore' ? undefined : t('Deleted. {count} left.', left);
      void applyAction(label, change, { ids: applied, advance: true, announcement }).then(() => listCursor.focusList());
    });

  const markSelection = async (read: boolean) => {
    const ids = actionTargetIds();
    if (ids.length === 0) return false;
    await applyAction(read ? t('Mark read') : t('Mark unread'), () => actions.markRead.mutateAsync({ accountId: activeAccountId, ids, read, folderId }));
    listCursor.focusList();
    return true;
  };

  const flagMessage = async (item: ConversationSummary) => {
    if (!item.flagTargetId || flagPending.current) return false;
    flagPending.current = true;
    try {
      const result = await actions.toggleFlag.mutateAsync({ accountId: item.accountId || activeAccountId, ids: [item.flagTargetId], value: !item.flagged });
      if (result.needsReconcile) toast(t('Sync to refresh the message flag.'));
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    } finally {
      flagPending.current = false;
    }
    return true;
  };

  const toggleFlagSelection = async () => {
    const ids = actionTargetIds();
    if (ids.length === 0) return false;
    if (ids.length !== 1) {
      toast(t('Select one row to flag a message.'));
      return true;
    }
    const item = items.find((item) => item.id === ids[0]);
    if (!item || !(await flagMessage(item))) return false;
    listCursor.focusList();
    return true;
  };

  const askAi = () => {
    setAgentOpen(true);
    return true;
  };

  useAction('next', (event) => listCursor.move(1, Boolean(event?.shiftKey)), { when: ['list'] });
  useAction('previous', (event) => listCursor.move(-1, Boolean(event?.shiftKey)), { when: ['list'] });
  useAction('open', () => {
    const id = listCursor.cursorId;
    if (!id) return false;
    openById(id);
    return true;
  }, { when: ['list'] });
  // Reader triage asks the still-mounted list to open the next row (MA-36).
  useAction('list-advance', () => {
    const current = openId ?? listCursor.cursorId;
    if (!current) return false;
    listCursor.advanceAfterMutation([current], { openNext: true });
    return true;
  }, { when: ['list'] });
  useAction('back', () => {
    if (selectedIds.size > 0) {
      clearSelection();
      return true;
    }
    if (openId) {
      navigate(mailPath(folderId, undefined, filters));
      return true;
    }
    if (search) {
      setSearch('');
      setSearchMode(false);
      return true;
    }
    if (searchMode) {
      setSearchMode(false);
      return true;
    }
    return false;
  }, { when: ['list'] });
  useAction('first', () => listCursor.first(), { when: ['list'] });
  useAction('last', () => listCursor.last(), { when: ['list'] });
  useAction('page-up', () => listCursor.page(-1), { when: ['list'] });
  useAction('page-down', () => listCursor.page(1), { when: ['list'] });
  useAction('select', () => {
    const id = listCursor.cursorId;
    if (!id) return false;
    toggleSelected(id, 'toggle', allLoadedIds);
    return true;
  }, { when: ['list'] });
  useAction('select-all', () => {
    selectAll(allLoadedIds);
    return true;
  }, { when: ['list'] });
  useAction('reply', () => replyToList('reply'), { when: ['list'] });
  useAction('reply-all', () => replyToList('reply-all'), { when: ['list'] });
  useAction('forward', () => replyToList('forward'), { when: ['list'] });
  useAction('archive', () => moveMail('archive', actionTargetIds()), { when: ['list'] });
  useAction('delete', () => moveMail('delete', actionTargetIds()), { when: ['list'] });
  useAction('purge', () => moveMail('purge', actionTargetIds()), { when: ['list'] });
  useAction('mark-read', () => markSelection(true), { when: ['list'] });
  useAction('mark-unread', () => markSelection(false), { when: ['list'] });
  useAction('flag', () => toggleFlagSelection(), { when: ['list'] });
  useAction('move', () => {
    const ids = actionTargetIds();
    if (ids.length === 0) return false;
    setMoveIds(ids);
    setMoveOpen(true);
    return true;
  }, { when: ['list'] });
  useAction('ask-ai', askAi, { when: ['list'] });
  useAction('categorize', () => {
    const ids = actionTargetIds();
    const targets = items.filter((item) => ids.includes(item.id));
    if (targets.length === 0) return false;
    openCategoryPicker(targets);
    return true;
  }, { when: ['list'] });
  useAction('mark-done', () => markDone(actionTargetIds()), { when: ['list'] });
  useAction('change-label', () => {
    const ids = actionTargetIds();
    const target = items.find((item) => item.id === ids[0]);
    if (!target) return false;
    document.dispatchEvent(new CustomEvent('mailagent:change-label', { detail: target.id }));
    return true;
  }, { when: ['list'] });

  const renderRow = (row: Row) => {
    if (row.type === 'group') {
      return (
        <div className="flex h-7 items-center bg-surface-default-primary px-3 text-xs font-medium text-content-default-secondary">
          {row.label}
        </div>
      );
    }
    const can = placeActions(placeOf(folders, row.item.folderId));
    return (
      <MessageRowView
        item={row.item}
        selected={selectedIds.has(row.item.id)}
        cursor={listCursor.cursorId === row.item.id}
        compact={settings.density === 'compact'}
        focused={route.name === 'mail' && route.conversationId === row.item.id}
        allIds={allLoadedIds}
        onOpen={() => openItem(row.item)}
        onSelect={(mode) => {
          listCursor.setCursor(row.item.id);
          toggleSelected(row.item.id, mode, allLoadedIds);
        }}
        onReply={(kind) => {
          listCursor.setCursor(row.item.id);
          void replyToList(kind, row.item.id);
        }}
        onArchive={can.archive ? () => void moveMail('archive', [row.item.id]) : undefined}
        onRestore={can.restoreLabel ? () => void moveMail('restore', [row.item.id]) : undefined}
        restoreLabel={can.restoreLabel ?? undefined}
        deleteLabel={can.deleteLabel}
        onDelete={() => void moveMail('delete', [row.item.id])}
        onToggleRead={() => void applyAction(row.item.unreadCount > 0 ? t('Mark read') : t('Mark unread'), () => actions.markRead.mutateAsync({ accountId: activeAccountId, ids: [row.item.id], read: row.item.unreadCount > 0, folderId }))}
        onFlag={row.item.flagTargetId && !actions.toggleFlag.isPending ? () => void flagMessage(row.item) : undefined}
        onCategorize={() => openCategoryPicker([row.item])}
        onAskAi={() => {
          setAgentOpen(true);
          document.dispatchEvent(new CustomEvent('mailagent:agent-context', { detail: row.item.id }));
        }}
        onSummarize={() => void summarize(row.item.id)}
        onChangeLabel={(view) => void setLabel(row.item.id, view)}
        onMarkDone={() => void markDone([row.item.id])}
      />
    );
  };

  return (
    <section
      aria-label={t('Messages')}
      className={cn('flex h-full min-h-0 min-w-0 flex-col border-e border-border-default-secondary bg-surface-default-primary', width === 'fill' ? 'w-full flex-1' : 'shrink-0')}
      style={width === 'fill' ? undefined : { width }}
    >
      <header className="shrink-0 border-b border-border-default-secondary px-3 pb-2 pt-2.5">
        <div className="flex items-center gap-1.5">
          {sidebarCollapsed ? (
            <>
              <Tooltip content={t('Folders')}>
                <IconButton label={t('Folders')} onClick={() => setSidebarCollapsed(false)}>
                  <Inbox />
                </IconButton>
              </Tooltip>
              {/* The folder pane holds the main New message button; with it hidden the list keeps one in reach. */}
              <Tooltip content={`${t('New message')} (${formatShortcut('Mod+N')})`}>
                <Button variant="primary" size="icon" aria-label={t('New message')} onClick={() => openNewMessage()}>
                  <SquarePen />
                </Button>
              </Tooltip>
            </>
          ) : null}
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-content-default-secondary" />
            <Input
              ref={searchRef}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setSearchMode(true);
              }}
              onFocus={() => setSearchMode(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearch('');
                  setSearchMode(false);
                  searchRef.current?.blur();
                }
                if (event.key === 'Enter' && isSearch) {
                  setSearchMode(true);
                }
              }}
              placeholder={t('Search mail')}
              aria-label={t('Search mail')}
              className="h-9 ps-8 pe-14 text-sm"
            />
            <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 rounded border border-border-default-secondary px-1 text-2xs text-content-default-secondary">⌘K</span>
          </div>
          <FilterButton filters={filters} onChange={setFilters} folderId={folderId} onFolderChange={(next) => navigate(mailPath(next, undefined, filters && { ...filters, allFolders: undefined }))} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t('Sort by date')} className="flex size-[var(--icon-btn)] items-center justify-center rounded-lg text-content-default-secondary hover:bg-surface-default-secondary">
                {sort.endsWith('asc') ? <ArrowUpNarrowWide className="size-[18px]" /> : <ArrowDownWideNarrow className="size-[18px]" />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>{t('Sort by date')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort} onValueChange={(value) => setSort(value as ConversationSort)}>
                <DropdownMenuRadioItem value="date-desc">{t('Newest')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="date-asc">{t('Oldest')}</DropdownMenuRadioItem>
                <DropdownMenuSeparator />
                <DropdownMenuRadioItem value="sender">{t('Sender')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="subject">{t('Subject')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="size">{t('Size')}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {activeFilterCount > 0 ? (
          <div className="mt-1.5">
            <FilterChips filters={filters} onChange={setFilters} />
          </div>
        ) : null}
      </header>

      {selectedInFolder.length >= 2 ? (
        <BulkToolbar
          count={selectedInFolder.length}
          onClear={clearSelection}
          onMarkRead={() => void applyAction(t('Mark read'), () => actions.markRead.mutateAsync({ accountId: activeAccountId, ids: selectedInFolder, read: true, folderId }))}
          onMarkUnread={() => void applyAction(t('Mark unread'), () => actions.markRead.mutateAsync({ accountId: activeAccountId, ids: selectedInFolder, read: false, folderId }))}
          onArchive={selectionActions.archive ? () => void moveMail('archive', selectedInFolder) : undefined}
          onRestore={selectionActions.restoreLabel ? () => void moveMail('restore', selectedInFolder) : undefined}
          restoreLabel={selectionActions.restoreLabel ?? undefined}
          deleteLabel={selectionActions.deleteLabel}
          onDelete={() => void moveMail('delete', selectedInFolder)}
          onMove={(target) => void applyAction(t('Moved'), () => actions.move.mutateAsync({ accountId: activeAccountId, ids: selectedInFolder, folderId: target, sourceFolderId: folderId }))}
          onCategorize={() => openCategoryPicker(items.filter((item) => selectedInFolder.includes(item.id)))}
          onMarkDone={() => void markDone(selectedInFolder)}
          folderOptions={moveTargets}
        />
      ) : (
        <div className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-1.5">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <h1 className="truncate text-lg font-medium text-content-default-primary">
                {isSearch ? t('Results for “{query}”', { query: search }) : folderLabel}
              </h1>
            </div>
            <div className="text-xs text-content-default-secondary">
              {t('{count} messages', { count: number(total) })}
              {isSearch ? <span className="ms-2">· {t('Local')}</span> : null}
            </div>
          </div>
          {!isSearch ? (
            <div className="flex items-center gap-1">
              {emptiable ? (
                <Tooltip content={t('Empty folder')}>
                  <IconButton label={t('Empty folder')} size="sm" disabled={total === 0} onClick={() => setEmptying(true)}><Trash2 /></IconButton>
                </Tooltip>
              ) : null}
              <Tooltip content={t('Select all')}>
                <IconButton label={t('Select all')} size="sm" onClick={() => selectAll(allLoadedIds)}><Check className="size-4" /></IconButton>
              </Tooltip>
              <Tooltip content={t('Agent')}>
                <IconButton label={t('Agent')} size="sm" className="relative" active={agentOpen} onClick={() => setAgentOpen(!agentOpen)}>
                  <Sparkles />
                  {suggestionCount ? <span data-testid="suggestion-dot" className="absolute end-1 top-1 size-1.5 rounded-full bg-content-ai-primary" aria-hidden="true" /> : null}
                </IconButton>
              </Tooltip>
            </div>
          ) : null}
        </div>
      )}

      {showTriageTabs && !isSearch ? (
        <div className="flex shrink-0 items-center gap-1 border-b border-border-default-secondary px-3" role="tablist" aria-label={t('Filter')}>
          {(['focused', 'other'] as const).map((tab) => (
            <button
              key={tab}
              role="tab"
              aria-selected={focusedTab === tab}
              onClick={() => setFocusedTab(tab)}
              className={cn('relative h-8 px-2 text-sm', focusedTab === tab ? 'font-medium text-content-default-primary' : 'text-content-default-secondary hover:text-content-default-primary')}
            >
              {t(tab === 'focused' ? 'Focused' : 'Other')}
              {tab === 'other' && (otherUnread.data?.total ?? 0) > 0 ? (
                <span className="ms-1 inline-block size-1.5 rounded-full bg-surface-brand-primary align-middle" aria-label={t('Unread in Other')} />
              ) : null}
              {focusedTab === tab ? <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-surface-brand-primary" /> : null}
            </button>
          ))}
        </div>
      ) : null}

      {selectedInFolder.length === allLoadedIds.length && allLoadedIds.length > 0 ? (
        <div className="flex min-h-8 shrink-0 items-center justify-center gap-1 border-b border-border-default-secondary bg-surface-brand-secondary px-3 text-xs text-content-brand-on-secondary">
          {t('All {count} on this page are selected. Select all {total} in {folder}?', { count: number(allLoadedIds.length), total: number(total), folder: folderLabel })}
        </div>
      ) : null}

      <div className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</div>

      <div
        ref={parentRef}
        className="min-h-0 flex-1 overflow-y-auto outline-none"
        role="listbox"
        aria-label={folderLabel}
        aria-activedescendant={listCursor.cursorId ? `message-row-${listCursor.cursorId}` : undefined}
        tabIndex={0}
        data-mail-list
        onScroll={() => {
          const element = parentRef.current;
          if (!element || isSearch) return;
          if (element.scrollHeight - element.scrollTop - element.clientHeight < 800 && listQuery.hasNextPage && !listQuery.isFetchingNextPage) {
            void listQuery.fetchNextPage();
          }
        }}
      >
        <PullIndicator
          state={pullToRefresh}
          label={pullToRefresh.refreshing ? t('Syncing…') : pullToRefresh.armed ? t('Release to refresh') : t('Pull to refresh')}
        />
        {delayedLoading ? (
          <div>
            {Array.from({ length: 8 }).map((_, index) => (
              <SkeletonRow key={index} compact={settings.density === 'compact'} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          isSearch ? (
            <div>
              <EmptyState
                icon={<Search />}
                title={t('No results for “{query}”.', { query: search })}
                action={{ label: t('Ask AI instead'), onClick: () => setAgentOpen(true) }}
              />
              <button type="button" onClick={() => setSearch('')} className="mx-auto block text-sm text-content-brand-primary">{t('Clear filters')}</button>
            </div>
          ) : activeFilterCount > 0 ? (
            <EmptyState icon={<Filter />} title={t('No messages match these filters.')} action={{ label: t('Clear filters'), onClick: () => setFilters(undefined) }} />
          ) : singleView ? (
            <EmptyState
              icon={<Sparkles />}
              title={
                singleView === 'needs-reply'
                  ? t('Nothing needs a reply.')
                  : singleView === 'waiting-reply'
                    ? t("You're not waiting on anyone.")
                    : singleView === 'needs-action'
                      ? t('Nothing needs action.')
                      : singleView === 'fyi'
                        ? t('No FYI mail.')
                        : t('Nothing here yet.')
              }
            />
          ) : singleCategory ? (
            <EmptyState icon={<Tag />} title={t('No messages in {category}.', { category: singleCategory })} />
          ) : (
            <EmptyState icon={<Inbox />} title={folder?.kind === 'inbox' ? t('Your inbox is empty.') : t('No messages in {folder}.', { folder: folderLabel })} />
          )
        ) : virtualizer.getVirtualItems().length === 0 ? (
          <div>{rows.slice(0, 60).map((row, index) => <div key={row.type === 'group' ? `g-${row.key}` : row.item.id + index}>{renderRow(row)}</div>)}</div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              if (!row) return null;
              const pinned = row.type === 'group' && virtualRow.index === pinnedIndex;
              return (
                <div
                  key={rowKey(row, virtualRow.index)}
                  ref={virtualizer.measureElement}
                  data-index={virtualRow.index}
                  data-sticky-header={pinned ? '' : undefined}
                  style={
                    pinned
                      ? { position: 'sticky', top: 0, zIndex: 2, width: '100%' }
                      : { position: 'absolute', top: 0, insetInlineStart: 0, width: '100%', transform: `translateY(${virtualRow.start}px)` }
                  }
                >
                  {renderRow(row)}
                </div>
              );
            })}
          </div>
        )}
        {!delayedLoading && !isSearch && items.length > 0 ? (
          <div className="flex h-10 items-center justify-center text-xs text-content-default-secondary">
            {listQuery.isFetchingNextPage ? t('Loading') : listQuery.hasNextPage ? '' : t('All')}
          </div>
        ) : null}
        {isSearch && searchQuery.data ? (
          <div className="border-t border-border-default-secondary">
            <button type="button" onClick={() => void mailCommand('search', { accountId: activeAccountId, query: search, limit: 50, server: true })} className="flex h-10 w-full items-center gap-2 px-3 text-start text-sm text-content-brand-primary hover:bg-surface-hover">
              <Search className="size-4" /> {t('Search the server too')}
            </button>
            <button type="button" onClick={() => setAgentOpen(true)} className="flex h-10 w-full items-center gap-2 px-3 text-start text-sm text-content-brand-primary hover:bg-surface-hover">
              <Sparkles className="size-4" /> {t('Ask AI instead')}
            </button>
          </div>
        ) : null}
      </div>

      <CategoryPicker
        accountId={activeAccountId}
        ids={categoryPicker.ids}
        summaries={categoryPicker.summaries}
        folderId={folderId}
        open={categoryPicker.open}
        onOpenChange={(open) => setCategoryPicker((current) => ({ ...current, open }))}
      />

      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent width={420}>
          <DialogHeader title={t('Move to…')} onClose={() => setMoveOpen(false)} closeLabel={t('Close')} />
          <div className="space-y-1 px-4 py-3">
            {moveTargets.map((target) => (
              <button
                key={target.id}
                type="button"
                onClick={() => {
                  const ids = moveIds;
                  setMoveOpen(false);
                  if (ids.length === 0) return;
                  void applyAction(t('Moved'), () => actions.move.mutateAsync({ accountId: activeAccountId, ids, folderId: target.id, sourceFolderId: folderId }), {
                    ids,
                    advance: true,
                  });
                }}
                className="flex h-9 w-full items-center rounded-md px-2 text-start text-sm hover:bg-surface-hover"
              >
                {t(target.name)}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {moves.dialog}
      {emptying && folder ? <EmptyFolderDialog folder={folder} onClose={() => setEmptying(false)} /> : null}
    </section>
  );
}

function useDelayed(active: boolean, delay: number) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), delay);
    return () => window.clearTimeout(timer);
  }, [active, delay]);
  return shown;
}

function SkeletonRow({ compact }: { compact: boolean }) {
  return (
    <div className={cn('flex items-center gap-2 border-b border-border-default-secondary px-3', compact ? 'h-9' : 'h-[76px]')}>
      <Skeleton className="size-2 rounded-full" />
      <Skeleton className="size-8 rounded-full" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-3 w-4/5" />
        {!compact ? <Skeleton className="h-3 w-2/3" /> : null}
      </div>
    </div>
  );
}

function BulkToolbar({
  count,
  onClear,
  onMarkRead,
  onMarkUnread,
  onArchive,
  onDelete,
  onRestore,
  restoreLabel = 'Restore',
  deleteLabel,
  onMove,
  onCategorize,
  onMarkDone,
  folderOptions,
}: {
  count: number;
  onClear: () => void;
  onMarkRead: () => void;
  onMarkUnread: () => void;
  onArchive?: () => void;
  onDelete: () => void;
  onRestore?: () => void;
  restoreLabel?: string;
  deleteLabel: string;
  onMove: (folderId: string) => void;
  onCategorize: () => void;
  onMarkDone: () => void;
  folderOptions: { id: string; name: string }[];
}) {
  const { t, number } = useI18n();
  return (
    <div className="flex h-[72px] shrink-0 flex-col justify-center gap-1.5 border-b border-border-default-secondary bg-surface-selected px-3">
      <div className="flex items-center gap-2">
        <Checkbox checked aria-label={t('Select all')} />
        <span className="text-sm font-medium text-content-brand-on-secondary">{t('{count} selected', { count: number(count) })}</span>
        <Button variant="ghost" size="sm" className="ms-auto h-7" onClick={onClear}><X className="size-3.5" /> {t('Clear selection')}</Button>
      </div>
      <div className="flex items-center gap-0.5">
        {onArchive ? <Tooltip content={t('Archive')}><IconButton label={t('Archive')} size="sm" onClick={onArchive}><Archive /></IconButton></Tooltip> : null}
        {onRestore ? <Tooltip content={t(restoreLabel)}><IconButton label={t(restoreLabel)} size="sm" onClick={onRestore}><ArchiveRestore /></IconButton></Tooltip> : null}
        <Tooltip content={t(deleteLabel)}><IconButton label={t(deleteLabel)} size="sm" onClick={onDelete}><Trash2 /></IconButton></Tooltip>
        <Tooltip content={t('Mark read')}><IconButton label={t('Mark read')} size="sm" onClick={onMarkRead}><MailOpen /></IconButton></Tooltip>
        <Tooltip content={t('Mark unread')}><IconButton label={t('Mark unread')} size="sm" onClick={onMarkUnread}><Mail /></IconButton></Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton label={t('Move to…')} size="sm"><FolderInput /></IconButton></DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {folderOptions.map((folder) => <DropdownMenuItem key={folder.id} onSelect={() => onMove(folder.id)}>{t(folder.name)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content={t('Categorize')}>
          <IconButton label={t('Categorize')} size="sm" onClick={onCategorize}><Tag /></IconButton>
        </Tooltip>
        <Tooltip content={t('Mark as done')}>
          <IconButton label={t('Mark as done')} size="sm" onClick={onMarkDone}><CheckCheck /></IconButton>
        </Tooltip>
      </div>
    </div>
  );
}
