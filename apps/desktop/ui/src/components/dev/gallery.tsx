import { Archive, ArchiveRestore, Bell, Flag, Folder, Inbox, Mail, MailOpen, Pin, Search, Sparkles, SquarePen, Trash2 } from 'lucide-react';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Badge, CategoryChip } from '@/components/ui/badge';
import { Avatar } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/misc';
import { AiBlock } from '@/components/ai/ai-block';
import { ToolLine } from '@/components/ai/tool-line';
import { ModelDownload, VoiceRecorder } from '@/components/ai/voice-input';
import { AttachmentTile } from '@/components/mail/attachment-tile';
import { attachments, agentMessages, pendingApproval } from '@/api/mock-data';
import { ApprovalCard } from '@/components/approval/approval-card';
import { SmartViewPill } from '@/components/mail/smart-view-pill';
import { CitationChip, UnknownCitation } from '@/components/ai/citation-chip';
import { TriageCard } from '@/components/ai/triage-card';
import { AgentContextTray } from '@/components/ai/agent-context-tray';
import { Chip, ChipRemove } from '@/components/ui/chip';
import { Combobox, Select } from '@/components/ui/combobox';
import { NumberField } from '@/components/ui/number-field';
import { RadioGroup, RadioItem } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/tabs';
import { ButtonRow } from '@/components/ui/button-row';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { FilterButton, FilterChips } from '@/components/mail/filter-bar';
import { AddressInput } from '@/components/ui/address-input';
import { Diff } from '@/components/notes/note-diff';
import { NoteSuggestionCard } from '@/components/notes/note-suggestions';
import { NoteButton, NoteWarning } from '@/components/notes/note-dialog';
import { Dock } from '@/components/shell/dock';
import { ComposerBar } from '@/components/composer/composer-host';
import { RecipientField } from '@/components/composer/recipient-field';
import type { MailFilters } from '@/router';
import { useApp } from '@/app/app-context';
import type { Contact, RefInfo, TriageResult } from '@/api/types';
import { navigate } from '@/router';
import { useState } from 'react';

const galleryRefs: Record<string, RefInfo> = {
  m1: { kind: 'mail', conversationId: 'c-budget', itemId: 'm-budget-3', subject: 'Q4 budget review', from: { name: 'Sara Ahmadi', email: 'sara@example.test' }, receivedAt: '2026-12-09T07:42:00.000Z' },
  p1: { kind: 'person', name: 'Sara Ahmadi', email: 'sara@example.test', title: 'Product lead', company: 'Example Co' },
  e1: { kind: 'event', eventId: 'ev-atlas', calendarId: 'cal-work', title: 'Atlas launch review', start: '2026-12-11T09:30:00.000Z', end: '2026-12-11T10:30:00.000Z', location: 'Room 2' },
  d1: { kind: 'draft', itemId: 'm-draft-1', subject: 'Re: Q4 budget review' },
};

const galleryTriage: TriageResult = {
  conversationId: 'c-budget',
  status: 'ready',
  view: 'needs-reply',
  viewSource: 'ai',
  reason: 'Sara asks two questions about the Q4 budget.',
  summary: 'Sara asks two questions about the Q4 budget and needs an answer by Thursday.',
  summaryState: 'present',
  actionNeeded: 'Confirm the headcount line.',
  categories: [
    { name: 'Finance', color: 'red', state: 'applied' },
    { name: 'Project', color: 'blue', state: 'suggested' },
  ],
  actions: [
    { id: 'a1', kind: 'draft_reply' },
    { id: 'a2', kind: 'create_event', hint: 'Add Thursday sign-off to the calendar' },
  ],
  updatedAt: '2026-12-09T10:33:00.000Z',
  model: 'qwen3:4b',
};

