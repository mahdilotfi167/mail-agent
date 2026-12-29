import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@/app/app-context';
import { useRunAction } from '@/app/actions';
import { useSettings } from '@/app/settings-context';
import { navigate, useRoute } from '@/router';
import { useI18n } from '@/i18n/i18n';
import { Rail } from '@/components/shell/rail';
import { Sidebar } from '@/components/shell/sidebar';
import { Dock } from '@/components/shell/dock';
import { Splitter } from '@/components/shell/splitter';
import { BannerStack } from '@/components/states/banners';
import { Toasts } from '@/components/states/toasts';
import { MessageList } from '@/components/mail/message-list';
import { Reader } from '@/components/mail/reader';
import { AgentPanel } from '@/components/ai/agent-panel';
import { Composer } from '@/components/composer/composer';
import { ComposerHost, ComposerSlot, useComposerAway } from '@/components/composer/composer-host';
import { CommandPalette } from '@/components/shell/command-palette';
import { NoteSuggestionNotice } from '@/components/notes/note-suggestions';
import { ShortcutsDialog } from '@/components/shell/shortcuts-dialog';
import { CalendarView } from '@/components/calendar/calendar-view';
import { PeopleView } from '@/components/people/people-view';
import { TasksView } from '@/components/tasks/tasks-view';
import { AutomationsView } from '@/components/automations/automations-view';
import { SettingsView } from '@/components/settings/settings-view';
import { OnboardingView } from '@/components/onboarding/onboarding-view';
import { GalleryView } from '@/components/dev/gallery';
import { cn } from '@/lib/utils';
import { AGENT_MIN_WIDTH, LIST_DEFAULT_WIDTH, LIST_MIN_WIDTH, agentPanelMax, clampAgentWidth, messageListMax, useViewportWidth } from '@/lib/panel-limits';
import { openMessageWindow } from '@/api/windows';
import { isTauri } from '@/api/native';
import { subscribeTriage } from '@/api/triage-live';
import { mailCommand } from '@/api/client';
import type { SyncState } from '@/api/types';
import { useBootstrap } from '@/data/hooks';

interface SyncEventPayload {
  status: SyncState['status'];
  lastSyncedAt?: number | null;
  changedFolders: string[];
  newCount: number;
  stream?: SyncState['stream'];
}

function syncStatusMessage(status: SyncState['status'], t: (key: string) => string): string {
  switch (status) {
    case 'syncing':
      return t('Syncing…');
    case 'offline':
      return t('Offline');
    case 'paused':
      return t('Sync paused');
    case 'error':
      return t('Failed');
    default:
      return t('Up to date');
  }
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof window === 'undefined' ? false : window.matchMedia(query).matches));
  useEffect(() => {
    const media = window.matchMedia(query);
    const listener = () => setMatches(media.matches);
    media.addEventListener('change', listener);
    setMatches(media.matches);
    return () => media.removeEventListener('change', listener);
  }, [query]);
  return matches;
}

