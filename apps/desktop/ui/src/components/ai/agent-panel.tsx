import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Cloud,
  HardDrive,
  History,
  Plus,
  Sparkles,
  StopCircle,
  X,
} from 'lucide-react';
import type { AgentThread, Approval, ConversationSummary, GetConversationResponse, RefInfo } from '@/api/types';
import { mailCommand } from '@/api/client';
import { useApp } from '@/app/app-context';
import { useSettings } from '@/app/settings-context';
import { useI18n } from '@/i18n/i18n';
import { useRoute, navigate } from '@/router';
import { useAgentActions, useBootstrap, useConversation, useProviderActions, useProviderList } from '@/data/hooks';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Textarea } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import { ChatHistory } from '@/components/ai/chat-history';
import { ChatMessage } from '@/components/ai/chat-message';
import { liveTurns, useLiveTurn } from '@/lib/agent-live';
import { approvalDecide } from '@/api/approval';
import { onAgentRequest, takeAgentRequest, type AgentRequest } from '@/lib/agent-request';
import { ProviderChip } from '@/components/ai/provider-chip';
import { ContextMeter } from '@/components/ai/tool-line';
import { BannerStack } from '@/components/states/banners';
import { VoiceButton, VoiceRecorder } from '@/components/ai/voice-input';
import { onVoiceToggle, useDictation } from '@/lib/voice';
import { NoteSuggestions } from '@/components/notes/note-suggestions';
import {
  AgentContextTray,
  MAX_CONTEXT_ITEMS,
  contextItemCount as countContextItems,
  missingFromChat,
  type PickedContext,
  type TrayItem,
} from './agent-context-tray';

/** Messages stay this wide however wide the panel gets, so lines stay readable. */
const READING_COLUMN = 'mx-auto w-full max-w-[760px]';