export function GalleryView() {
  const { t } = useI18n();
  const { activeAccountId } = useApp();
  const tool = agentMessages[1]?.parts.find((part) => part.type === 'tool');
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface-default-primary p-6">
      <div className="mx-auto max-w-[1000px] space-y-6">
        <header className="flex items-center gap-2">
          <h1 className="text-xl font-medium">{t('Component gallery')}</h1>
          <Badge tone="ai">{t('Dev')}</Badge>
          <Button variant="ghost" size="sm" className="ms-auto" onClick={() => navigate('/mail/f-inbox')}>{t('Back')}</Button>
        </header>

        <Section title="Buttons">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">{t('Continue')}</Button>
            <Button variant="secondary">{t('Cancel')}</Button>
            <Button variant="outline">{t('Edit')}</Button>
            <Button variant="ghost">{t('More')}</Button>
            <Button variant="soft"><Sparkles className="size-4" /> {t('Ask AI')}</Button>
            <Button variant="destructive">{t('Delete')}</Button>
            <Button variant="link">{t('Search the server too')}</Button>
            <Button variant="primary" loading>{t('Send')}</Button>
            <Button disabled>{t('Disabled')}</Button>
          </div>
          <div className="mt-2 flex gap-1">
            <IconButton label={t('Archive')}><Archive /></IconButton>
            <IconButton label={t('Restore')}><ArchiveRestore /></IconButton>
            <IconButton label={t('Flag')} active><Flag /></IconButton>
            <IconButton label={t('Search')} tone="brand"><Search /></IconButton>
          </div>
        </Section>

        <Section title="Inputs">
          <div className="grid max-w-[520px] gap-2">
            <Input placeholder={t('Search mail')} />
            <Input placeholder={t('Search mail')} dir="rtl" />
            <div className="flex items-center gap-2"><Checkbox defaultChecked /> <span className="text-sm">{t('All day')}</span><Switch defaultChecked className="ms-4" /><span className="text-sm">{t('Enabled')}</span></div>
          </div>
        </Section>

        <Section title="Badges">
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">{t('FYI')}</Badge>
            <Badge tone="brand">{t('Unread')}</Badge>
            <Badge tone="positive">{t('Connected')}</Badge>
            <Badge tone="negative">{t('External')}</Badge>
            <Badge tone="warning">{t('Tentative')}</Badge>
            <Badge tone="special">{t('New recipient')}</Badge>
            <Badge tone="ai" icon={<Sparkles className="size-3" />}>{t('AI')}</Badge>
            <CategoryChip name={t('Finance')} color="red" />
            <CategoryChip name={t('Project')} color="blue" />
            <CategoryChip name={t('Travel')} color="teal" />
            <CategoryChip name={t('Invoices')} color="red" variant="suggested" onAccept={() => undefined} onDismiss={() => undefined} />
            <CategoryChip name="red" color="gray" variant="uncatalogued" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(['needs-reply', 'waiting-reply', 'needs-action', 'fyi', 'newsletter', 'notification', 'done'] as const).map((view) => (
              <SmartViewPill key={view} view={view} reason="Sara asks a question" showAllLabels />
            ))}
            <SmartViewPill view="waiting-reply" overdue waitingDays={4} showAllLabels />
          </div>
        </Section>

        <Section title="AI triage">
          <div className="grid gap-3">
            <TriageCard accountId={activeAccountId} conversationId="gallery-ready" triage={galleryTriage} subject="Q4 budget review" />
            <TriageCard accountId={activeAccountId} conversationId="gallery-skipped" triage={{ conversationId: 'gallery-skipped', status: 'ready', view: 'fyi', viewSource: 'ai', reason: 'Short informational note.', summaryState: 'skipped', categories: [], actions: [{ id: 'a1', kind: 'summarize' }] }} />
            <TriageCard accountId={activeAccountId} conversationId="gallery-pending" triage={{ conversationId: 'gallery-pending', status: 'pending', categories: [], actions: [] }} />
            <TriageCard accountId={activeAccountId} conversationId="gallery-failed" triage={{ conversationId: 'gallery-failed', status: 'failed', errorKind: 'timeout', categories: [], actions: [] }} />
            <TriageCard accountId={activeAccountId} conversationId="gallery-off" triage={{ conversationId: 'gallery-off', status: 'off', categories: [], actions: [] }} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <CitationChip refId="m1" info={galleryRefs.m1!} />
              <CitationChip refId="p1" info={galleryRefs.p1!} />
              <CitationChip refId="e1" info={galleryRefs.e1!} />
              <CitationChip refId="d1" info={galleryRefs.d1!} />
              <UnknownCitation refId="m9" />
            </div>
            <AgentContextTray
              accountId={activeAccountId}
              items={[
                { id: 'auto', kind: 'conversation', targetIds: ['c-budget'], label: t('This email'), sublabel: 'Q4 budget review', origin: 'auto-open', state: 'ready', tokens: 640 },
                { id: 'manual', kind: 'person', targetIds: ['sara@example.test'], label: 'Sara Ahmadi', origin: 'manual', state: 'ready', tokens: 24 },
                { id: 'chat', kind: 'conversation', targetIds: ['c-atlas'], label: 'Atlas launch review', origin: 'auto-open', state: 'in-chat', tokens: 640 },
              ]}
              pickerOpen={false}
              onPickerOpenChange={() => undefined}
              pickerQuery=""
              onPickerQueryChange={() => undefined}
              onRemove={() => undefined}
              onPin={() => undefined}
              onPick={() => undefined}
            />
          </div>
        </Section>

        <Section title="Notes">
          <div className="grid max-w-[520px] gap-2">
            <Diff before={'Reply in their language.\nStart with Dear.\nSign as Mina.'} after={'Reply in their language.\nNo greeting.\nSign as Mina.'} />
            <NoteWarning />
            <NoteSuggestionCard suggestion={{ id: 'g', subject: 'RE: Q4 budget review', written: '', sent: '', changes: [{ key: 'composer', new: 'No greeting', reason: '' }] }} onReview={() => {}} />
            <NoteButton noteKey="sara@example.test" title="Sara Ahmadi" />
          </div>
        </Section>

        <Section title="Voice input">
          <div className="grid max-w-sm gap-4">
            <ModelDownload bytes={37_800_000} onDownload={() => undefined} onCancel={() => undefined} />
            <ModelDownload bytes={37_800_000} progress={{ done: 12, total: 37 }} onDownload={() => undefined} onCancel={() => undefined} />
            <ModelDownload bytes={37_800_000} error="The download was damaged. Try again." onDownload={() => undefined} onCancel={() => undefined} />
            <ModelDownload bytes={37_800_000} busy onDownload={() => undefined} onCancel={() => undefined} />
            {(['starting', 'listening', 'transcribing'] as const).map((phase) => (
              <div key={phase} className="rounded-xl border border-border-default-primary p-1.5">
                <VoiceRecorder phase={phase} level={0.3} seconds={7} text={phase === 'starting' ? '' : 'Summarize my unread mail'} onDone={() => undefined} onCancel={() => undefined} />
              </div>
            ))}
          </div>
        </Section>

        <Section title="Controls">
          <ControlsGallery />
        </Section>

        <Section title="People">
          <div className="flex items-center gap-3">
            <Avatar name="Sara Ahmadi" email="sara@example.test" size={64} />
            <Avatar name="Ali R." email="ali@ext.com" size={40} />
            <Avatar name="Roya Karimi" email="roya@example.test" size={32} stacked />
            <Avatar name="مریم حسینی" email="maryam@example.test" size={24} />
          </div>
        </Section>

        <Section title="Attachments">
          <div className="flex flex-wrap gap-2">{Object.values(attachments).map((attachment) => <AttachmentTile key={attachment.id} attachment={attachment} />)}</div>
        </Section>

        <Section title="AI">
          <div className="space-y-2">
            <AiBlock label="AI summary" model="llama3.3">The thread is about the Q4 budget. Sara needs a reply before Thursday.</AiBlock>
            <AiBlock label="AI suggestion" model="llama3.3" loading>loading</AiBlock>
            {tool?.type === 'tool' ? <ToolLine tool={tool.tool} /> : null}
            <ToolLine tool={{ id: 'gallery-auto', name: 'save_category', label: 'Save category', summary: 'Travel', status: 'completed', input: [], automatic: true }} />
          </div>
        </Section>

        <Section title="States">
          <div className="grid gap-2">
            <div className="space-y-1"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>
            <div className="flex items-center gap-2 rounded-lg bg-surface-warning-secondary px-3 py-2 text-sm text-content-warning-on-secondary">{t('Pictures in this message are hidden to protect your privacy.')}</div>
          </div>
        </Section>

        <Section title="Folder actions">
          <p className="mb-2 text-xs text-content-default-secondary">{t('Right-click a folder: Mark all as read targets that folder; Pin to Favorites persists in settings, custom folders included.')}</p>
          <div className="flex flex-wrap gap-2">
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <button type="button" className="flex h-9 items-center gap-2 rounded-md border border-border-default-secondary px-3 text-sm">
                  <Folder className="size-4" /> <span className="truncate">Custom folder</span> <Pin className="size-3 text-content-default-secondary opacity-60" />
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem icon={<MailOpen />}>{t('Mark all as read')}</ContextMenuItem>
                <ContextMenuItem icon={<Pin />}>{t('Pin to Favorites')}</ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <button type="button" className="flex h-9 items-center gap-2 rounded-md border border-border-default-secondary px-3 text-sm">
                  <Folder className="size-4" /> <span className="truncate">Inbox</span>
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem icon={<MailOpen />}>{t('Mark all as read')}</ContextMenuItem>
                <ContextMenuItem icon={<Trash2 />} destructive>{t('Empty folder')}</ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </div>
        </Section>

        <Section title="Approval">
          <div className="max-w-[420px] space-y-3">
            <ApprovalCard approval={pendingApproval} onDecide={() => undefined} />
            <ApprovalCard approval={{ ...pendingApproval, id: 'gallery-event', op: 'create_event', actionTitle: 'Create calendar event', recipients: undefined, subject: undefined, body: undefined, affected: undefined, attachments: undefined, event: { title: 'Atlas launch review', start: '2026-12-27T10:00:00+03:30', end: '2026-12-27T11:00:00+03:30', location: 'Room 2', allDay: false } }} onDecide={() => undefined} />
            <ApprovalCard approval={{ ...pendingApproval, id: 'gallery-reply', replyingTo: { from: 'Sara Ahmadi', subject: 'Q4 budget review', date: '2026-12-09T07:42:00Z' } }} onDecide={() => undefined} />
          </div>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="rounded-xl border border-border-default-secondary p-4">
      <h2 className="mb-3 text-sm font-medium">{t(title)}</h2>
      {children}
    </section>
  );
}