export function AppShell() {
  const route = useRoute();
  const { settings } = useSettings();
  const {
    ready,
    error,
    showOnboarding,
    markOnboardingSeen,
    composer,
    openComposer,
    activeAccountId,
    accounts,
    applySync,
  } = useApp();
  const { t } = useI18n();
  const { toast } = useApp();
  const runAction = useRunAction();
  const queryClient = useQueryClient();
  const narrow = useMediaQuery('(max-width: 1199px)');
  const medium = useMediaQuery('(max-width: 1439px)');
  const openConversationId = route.name === 'mail' ? route.conversationId : undefined;
  // The inline composer is drawn into this element, so moving it does not reset it.
  const [composerHost] = useState(() => {
    const element = document.createElement('div');
    element.className = 'contents';
    return element;
  });

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event').then(({ listen }) => {
      void listen<SyncEventPayload>('mailagent://sync', (event) => {
        const payload = event.payload;
        applySync({
          status: payload.status,
          message: syncStatusMessage(payload.status, t),
          lastSyncedAt: payload.lastSyncedAt ? new Date(payload.lastSyncedAt).toISOString() : undefined,
          stream: payload.stream,
        });
        if (payload.changedFolders.length === 0) return;
        void queryClient.invalidateQueries({ queryKey: ['conversations'] });
        void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
        if (openConversationId) {
          void queryClient.invalidateQueries({ queryKey: ['conversation'] });
        }
      }).then((dispose) => {
        unlisten = dispose;
      });
    });
    return () => unlisten?.();
  }, [applySync, openConversationId, queryClient, t]);

  useEffect(() => {
    const dispose = subscribeTriage(() => {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['conversation'] });
      void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['triage-status'] });
    });
    return dispose;
  }, [queryClient]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event').then(({ listen }) => {
      void listen<string>('mailagent://open-conversation', (event) => {
        const conversationId = event.payload;
        if (typeof conversationId !== 'string' || !conversationId) return;
        window.location.hash = `/mail/f-inbox/${encodeURIComponent(conversationId)}`;
      }).then((dispose) => {
        unlisten = dispose;
      });
    });
    return () => unlisten?.();
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event').then(({ listen }) => {
      void listen<string>('mailagent://shell-intent', (event) => {
        if (event.payload === 'new-message') document.dispatchEvent(new CustomEvent('mailagent:compose-new'));
        else if (event.payload === 'open-inbox') window.location.hash = '/mail/f-inbox';
        else if (event.payload === 'pause-sync') void mailCommand('sync_action', { action: 'pause' }).then(() => toast(t('Sync paused')));
        else if (event.payload === 'pause-automations') toast(t('Pause automations'));
        else runAction(event.payload, route.name === 'mail' ? (route.conversationId ? 'reader' : 'list') : 'global');
      }).then((dispose) => { unlisten = dispose; });
    });
    return () => unlisten?.();
  }, [route, runAction, toast, t]);

  if (!ready && !error) {
    return <BootScreen label={t('Loading')} />;
  }

  if (route.name === 'composer') {
    return (
      <div className="flex h-full flex-col bg-surface-default-secondary">
        <BannerStack />
        <div className="mx-auto min-h-0 w-full max-w-[760px] flex-1 bg-surface-default-primary shadow-dialog">
          <Composer
            standalone
            initial={readComposerInitial()}
            onClose={() => {
              if (window.opener) window.close();
              else window.location.hash = '/mail/f-inbox';
            }}
          />
        </div>
        <Toasts />
      </div>
    );
  }

  if (route.name === 'onboarding' || showOnboarding) {
    return <OnboardingView onDone={() => { markOnboardingSeen(); window.location.hash = '/mail/f-inbox'; }} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-surface-default-primary">
      <div className="flex min-h-0 flex-1">
        <Rail />
        <div className="flex min-w-0 flex-1 flex-col">
          <BannerStack />
          <div className="relative flex min-h-0 flex-1">
            {route.name === 'mail' ? (
              <MailWorkspace narrow={narrow} medium={medium} composerHost={composerHost} />
            ) : route.name === 'calendar' ? (
              <ViewIn key="calendar"><CalendarView /></ViewIn>
            ) : route.name === 'people' ? (
              <ViewIn key="people"><PeopleView /></ViewIn>
            ) : route.name === 'tasks' ? (
              <ViewIn key="tasks"><TasksView /></ViewIn>
            ) : route.name === 'automations' ? (
              <ViewIn key="automations"><AutomationsView /></ViewIn>
            ) : route.name === 'settings' ? (
              <ViewIn key="settings"><SettingsView /></ViewIn>
            ) : route.name === 'gallery' ? (
              <GalleryView />
            ) : (
              <MailWorkspace narrow={narrow} medium={medium} composerHost={composerHost} />
            )}
            <AssistantDock narrow={narrow} medium={medium} />
          </div>
        </div>
      </div>
      {/* Under the columns, so a set-aside message is a strip along the bottom. */}
      <ComposerHost host={composerHost} />
      <MailCommands accountId={activeAccountId} openComposer={openComposer} />
      <CommandPalette />
      <NoteSuggestionNotice />
      <ShortcutsDialog />
      <Toasts />
    </div>
  );
}