export function AgentPanel({ width, overlay = false, onClose }: { width?: number; overlay?: boolean; onClose?: () => void }) {
  const { t, number } = useI18n();
  const { settings, setSettings } = useSettings();
  const route = useRoute();
  const { pendingApproval, setPendingApproval, toast, activeAccountId, selectedIds } = useApp();
  const queryClient = useQueryClient();
  const bootstrap = useBootstrap();
  const actions = useAgentActions();
  const providerActions = useProviderActions();
  const providers = useProviderList();
  const [thread, setThread] = useState<AgentThread | undefined>(bootstrap.data?.agent.activeThread);
  const [text, setText] = useState('');
  const [hiddenCount, setHiddenCount] = useState(0);
  const [manualItems, setManualItems] = useState<TrayItem[]>([]);
  const [dismissedAuto, setDismissedAuto] = useState<Set<string>>(new Set());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const mentionStart = useRef<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [away, setAway] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [deciding, setDeciding] = useState(false);
  const live = useLiveTurn(thread?.id);
  const sending = Boolean(live) && !live!.settled;

  useEffect(() => {
    if (thread) return;
    setThread(bootstrap.data?.agent.activeThread);
  }, [bootstrap.data?.agent.activeThread, thread]);

  const openConversationId = route.name === 'mail' ? route.conversationId : undefined;
  const openConversation = useConversation(activeAccountId, openConversationId ?? null);

  const cachedSummaries = useCallback((): ConversationSummary[] => {
    const seen = new Map<string, ConversationSummary>();
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ['conversations'] })) {
      const data = query.state.data as { pages?: { items?: ConversationSummary[] }[]; items?: ConversationSummary[] } | undefined;
      const pages = data?.pages ?? (data ? [data] : []);
      for (const page of pages) {
        for (const item of page?.items ?? []) {
          if (item?.id) seen.set(item.id, item);
        }
      }
    }
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ['conversation'] })) {
      const data = query.state.data as GetConversationResponse | undefined;
      if (data?.summary) seen.set(data.summary.id, data.summary);
    }
    return [...seen.values()];
  }, [queryClient]);

  const missing = useCallback(
    (conversationId: string, messageIds?: string[], messageCount?: number) =>
      missingFromChat(thread?.mail, conversationId, messageIds, messageCount),
    [thread?.mail],
  );

  const selectionKey = `${openConversationId ?? ''}|${[...selectedIds].sort().join(',')}`;
  useEffect(() => {
    setDismissedAuto(new Set());
  }, [selectionKey]);

  const autoItems = useMemo<TrayItem[]>(() => {
    const items: TrayItem[] = [];
    if (selectedIds.size >= 2) {
      const ids = [...selectedIds];
      const summaries = cachedSummaries().filter((summary) => selectedIds.has(summary.id));
      const titlesOnly = summaries.length > 5 || ids.length > 5;
      const label = titlesOnly
        ? t('{count} selected · titles only', { count: ids.length })
        : t('{count} selected', { count: ids.length });
      const firstSummary = summaries[0];
      const allInChat = summaries.length === ids.length && summaries.every((summary) => missing(summary.id, undefined, summary.messageCount) === 0);
      items.push({
        id: `auto-selection:${ids.join(',')}`,
        kind: 'conversation',
        targetIds: ids,
        label,
        sublabel: firstSummary?.subject,
        origin: 'auto-selection',
        state: allInChat ? 'in-chat' : 'ready',
        tokens: ids.length * 640,
        isSelectionGroup: true,
      });
    } else if (openConversationId) {
      const summary = openConversation.data?.summary;
      const messageIds = openConversation.data?.messages.filter((message) => !message.draft).map((message) => message.id);
      const absent = missing(openConversationId, messageIds, summary?.messageCount);
      items.push({
        id: `auto-open:${openConversationId}`,
        kind: 'conversation',
        targetIds: [openConversationId],
        label: t('This email'),
        sublabel: summary?.subject,
        origin: 'auto-open',
        state: absent === 0 ? 'in-chat' : 'ready',
        newCount: absent || undefined,
        tokens: 640,
      });
    }
    return items.filter((item) => !dismissedAuto.has(item.id));
  }, [selectedIds, cachedSummaries, t, openConversationId, openConversation.data, missing, dismissedAuto]);

  const allItems = useMemo(() => [...autoItems, ...manualItems], [autoItems, manualItems]);
  const contextItemCount = countContextItems(allItems);

  const addManual = useCallback(
    (picked: PickedContext, origin: 'manual' = 'manual') => {
      if (contextItemCount >= MAX_CONTEXT_ITEMS) {
        toast(t('You can add up to 8 items.'));
        return;
      }
      setManualItems((current) => {
        if (current.some((item) => item.kind === picked.kind && item.targetIds.length === 1 && item.targetIds[0] === picked.id)) return current;
        return [
          ...current,
          {
            id: `manual:${picked.kind}:${picked.id}:${Date.now()}`,
            kind: picked.kind,
            targetIds: [picked.id],
            label: picked.label,
            sublabel: picked.sublabel,
            origin,
            state: 'ready',
            tokens: picked.kind === 'person' ? 24 : picked.kind === 'event' ? 64 : 640,
          },
        ];
      });
    },
    [contextItemCount, toast, t],
  );

  useEffect(() => {
    const onContext = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (typeof detail !== 'string' || !detail.trim()) return;
      const summary = cachedSummaries().find((item) => item.id === detail);
      addManual({
        kind: summary ? 'conversation' : 'message',
        id: detail,
        label: summary?.subject ?? t('This email'),
        sublabel: summary?.participants[0]?.name,
      });
    };
    const onOpenPicker = () => {
      setPickerQuery('');
      setPickerOpen(true);
    };
    document.addEventListener('mailagent:agent-context', onContext);
    document.addEventListener('mailagent:add-context-shortcut', onOpenPicker);
    return () => {
      document.removeEventListener('mailagent:agent-context', onContext);
      document.removeEventListener('mailagent:add-context-shortcut', onOpenPicker);
    };
  }, [addManual, cachedSummaries, t]);

  const scrollToEnd = useCallback((smooth = false) => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Follow the writing, but only while the reader is at the bottom. Scrolling
  // up to re-read stops the following until they come back down or send again.
  useEffect(() => {
    if (stick.current) scrollToEnd();
  }, [thread?.messages.length, live, scrollToEnd]);

  const onScroll = () => {
    const node = scrollRef.current;
    if (!node) return;
    const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
    stick.current = atEnd;
    setAway(!atEnd);
  };

  useEffect(() => {
    const onSelection = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === 'string' && detail.trim()) {
        setText(`Explain this from the message:\n\n“${detail.trim().slice(0, 2000)}”`);
      }
    };
    document.addEventListener('mailagent:ask-selection', onSelection);
    return () => document.removeEventListener('mailagent:ask-selection', onSelection);
  }, []);

  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [voiceRequested, setVoiceRequested] = useState(false);
  const dictation = useDictation({
    onText: (spoken) => {
      const next = text.trim() ? `${text.trimEnd()} ${spoken}` : spoken;
      if (settings.voiceAutoSend && !sending) {
        setText('');
        void sendRef.current(next);
        return;
      }
      setText(next);
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    onError: (error) => {
      if (error === 'no-speech') toast(t('No speech was heard.'));
      else if (error === 'limit') toast(t('Recording stopped at the 5 minute limit.'));
      else if (error === 'device-lost') toast(t('The microphone was disconnected.'), { tone: 'negative' });
      else toast(t(error.message), { tone: 'negative' });
    },
  });
  // The message box grows with wrapped lines, not only with typed line breaks.
  useLayoutEffect(() => {
    const node = composerRef.current;
    if (!node) return;
    node.style.height = 'auto';
    if (node.scrollHeight) node.style.height = `${node.scrollHeight}px`;
  }, [text, width, dictation.phase, showHistory]);
  const voiceEnabled = settings.voiceButton !== false;

  // The shortcut starts a recording, and stops the one that is running.
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  useEffect(() => onVoiceToggle(() => {
    setShowHistory(false);
    if (dictationRef.current.phase === 'idle') setVoiceRequested(true);
    else void dictationRef.current.finish();
  }), []);

  // The message box is gone in History, so nothing should keep recording.
  const cancelDictation = dictation.cancel;
  useEffect(() => {
    if (showHistory || !voiceEnabled) cancelDictation();
  }, [showHistory, voiceEnabled, thread?.id, cancelDictation]);

  const messageOpen = route.name === 'mail' && Boolean(route.conversationId);
  const provider = providers.data?.profiles.find((item) => item.selected) ?? providers.data?.profiles.find((item) => item.configured);
  const model = settings.defaultModel ?? provider?.model;

  // Real figures only: the running turn's count, else the saved chat's, else
  // nothing. The window comes from the model; when it is unknown the meter shows
  // the token count without a percentage.
  const usedTokens = live?.usage?.used ?? thread?.usage?.used ?? 0;
  const windowTokens = live?.usage?.window ?? thread?.usage?.window ?? provider?.contextWindow;
  const estimated = live?.usage ? false : (thread?.usage?.estimated ?? false);

  const hasSelectionGroup = allItems.some((item) => item.isSelectionGroup && item.state !== 'in-chat');
  const hasAttachedContext = allItems.some((item) => item.state !== 'in-chat');
  const suggestions = hasSelectionGroup
    ? ['Compare these', 'Summarize these', 'Which of these need a reply?']
    : hasAttachedContext || messageOpen
      ? ['Summarize this', 'Draft a reply', 'Translate this email', 'Find related mail']
      : ['Summarize unread', 'What needs my reply?', 'What’s on my calendar today?', 'Find attachments from last week'];

  const send = async (value = text, request?: AgentRequest) => {
    const trimmed = value.trim();
    // A request for a new chat does not wait for the open one to finish.
    if (!trimmed || (sending && !request?.fresh)) return;
    if (!request) setText('');
    setHiddenCount(0);
    setShowHistory(false);
    stick.current = true;
    setAway(false);
    let target = request?.fresh ? undefined : thread;
    let token: number | undefined;
    try {
      // The live steps are keyed by chat, so the chat has to exist before the turn.
      if (!target) {
        target = (await actions.newThread.mutateAsync()).thread;
        setThread(target);
      }
      token = liveTurns.start(target.id, trimmed, target.messages.length);
      const contextRefs = allItems.flatMap((item) =>
        item.state === 'in-chat' || item.state === 'unavailable'
          ? []
          : item.targetIds.map((id) => ({ kind: item.kind, id, origin: item.origin })),
      );
      // "This email" is the open one, unless the user took its chip away.
      const pointed = openConversationId && selectedIds.size < 2
        && (!dismissedAuto.has(`auto-open:${openConversationId}`) || manualItems.some((item) => item.targetIds.includes(openConversationId)))
        ? openConversationId
        : undefined;
      const context = request?.context ?? (contextRefs.length > 0 || pointed ? { items: contextRefs, openConversationId: pointed } : undefined);
      const response = await actions.send.mutateAsync({
        threadId: target.id,
        text: trimmed,
        context,
      });
      liveTurns.settle(target.id, token);
      setThread(response.thread);
      // A request that brought its own context leaves the user's picks alone.
      if (!request?.context) {
        setManualItems([]);
        setDismissedAuto(new Set());
        setPickerOpen(false);
        setPickerQuery('');
      }
      setHiddenCount(response.redactions?.hidden ?? 0);
      if (response.pendingApproval) setPendingApproval(response.pendingApproval);
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    } finally {
      // The saved chat is now on screen, so the draft is no longer needed.
      if (target && token !== undefined) liveTurns.clear(target.id, token);
    }
  };

  const decide = async (approvalId: string, decision: 'approve' | 'deny') => {
    if (!thread || deciding || sending) return;
    const target = thread;
    setDeciding(true);
    // The run continues from here: the rest of its turn becomes the live draft,
    // with the answered card back to an ordinary row.
    const first = target.messages.findIndex((message) => message.parts.some((part) => part.type === 'approval'));
    const base = first < 0 ? target.messages.length : first;
    const seed = target.messages.slice(base).map((message) => ({
      ...message,
      parts: message.parts.filter((part) => part.type !== 'approval' || part.approval.id !== approvalId),
    }));
    const token = liveTurns.start(target.id, undefined, base, seed);
    try {
      const result = await approvalDecide(approvalId, decision);
      setPendingApproval(result.next.approval ?? undefined);
      if (result.status === 'stale' || result.status === 'expired') toast(t('This request is no longer waiting.'), { tone: 'negative' });
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Something went wrong.'), { tone: 'negative' });
    } finally {
      liveTurns.settle(target.id, token);
      try {
        const { thread: saved } = await mailCommand('agent_thread', { threadId: target.id });
        setThread((current) => (current?.id === saved.id ? saved : current));
      } catch {
        /* the live steps already on screen stay until the next refresh */
      }
      liveTurns.clear(target.id, token);
      setDeciding(false);
      for (const key of ['bootstrap', 'agent', 'conversations', 'conversation', 'categories', 'calendar', 'notes']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }
  };

  const stop = () => {
    if (thread) void actions.stop.mutateAsync(thread.id);
  };

  const startNew = async () => {
    try {
      const response = await actions.newThread.mutateAsync();
      setThread(response.thread);
      setText('');
      setHiddenCount(0);
      setShowHistory(false);
      stick.current = true;
    } catch {
      /* ignore */
    }
  };

  // Prompts from search, people and the summary card, including one made before
  // the panel was open.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    const run = () => {
      const request = takeAgentRequest();
      if (request) void sendRef.current(request.text, request);
    };
    run();
    return onAgentRequest(run);
  }, []);

  const chooseThread = (threadId: string) => {
    const found = bootstrap.data?.agent.threads.find((item) => item.id === threadId);
    if (found) setThread(found);
    setShowHistory(false);
    stick.current = true;
  };

  const panel = (
    <aside
      aria-label={t('Assistant')}
      data-agent-panel
      className={cn(
        'relative flex h-full min-h-0 shrink-0 flex-col border-s border-border-default-secondary bg-surface-default-primary',
      )}
      style={{ width }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('application/x-mailagent-message-ids')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDragOver(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={(event) => {
        const raw = event.dataTransfer.getData('application/x-mailagent-message-ids');
        setDragOver(false);
        if (!raw) return;
        event.preventDefault();
        try {
          const ids = JSON.parse(raw) as string[];
          const summaries = cachedSummaries();
          for (const id of ids) {
            const summary = summaries.find((item) => item.id === id);
            addManual({
              kind: 'conversation',
              id,
              label: summary?.subject ?? t('This email'),
              sublabel: summary?.participants[0]?.name,
            });
          }
        } catch {
          /* ignore */
        }
      }}
    >
      {dragOver ? (
        <div className="pointer-events-none absolute inset-1 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-border-brand-primary bg-surface-default-primary/85 text-sm font-medium text-content-brand-primary">
          {t('Drop to add as context')}
        </div>
      ) : null}
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border-default-secondary px-2">
        <span className="flex size-7 items-center justify-center rounded-full bg-surface-ai-secondary text-content-ai-primary">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <span className="truncate text-sm font-medium">{t('Assistant')}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="ms-2 inline-flex h-7 max-w-[170px] items-center gap-1 rounded-md border border-border-default-secondary px-1.5 text-xs text-content-default-secondary hover:bg-surface-hover">
              {provider?.local ? <HardDrive className="size-3.5" /> : <Cloud className="size-3.5" />}
              <span className="truncate">{model ?? t('Not connected')}</span>
              <ChevronDown className="size-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>{t('Change model')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={model}
              onValueChange={(value) => {
                const next = providers.data?.profiles.find((item) => item.model === value);
                if (next) void providerActions.select.mutateAsync(next.kind);
                setSettings({ defaultModel: value });
              }}
            >
              {(providers.data?.profiles ?? [])
                .filter((item) => item.configured && item.model)
                .map((item) => (
                  <DropdownMenuRadioItem key={item.kind} value={item.model}>
                    <span className="flex w-full items-center gap-1.5">
                      {item.local ? <HardDrive className="size-3.5" /> : <Cloud className="size-3.5" />}
                      <span className="truncate">{item.model}</span>
                      <Badge tone="neutral" className="ms-auto">{item.name}</Badge>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/settings/ai')}>{t('AI settings')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="ms-auto flex items-center gap-0.5">
          <Tooltip content={t('New chat')}><IconButton label={t('New chat')} size="sm" onClick={() => void startNew()}><Plus /></IconButton></Tooltip>
          <Tooltip content={t('History')}><IconButton label={t('History')} size="sm" active={showHistory} onClick={() => setShowHistory((current) => !current)}><History /></IconButton></Tooltip>
          {overlay || onClose ? <IconButton label={t('Close')} size="sm" onClick={onClose}><X /></IconButton> : null}
        </div>
      </header>

      <BannerStack includeProvider includeOffline={false} />
      <NoteSuggestions className={cn('px-3 pt-2', READING_COLUMN)} />
      {showHistory ? (
        <div className={cn('flex min-h-0 flex-1 flex-col', READING_COLUMN)} onKeyDown={(event) => { if (event.key === 'Escape') setShowHistory(false); }}>
          <ChatHistory
            threads={bootstrap.data?.agent.threads ?? []}
            currentId={thread?.id}
            onBack={() => setShowHistory(false)}
            onPick={chooseThread}
            onNew={() => void startNew()}
          />
        </div>
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto px-3 py-3">
              {(!thread || thread.messages.length === 0) && !live ? (
                <div className={cn('flex h-full flex-col items-center justify-center', READING_COLUMN)}>
                  <div className="mb-2 flex size-16 items-center justify-center rounded-full bg-surface-ai-secondary text-content-ai-primary">
                    <Sparkles className="size-8" aria-hidden="true" />
                  </div>
                  <h2 className="text-lg font-medium">{t('Ask about your mail')}</h2>
                  <p className="mt-1 max-w-[280px] text-center text-sm text-content-default-secondary">{messageOpen ? t('This email') : t('Your inbox is empty.')}</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                    {suggestions.map((suggestion) => (
                      <button key={suggestion} type="button" onClick={() => void send(t(suggestion))} className="inline-flex min-h-7 items-center gap-1 rounded-full border border-border-default-secondary bg-surface-default-primary px-2.5 py-1 text-xs hover:bg-surface-hover">
                        <Sparkles className="size-3 shrink-0 text-content-ai-primary" /> {t(suggestion)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className={cn('space-y-3', READING_COLUMN)}>
                  {(live ? thread?.messages.slice(0, live.baseCount) : thread?.messages)?.map((message, messageIndex) => (
                    <ChatMessage
                      key={`${message.id}-${messageIndex}`}
                      message={message}
                      refs={thread?.refs as Record<string, RefInfo> | undefined}
                      onDecide={(id, decision) => void decide(id, decision)}
                      deciding={deciding || sending}
                    />
                  ))}
                  {live ? (
                    <>
                      {live.userText !== undefined ? <ChatMessage message={{ id: `live-user-${live.baseCount}`, role: 'user', createdAt: '', text: live.userText, parts: [] }} /> : null}
                      {live.messages.map((message, index) => (
                        <ChatMessage
                          key={message.id}
                          message={message}
                          refs={thread?.refs as Record<string, RefInfo> | undefined}
                          streaming={!live.settled && index === live.messages.length - 1}
                          onDecide={(id, decision) => void decide(id, decision)}
                          deciding={deciding || sending}
                        />
                      ))}
                      {sending && (live.messages.length === 0 || !live.messages[live.messages.length - 1]!.parts.length) ? (
                        <div role="status" className="flex items-center gap-2 px-1 text-xs text-content-default-secondary">
                          <span className="flex gap-1" aria-hidden="true">
                            <span className="size-1.5 animate-pulse rounded-full bg-content-ai-primary" />
                            <span className="size-1.5 animate-pulse rounded-full bg-content-ai-primary [animation-delay:150ms]" />
                            <span className="size-1.5 animate-pulse rounded-full bg-content-ai-primary [animation-delay:300ms]" />
                          </span>
                          {t('Thinking…')}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              )}
            </div>
            {away ? (
              <button
                type="button"
                aria-label={t('Jump to latest')}
                onClick={() => { stick.current = true; setAway(false); scrollToEnd(true); }}
                className="absolute bottom-3 start-1/2 inline-flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-border-default-secondary bg-surface-default-primary text-content-default-secondary shadow-popover hover:text-content-default-primary rtl:translate-x-1/2"
              >
                <ArrowDown className="size-4" />
              </button>
            ) : null}
          </div>

          <div className="shrink-0 border-t border-border-default-secondary p-2">
            {hiddenCount > 0 ? (
              <div className="mb-1.5 text-2xs text-content-default-secondary">{t('Secrets hidden: {count}', { count: number(hiddenCount) })}</div>
            ) : null}
            <AgentContextTray
              accountId={activeAccountId}
              items={allItems}
              pickerOpen={pickerOpen}
              onPickerOpenChange={(open) => {
                setPickerOpen(open);
                if (!open) {
                  mentionStart.current = null;
                } else {
                  mentionStart.current = null;
                }
              }}
              pickerQuery={pickerQuery}
              onPickerQueryChange={setPickerQuery}
              hostLabel={provider?.local ? t('Runs on this computer') : provider?.host ? t('Sends to {host}', { host: provider.host }) : undefined}
              onPick={(picked) => {
                addManual(picked);
                setPickerOpen(false);
                setPickerQuery('');
                if (mentionStart.current !== null) {
                  const start = mentionStart.current;
                  mentionStart.current = null;
                  setText((current) => current.slice(0, start).trimEnd());
                }
              }}
              onRemove={(item) => {
                if (item.origin === 'manual') {
                  setManualItems((current) => current.filter((entry) => entry.id !== item.id));
                } else {
                  setDismissedAuto((current) => new Set(current).add(item.id));
                }
              }}
              onPin={(item) => {
                setDismissedAuto((current) => new Set(current).add(item.id));
                const summary = item.kind === 'conversation' ? cachedSummaries().find((entry) => entry.id === item.targetIds[0]) : undefined;
                addManual({
                  kind: item.kind,
                  id: item.targetIds[0] ?? item.id,
                  label: summary?.subject ?? (item.isSelectionGroup ? t('{count} selected', { count: item.targetIds.length }) : item.label),
                  sublabel: summary?.participants[0]?.name,
                });
              }}
              onRemoveLast={() => {
                setManualItems((current) => current.slice(0, -1));
              }}
            />
            <div className="relative rounded-xl border border-border-default-primary bg-surface-default-primary p-1.5 field-shell">
              {dictation.phase !== 'idle' ? (
                <VoiceRecorder
                  phase={dictation.phase}
                  level={dictation.level}
                  seconds={dictation.seconds}
                  text={[text.trim(), dictation.preview].filter(Boolean).join(' ')}
                  onDone={() => void dictation.finish()}
                  onCancel={() => { dictation.cancel(); requestAnimationFrame(() => composerRef.current?.focus()); }}
                />
              ) : (
              <>
                <Textarea
                  ref={composerRef}
                  bare
                  value={text}
                  onChange={(event) => {
                    const value = event.target.value;
                    setText(value);
                    const mention = value.match(/@([^\s@]*)$/);
                    if (mention && mention.index !== undefined) {
                      mentionStart.current = mention.index;
                      setPickerQuery(mention[1] ?? '');
                      setPickerOpen(true);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void send();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      event.currentTarget.blur();
                      const list = document.querySelector<HTMLElement>('[data-mail-list]');
                      list?.focus({ preventScroll: true });
                    }
                  }}
                  rows={1}
                  placeholder={t('Ask about your mail…')}
                  className="max-h-40 min-h-8 resize-none border-0 bg-transparent px-1 py-1 text-sm"
                />
                <div className="flex items-center justify-end gap-1">
                  {voiceEnabled ? <VoiceButton dictation={dictation} requested={voiceRequested} onRequestHandled={() => setVoiceRequested(false)} /> : null}
                  {sending ? (
                    <Button variant="ghost" size="sm" onClick={stop}><StopCircle className="size-4" /> {t('Stop')}</Button>
                  ) : (
                    <Button variant="primary" size="icon" className="size-7 rounded-lg" disabled={!text.trim()} onClick={() => void send()} aria-label={t('Send')}><ArrowUp className="size-4" /></Button>
                  )}
                </div>
              </>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <ContextMeter used={usedTokens} total={windowTokens} estimated={estimated} />
              <ProviderChip provider={provider} compact />
            </div>
            <p className="mt-1 text-center text-2xs text-content-default-secondary">{t('AI can make mistakes. Check important details.')}</p>
          </div>
        </div>
      )}
    </aside>
  );

  return panel;
}

function MailIcon() {
  return <span className="flex size-3.5 items-center justify-center rounded-[3px] bg-surface-brand-secondary text-content-brand-primary"><span className="block h-[2px] w-2 rounded bg-current" /></span>;
}