const gallerySelect = [
  { value: 'auto', label: 'Auto' },
  { value: 'jalali', label: 'Jalali' },
  { value: 'gregorian', label: 'Gregorian' },
];

const galleryModels = [
  { value: 'codex|gpt-6-luna', label: 'gpt-6-luna', group: 'OpenAI Codex' },
  { value: 'codex|gpt-6', label: 'gpt-6', group: 'OpenAI Codex' },
  { value: 'ollama|qwen3:4b', label: 'qwen3:4b', group: 'Ollama', description: 'local' },
];

function ControlsGallery() {
  const { t } = useI18n();
  const { activeAccountId } = useApp();
  const [select, setSelect] = useState('auto');
  const [model, setModel] = useState('codex|gpt-6-luna');
  const [segment, setSegment] = useState('suggest');
  const [address, setAddress] = useState('');
  const [dockOpen, setDockOpen] = useState(true);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [recipients, setRecipients] = useState<Contact[]>([]);
  const [days, setDays] = useState(3);
  const [radio, setRadio] = useState('3');
  const [filters, setFilters] = useState<MailFilters | undefined>({ views: ['needs-reply'], categories: ['Finance'], unread: true, allFolders: true });
  void activeAccountId;
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Select and Combobox')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Select label="Select" value={select} onChange={setSelect} options={gallerySelect} className="w-52" />
          <Select label="Select disabled" value="auto" onChange={() => undefined} options={gallerySelect} disabled className="w-52" />
          <Select label="Select empty" value="" onChange={() => undefined} options={gallerySelect} placeholder="Choose" className="w-52" />
          <Combobox label="Combobox" value={model} onChange={setModel} options={galleryModels} custom={(text) => [{ value: `codex|${text}`, label: `Use “${text}”`, group: 'Type a model id' }]} className="w-64" />
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Panel motion')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="lg" className="w-56 justify-start font-semibold"><SquarePen /> {t('New message')}</Button>
          <Button variant="secondary" size="sm" onClick={() => setDockOpen(!dockOpen)}>{t('Toggle docked panel')}</Button>
          <Button variant="secondary" size="sm" onClick={() => setOverlayOpen(!overlayOpen)}>{t('Toggle overlay panel')}</Button>
        </div>
        <div className="relative flex h-40 overflow-hidden rounded-xl border border-border-default-secondary">
          <div className="min-w-0 flex-1 p-3 text-sm text-content-default-secondary">{t('Content beside the panels')}</div>
          <Dock open={dockOpen} mode="docked" edge="end" width={220} className="flex min-h-0 shrink-0">
            <div className="w-[220px] border-s border-border-default-secondary bg-surface-default-secondary p-3 text-sm">{t('Docked panel')}</div>
          </Dock>
          <Dock open={overlayOpen} mode="overlay" edge="end" width={220} className="absolute inset-y-0 end-0 z-30 shadow-dialog" onScrimClick={() => setOverlayOpen(false)}>
            <div className="h-full w-[220px] bg-surface-default-primary p-3 text-sm">{t('Overlay panel')}</div>
          </Dock>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Unfinished message')}</h3>
        <ComposerBar subject="Re: Atlas launch — checklist" onContinue={() => {}} onClose={() => {}} />
        <ComposerBar subject="" onContinue={() => {}} />
        <CategoryChip name="Finance" color="red" onDismiss={() => {}} />
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Address fields')}</h3>
        <div className="grid max-w-md gap-2">
          <AddressInput label="Address" value={address} onChange={setAddress} placeholder="Name or address" />
          <div className="rounded-lg border border-border-default-secondary">
            <RecipientField id="gallery-recipients" accountEmail="mina@example.test" label="To" value={recipients} onChange={setRecipients} />
          </div>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Segmented control')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl label="Segments" value={segment} onChange={setSegment} options={[{ value: 'suggest', label: 'Suggest categories (recommended)' }, { value: 'auto', label: 'Apply automatically' }]} />
          <SegmentedControl label="Segments disabled" disabled value="a" onChange={() => undefined} options={[{ value: 'a', label: 'Left' }, { value: 'b', label: 'Right' }]} />
          <div className="w-48"><SegmentedControl label="Segments narrow" value="a" onChange={() => undefined} options={[{ value: 'a', label: 'A long first option' }, { value: 'b', label: 'A long second option' }]} /></div>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Number field and radio group')}</h3>
        <div className="flex flex-wrap items-start gap-4">
          <NumberField label="Days" min={1} max={30} value={days} onChange={setDays} />
          <NumberField label="Days disabled" min={1} max={30} value={3} onChange={() => undefined} disabled />
          <NumberField label="Days at minimum" min={1} max={30} value={1} onChange={() => undefined} />
          <RadioGroup value={radio} onValueChange={setRadio} aria-label="Recent mail">
            <RadioItem value="new">Only new mail</RadioItem>
            <RadioItem value="3" description="About 24 conversations">Last 3 days</RadioItem>
            <RadioItem value="14" disabled>Last 14 days</RadioItem>
          </RadioGroup>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Chips')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Chip><bdi className="truncate">Plain</bdi></Chip>
          <Chip tone="quiet"><bdi className="truncate">Quiet, removable</bdi><ChipRemove label="Remove quiet" onClick={() => undefined} /></Chip>
          <Chip tone="dashed"><bdi className="truncate">Suggested</bdi><ChipRemove label="Remove suggested" onClick={() => undefined} /></Chip>
          <Chip tone="invalid"><bdi className="truncate">not-an-address</bdi><ChipRemove label="Remove invalid" onClick={() => undefined} /></Chip>
          <Chip className="max-w-[140px]"><bdi className="truncate">A very long label that has to truncate</bdi><ChipRemove label="Remove long" onClick={() => undefined} /></Chip>
          <Chip size="md"><bdi className="truncate">Medium</bdi><ChipRemove label="Remove medium" onClick={() => undefined} /></Chip>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Button row')}</h3>
        <div className="w-72 rounded-lg border border-border-default-secondary p-2">
          <ButtonRow>
            <Button size="sm">Triage recent mail…</Button>
            <Button size="sm">Re-run on recent mail…</Button>
            <Button size="sm" variant="destructive">Clear all triage results</Button>
          </ButtonRow>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="text-xs font-medium text-content-default-secondary">{t('Filters')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <FilterButton filters={filters} onChange={setFilters} folderId="f-inbox" onFolderChange={() => undefined} />
          <FilterChips filters={filters} onChange={setFilters} />
        </div>
      </div>
    </div>
  );
}