/** A section other than mail fades in when it is opened, and never when mail refreshes. */
function ViewIn({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-1 animate-view-in">{children}</div>;
}

function MailWorkspace({ narrow, medium, composerHost }: { narrow: boolean; medium: boolean; composerHost: HTMLElement }) {
  const route = useRoute();
  const { settings } = useSettings();
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarWidth,
    setSidebarWidth,
    agentOpen,
    listWidth,
    setListWidth,
    composer,
    activeAccountId,
    clearSelection,
  } = useApp();
  const composerAway = useComposerAway();

  const bootstrap = useBootstrap();
  const routeFolderId = route.name === 'mail' ? route.folderId : 'f-inbox';
  const inbox = bootstrap.data?.folders.find((folder) => folder.accountId === activeAccountId && folder.kind === 'inbox');
  const folderMissing = Boolean(inbox && routeFolderId !== 'f-inbox' && routeFolderId !== 'f-unified'
    && !bootstrap.data?.folders.some((folder) => folder.id === routeFolderId));
  const conversationId = route.name === 'mail' && !folderMissing ? route.conversationId : undefined;
  // The router's `f-inbox` alias is a mock id. In native mode, resolve it to the
  // real Exchange inbox (the folder whose kind is 'inbox') from the backend list.
  const folderId =
    folderMissing || (routeFolderId === 'f-inbox' && isTauri())
      ? (inbox?.id ?? routeFolderId)
      : routeFolderId;
  const readingOff = settings.readingPane === 'off' && Boolean(conversationId);
  const sidebarFlyout = narrow && !sidebarCollapsed;
  const viewport = useViewportWidth();
  const dockedSidebar = !narrow && !sidebarCollapsed ? sidebarWidth : 0;
  const listMax = messageListMax(viewport, dockedSidebar, agentOpen && !medium);
  const listShown = Math.min(listWidth, listMax);
  useEffect(() => {
    if (folderMissing) {
      clearSelection();
      navigate(`/mail/${encodeURIComponent(folderId)}`);
    }
  }, [clearSelection, folderId, folderMissing]);

  useEffect(() => {
    if (narrow && !sidebarCollapsed) setSidebarCollapsed(true);
    // Only react to the window crossing the breakpoint, not user toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrow]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <Dock open={!narrow && !sidebarCollapsed} mode="docked" edge="start" width={sidebarWidth + 1} className="flex min-h-0 shrink-0">
        <Sidebar />
        <Splitter value={sidebarWidth} onChange={setSidebarWidth} min={200} max={360} defaultValue={240} label="Sidebar" />
      </Dock>
      <Dock
        open={sidebarFlyout}
        mode="overlay"
        edge="start"
        width={sidebarWidth}
        className="absolute inset-y-0 start-0 z-40 shadow-dialog"
        onScrimClick={() => setSidebarCollapsed(true)}
      >
        <Sidebar onClose={() => setSidebarCollapsed(true)} />
      </Dock>

      <div className="flex min-h-0 min-w-0 flex-1">
        {settings.readingPane === 'bottom' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 shrink-0 flex-col" style={{ height: '46%' }}>
              <MessageList folderId={folderId} width="fill" />
            </div>
            <div className="flex min-h-0 flex-1 flex-col border-t border-border-default-secondary">
              <Reader conversationId={conversationId} folderId={folderId} />
              {composer?.inline && !composerAway ? <ComposerSlot host={composerHost} /> : null}
            </div>
          </div>
        ) : (
          <>
            {!readingOff ? (
              <>
                <MessageList folderId={folderId} width={listShown} />
                <Splitter
                  value={listShown}
                  onChange={(width) => { if (width !== listShown) setListWidth(width); }}
                  min={LIST_MIN_WIDTH}
                  max={listMax}
                  defaultValue={Math.min(LIST_DEFAULT_WIDTH, listMax)}
                  label="Message list"
                />
              </>
            ) : null}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {readingOff && conversationId ? (
                <div className="flex h-10 shrink-0 items-center border-b border-border-default-secondary px-2">
                  <button type="button" onClick={() => window.location.hash = `/mail/${encodeURIComponent(folderId)}`} className="text-sm text-content-brand-primary">← {import.meta.env.DEV ? 'Back' : ''}</button>
                </div>
              ) : null}
              <Reader conversationId={conversationId} folderId={folderId} />
              {composer?.inline && !composerAway ? <ComposerSlot host={composerHost} /> : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The assistant, beside whichever section is open. */
function AssistantDock({ narrow, medium }: { narrow: boolean; medium: boolean }) {
  const route = useRoute();
  const { settings } = useSettings();
  const { agentOpen, setAgentOpen, agentWidth, setAgentWidth, sidebarCollapsed, sidebarWidth, listWidth } = useApp();
  const viewport = useViewportWidth();
  const mail = route.name === 'mail';
  const sidebar = mail && !narrow && !sidebarCollapsed ? sidebarWidth : 0;
  const readingOff = settings.readingPane === 'off' && route.name === 'mail' && Boolean(route.conversationId);
  // Only what sits beside the reader counts against the assistant's room.
  const agentMax = agentPanelMax({
    viewport,
    sidebar,
    list: mail && settings.readingPane !== 'bottom' && !readingOff
      ? Math.min(listWidth, messageListMax(viewport, sidebar, agentOpen && !medium))
      : 0,
    overlay: medium,
  });
  // The saved width is kept as chosen; only what is drawn is limited.
  const agentShown = clampAgentWidth(agentWidth, agentMax);

  return (
    <Dock
      open={agentOpen}
      mode={medium ? 'overlay' : 'docked'}
      edge="end"
      width={agentShown + 1}
      className={cn('flex min-h-0 shrink-0', medium && 'absolute inset-y-0 end-0 z-30 shadow-dialog')}
    >
      <Splitter
        value={agentShown}
        onChange={setAgentWidth}
        min={AGENT_MIN_WIDTH}
        max={agentMax}
        defaultValue={Math.min(400, agentMax)}
        invert
        label="Agent panel"
      />
      <AgentPanel width={agentShown} overlay={medium} onClose={() => setAgentOpen(false)} />
    </Dock>
  );
}

function BootScreen({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center bg-surface-default-primary">
      <div className="flex flex-col items-center gap-3">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-surface-brand-primary text-content-brand-on-primary animate-pulse">
          <span className="text-lg font-bold">M</span>
        </div>
        <span className="text-sm text-content-default-secondary">{label}</span>
      </div>
    </div>
  );
}

function readComposerInitial() {
  try {
    const raw = localStorage.getItem('mailagent:composer-draft:v1');
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return {
    accountId: 'acc-1',
    to: [],
    cc: [],
    bcc: [],
    subject: '',
    body: '',
    attachments: [],
    kind: 'new' as const,
  };
}

function MailCommands({ accountId, openComposer }: { accountId: string; openComposer: ReturnType<typeof useApp>['openComposer'] }) {
  useEffect(() => {
    const compose = () => {
      openComposer({
        draft: { accountId, to: [], cc: [], bcc: [], subject: '', body: '', attachments: [], kind: 'new' },
      });
    };
    const openWindow = (event: Event) => {
      const messageId = (event as CustomEvent<string>).detail;
      if (!messageId) return;
      void openMessageWindow(accountId, messageId);
    };
    document.addEventListener('mailagent:compose-new', compose);
    document.addEventListener('mailagent:open-composer', compose);
    document.addEventListener('mailagent:open-window', openWindow as EventListener);
    return () => {
      document.removeEventListener('mailagent:compose-new', compose);
      document.removeEventListener('mailagent:open-composer', compose);
      document.removeEventListener('mailagent:open-window', openWindow as EventListener);
    };
  }, [accountId, openComposer]);

  return null;
}
