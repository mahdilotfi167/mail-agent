# UI ↔ native contract (apps/desktop)

Status: **draft for lead integration, 2026-12-09**. The UI is built against this
contract in browser mock mode; the native side should implement it in
`crates/app-runtime` (`Runtime::dispatch`) and the Tauri command layer.

## Calls

### Main window

```ts
invoke('mail_command', { request }) => Promise<JsonValue>
```

- `request` is a JSON object with a snake_case `op` plus camelCase fields.
- Success resolves with the response object documented below.
- Failure rejects with a readable string (Tauri `Err(String)`); the UI shows it
  as an inline error. No stack traces, credentials or raw EWS/XML cross the IPC.
- The UI never sends credentials. Tokens, provider keys and the mailbox session
  stay native. In particular, `connect_exchange` carries only non-secret account
  metadata; the native runtime obtains passwords through the OS keychain and
  never returns them to the webview.
- Streaming (agent tokens, sync progress) is not part of this first contract.
  Until Channels are wired, `agent_send` returns a complete thread snapshot and
  the UI animates it locally. Channel/event additions must be additive.

### Approvals (answered in the chat)

```ts
invoke('approval_list') => PendingApprovals
invoke('approval_decide', { approvalId, decision }) => ApprovalDecisionResult
```

Accepted from the main window only, checked by window label. They do **not** go
through `Runtime::dispatch`; the runtime rejects approval ops on the
`mail_command` surface. Each waiting request is an `AgentPart`
`{type:'approval', approval}` (and a live event of the same shape) carrying the
whole review, with `approval.callId` naming the tool row it answers. A resumed
run streams on the same live channel; `seq` keeps increasing across resumes.

With the `agentAutoApprove` setting, drafts, category changes and events without
attendees are approved by the runtime (still recorded, with a permit) and their
rows carry `automatic: true`. Invitations and inbox rules always ask.

### Window helpers (separate, shell-only)

`open_composer_window({ draftId? })`, `open_message_window({ accountId, messageId })`,
`focus_approval_window()`. These are UI/window plumbing, not mail operations.

### Voice input

```ts
invoke('voice_status') => { languages: { code, installed, downloadBytes }[], downloading: string|null }
invoke('voice_install', { language })        // resolves when downloaded; rejects 'Cancelled'
invoke('voice_cancel_install')
invoke('voice_remove', { language })         // also removes languages sharing the model
invoke('voice_start', { language, session }) // resolves once the microphone is open
invoke('voice_finish') => { text }           // '' when nothing was said
invoke('voice_cancel')
```

Main window only. These are shell commands, not `Runtime::dispatch` ops: capture
(`cpal`) and recognition (`crates/voice`) are native, so audio never reaches the
webview or the disk. Events on `mailagent://voice`:
`{type:'progress', language, done, total}`,
`{type:'level', session, level}` (0–1), `{type:'preview', session, text}`, and
`{type:'limit'|'device-lost', session}`, after which the UI calls
`voice_finish`. `session` is chosen by the UI and drops late events. A recording
stops at 5 minutes. Settings keys: `voiceButton`, `voiceLanguage` (empty follows
the UI language) and `voiceAutoSend`.

## Shared shapes (camelCase)

```ts
type Id = string;
type Iso = string;

interface Account { id: Id; displayName: string; email: string; color: string;
  server: string; signInMethod: 'negotiate'|'ntlm'|'basic'|'oauth'; status: 'ok'|'signed-out'|'error'; unread: number }
interface Folder { id: Id; accountId: Id; parentId: Id|null; name: string;
  kind: 'inbox'|'drafts'|'sent'|'archive'|'deleted'|'junk'|'outbox'|'custom';
  unread: number; total: number; pinned?: boolean }
interface CategoryDef {
  name: string; color: CategoryColor; description: string; aiEnabled: boolean;
  count: number; source: 'exchange' | 'local'
}
interface UncataloguedCategory { name: string; count: number }
interface CategoryTag { name: string; color: CategoryColor }
type CategoryColor = 'red'|'orange'|'yellow'|'green'|'teal'|'blue'|'purple'|'pink'|'gray'|'brown';

type TriageLabel = 'needs-reply'|'waiting-reply'|'needs-action'|'fyi'|'newsletter'|'notification'|'done'|'vip';
type TriageActionKind = 'draft_reply'|'draft_followup'|'create_event'|'summarize'|'translate'|'ask_about_attachment'|'find_related'|'create_rule';
interface TriageCategory { name: string; color: CategoryColor; state: 'suggested'|'applied' }
interface TriageAction { id: string; kind: TriageActionKind; hint?: string }
interface TriageResult {
  conversationId: Id;
  status: 'ready' | 'pending' | 'stale' | 'failed' | 'off';
  view?: TriageLabel; viewSource?: 'ai' | 'user';
  reason?: string; summary?: string; summaryState?: 'present'|'skipped'|'missing';
  actionNeeded?: string; categories: TriageCategory[]; actions: TriageAction[];
  overdue?: boolean; waitingDays?: number; done?: boolean;
  updatedAt?: Iso; model?: string; errorKind?: 'auth'|'rate'|'timeout'|'invalid'|'other';
}
interface TriageStatus {
  state: 'off' | 'on' | 'unavailable';
  model?: { provider: string; model: string; host?: string; local: boolean };
  unavailableReason?: 'provider-removed' | 'signed-out' | 'model-missing';
  paused: boolean; queued: number; running: boolean;
  today: { calls: number; failures: number; inputTokens: number; outputTokens: number; costMicros?: number; cap: number };
  lastError?: string; capReachedUntil?: Iso;
}
interface InboxRuleSummary { id: Id; displayName: string; priority?: number; enabled: boolean;
  conditionsSummary?: string; actionsSummary?: string }

interface Contact { id?: Id; name: string; email: string; title?: string;
  company?: string; external?: boolean; directory?: boolean }

interface Attachment { id: Id; name: string; size: number; mime: string;
  kind: 'file'|'image'|'calendar'|'document'|'archive'; dangerous?: boolean }

interface ConversationSummary { id: Id; accountId: Id; folderId: Id; subject: string;
  participants: Contact[]; preview: string; receivedAt: Iso;
  unreadCount: number; messageCount: number; hasAttachments: boolean;
  flagged: boolean; categories: CategoryColor[]; categoryTags?: CategoryTag[];
  importance: 'normal'|'high'|'low';
  draft?: boolean; meeting?: boolean; aiTriage?: TriageLabel; aiSummary?: string }

interface MailBody { mode: 'text'|'adaptive'|'paper'; text?: string; html?: string }

interface MailMessage { id: Id; conversationId: Id; accountId: Id; folderId: Id;
  from: Contact; to: Contact[]; cc: Contact[]; bcc: Contact[];
  subject: string; preview: string; receivedAt: Iso; unread: boolean;
  flagged: boolean; categories: CategoryColor[]; categoryTags?: CategoryTag[];
  importance: 'normal'|'high'|'low';
  body: MailBody; attachments: Attachment[]; externalSender: boolean;
  remoteContent: boolean; draft?: boolean; meeting?: Meeting }

interface Meeting { id: Id; title: string; start: Iso; end: Iso; timeZone: string;
  location?: string; organizer: Contact; attendees: Contact[];
  myResponse: 'needs-action'|'accepted'|'tentative'|'declined';
  conflicts?: string[]; onlineUrl?: string }

interface Calendar { id: Id; name: string; color: CategoryColor; visible: boolean; primary?: boolean }
interface CalendarEvent { id: Id; calendarId: Id; title: string; start: Iso; end: Iso;
  allDay?: boolean; location?: string; attendees?: Contact[]; notes?: string;
  onlineUrl?: string; response?: Meeting['myResponse']; tentative?: boolean; declined?: boolean }

interface Task { id: Id; title: string; due?: Iso; done: boolean; sourceMessageId?: Id }

interface SyncState { status: 'idle'|'syncing'|'offline'|'paused'|'error';
  message: string; progress?: { done: number; total: number }; lastSyncedAt?: Iso }

interface Settings { theme: 'light'|'dark'|'system'; language: 'en'|'fa';
  calendar: 'auto'|'jalali'|'gregorian'; digits: 'auto'|'persian'|'latin';
  density: 'comfortable'|'compact'; readingPane: 'right'|'bottom'|'off';
  conversationView: boolean; richMailInDark: boolean; markRead: 'immediate'|'after'|'never';
  undoSeconds: number; warnExternal: boolean; notifications: boolean; notificationPreview: boolean;
  agentInstructions: string; triage: boolean;
  triageSummaryLanguage?: 'ui'|'thread'; triageApplyCategories?: 'suggest'|'auto';
  triageWaitingDays?: number; triageMaxAgeDays?: number; triageDailyCap?: number;
  triageRowSummary?: boolean; triagePaused?: boolean; triageShowAllLabels?: boolean;
  agentAutoContext?: 'open-and-selected'|'open'|'off';
  triageModel?: { provider: string; model: string; contextWindow?: number; consentHost: string } | null;
  providers: Provider[]; defaultModel?: string }

interface Provider { id: Id; name: string; kind: 'local'|'openai'|'openrouter'|'anthropic'|'codex';
  model?: string; configured: boolean }

interface AgentThread { id: Id; title: string; updatedAt: Iso; messages: AgentMessage[];
  refs?: Record<string, RefInfo>; usage?: { used: number; window?: number; estimated: boolean } }
interface AgentMessage { id: Id; role: 'user'|'assistant'; createdAt: Iso; text?: string;
  parts: AgentPart[] }
type AgentPart =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string; durationMs: number }
  | { type: 'tool'; tool: ToolLine }
  | { type: 'approval'; approvalId: Id }
  | { type: 'context'; items: ContextChip[] };

type ContextKind = 'conversation'|'message'|'person'|'event'|'attachment';
interface ContextRef { kind: ContextKind; id: string; origin?: 'auto-open'|'auto-selection'|'manual'|'triage' }
interface AgentSendContext {
  items: ContextRef[];
  origin?: { type: 'triage'; conversationId: string; actionId: string; kind: TriageActionKind; hint?: string };
  /** Legacy alias accepted while the UI migrates. */
  messageIds?: Id[];
}
interface ContextChip { ref: string; kind: ContextKind; label: string; sublabel?: string;
  state: 'attached'|'truncated'|'unavailable'; tokens?: number }
type RefInfo =
  | { kind:'mail'; conversationId: Id; itemId?: Id; subject: string; from: Contact; receivedAt: Iso }
  | { kind:'person'; name: string; email: string; title?: string; company?: string }
  | { kind:'event'; eventId: Id; calendarId: Id; title: string; start: Iso; end: Iso; location?: string }
  | { kind:'draft'; itemId: Id; subject: string };
interface ToolLine { id: Id; name: string; label: string; summary: string;
  status: 'running'|'completed'|'error'; input: { label: string; value: string }[];
  output: { label: string; value: string }[]; error?: string }

interface Approval { id: Id; op: string; actionTitle: string; source: string; requestedAt: Iso;
  expiresAt: Iso; risk: 'normal'|'warning';
  warnings: { kind: 'external'|'new-recipient'|'cross-thread'|'bulk'|'invitation'; text: string }[];
  recipients?: { contact: Contact; external?: boolean; newRecipient?: boolean }[];
  subject?: string; body?: string; bodyLabel?: string; attachments?: Attachment[];
  affected?: { id: Id; sender: string; subject: string; date: Iso }[];
  target?: string; responseText?: string; explanation?: string; changeKey?: string }

interface ActivityEntry { id: Id; at: Iso; source: string; action: string; target: string;
  decision: 'approved'|'policy'|'denied'|'failed'; result: string; input?: string }
```

## Operations

Each response is `{ ...fields }`; the UI ignores unknown fields.

| `op` | Request fields | Response |
|---|---|---|
| `ping` | — | `{status:'ok'}` |
| `bootstrap` | `accountId?` | `{accounts, folders, categories: CategoryDef[], smartViewCounts?, triageStatus?, calendars, settings, sync, onboarding:{complete:boolean,step:1..5}, agent:{threads,activeThread?,approval?}, tasks, banners}` |
| `list_conversations` | `accountId, folderId?, offset=0, limit=50, filter?, sort?, query?, focused?: 'focused'\|'other'\|boolean, smartView?, category?` (with `smartView` or `category` the list is cross-folder) | `{items: ConversationSummary[], total, hasMore}` |
| `get_conversation` | `accountId, conversationId` | `{summary, messages: MailMessage[], triage?: TriageResult}` |
| `get_message` | `accountId, messageId` | `{message: MailMessage}` |
| `mark_read` / `mark_unread` | `accountId, ids[]` | `{updated:number, undoToken?}` |
| `toggle_flag` | `accountId, ids[], value?` | `{updated:number, flagged:boolean, undoToken?}` |
| `archive_messages` / `delete_messages` | `accountId, ids[]` | `{updated:number, undoToken?}` |
| `move_messages` | `accountId, ids[], folderId` | `{updated:number, undoToken?}` |
| `categorize_messages` | `accountId, ids[], add?: string[], remove?: string[], source?: 'user'\|'triage-accept'` (category **names**) | `{updated:number, needsReconcile?, partial?, undoToken?}` |
| `list_categories` | `accountId` | `{categories: CategoryDef[], uncatalogued: UncataloguedCategory[], source:'exchange'\|'local'}` |
| `save_category` | `accountId, name, color, description?, aiEnabled?` | `{category: CategoryDef}` |
| `delete_category` | `accountId, name` | `{deleted:true}` |
| `triage_status` | — | `TriageStatus` |
| `triage_set_model` | `provider: string\|null, model?, contextWindow?, consentHost?` | `{status: TriageStatus}` (refused unless consent covers the computed host) |
| `triage_run` | `accountId, conversationId, forceSummary?: boolean` | `{queued:true}` or error `triage_off` / `triage_unavailable` |
| `triage_set_view` | `conversationId, view: TriageLabel\|null` | `{triage: TriageResult}` |
| `triage_mark_done` | `conversationId, done: boolean` | `{triage: TriageResult}` |
| `triage_category` | `conversationId, name, decision:'accept'\|'dismiss'` | `{triage: TriageResult, updated?: number}` |
| `triage_backfill_estimate` | `days: 3\|14` | `{conversations: number}` |
| `triage_backfill` | `days: 3\|14` | `{queued: number}` |
| `triage_clear` | `accountId` | `{cleared: number}` |
| `resolve_refs` | `accountId, refs: {kind: ContextKind, id: string}[]` | `{items: {kind, id, exists, folderId?, conversationId?, label}[]}` |
| `list_inbox_rules` | `accountId` | `{rules: InboxRuleSummary[]}` |
| `create_inbox_rule` | `accountId, rule:{displayName, priority, fromContains?, moveToFolder?, markAsRead?}` | `{updated, rules?, needsReconcile}` |
| `set_inbox_rule_enabled` | `accountId, id, enabled` | `{updated, rules?, needsReconcile}` |
| `delete_inbox_rule` | `accountId, id` | `{updated, rules?, needsReconcile}` |
| `search` | `accountId, query, limit=50, server?: boolean` (supports `category:` filter) | `{items: ConversationSummary[], total, serverSearched:boolean}` |
| `resolve_recipients` | `query` | `{contacts: Contact[]}` |
| `list_people` / `search_people` | `query?` | `{people: Contact[]}` |
| `suggest_people` | `accountId, query, scope?: 'recipient'\|'sender', limit?=8 (max 20)` | `{people: Contact[]}` — from stored mail, best match first; no server call |
| `undo_mail_action` | `accountId, token` | Moves back what one `archive_messages`, `delete_messages` or `move_messages` moved. Those answer `undoToken` when this is possible. A token works once and lasts until the app closes (20 are kept). |
| `list_local_drafts` | `accountId` | `{drafts: ComposerDraft[]}` — replies and forwards saved for later, kept only in this app, newest first |
| `keep_local_draft` | `draft` with `replyTo` and a response `kind` | `{kept: true}` — no server call |
| `delete_local_draft` | `accountId, replyTo, kind` | `{deleted: true}` |
| `list_calendar_events` | `accountId, start, end` | `{events: CalendarEvent[]}` |
| `save_calendar_event` | `accountId, event` | `{event: CalendarEvent}` |
| `delete_calendar_event` | `accountId, eventId` | `{deleted:true}` |
| `respond_to_meeting` | `accountId, messageId, response` | `{message: MailMessage}` |
| `list_tasks` | — | `{tasks: Task[]}` |
| `save_task` / `toggle_task` | `task` / `id, done` | `{task: Task}` |
| `agent_threads` | — | `{threads: AgentThread[]}` |
| `agent_thread` | `threadId` | `{thread: AgentThread}` |
| `agent_send` | `threadId?, text, context?: AgentSendContext` (`messageIds` accepted as alias), `clock?: {now, timeZone, today}` (the user's current time, added to the system prompt) | `{thread: AgentThread, pendingApproval?: Approval, redactions?}` |
| `agent_new_thread` | — | `{thread: AgentThread}` |
| `agent_stop` | `threadId` | `{stopped:true}` |
| `activity_list` | `filter?` | `{entries: ActivityEntry[]}` |
| `list_automations` | — | `{automations: Automation[]}` |
| `set_automation_enabled` | `id, enabled` | `{automation: Automation}` |
| `update_settings` | `patch: Partial<Settings>` (rejects `triageModel`; validates triage/context keys from §9.4; `timeZone` is `auto` or an IANA name, used for every date the window shows) | `{settings: Settings}` |
| `save_draft` | `draft:{accountId, id?, to, cc, bcc, subject, body, attachments, replyTo?}` | `{draftId, savedAt}` |
| `send_message` | `draft` | `{messageId, undoToken, undoSeconds}` |
| `sync_action` | `action:'now'|'pause'|'resume'` | `{sync: SyncState}` |
| `discover_account` | `email` | `{ok:boolean, server?, endpoint?, signInMethod?, username?, mailbox?, domain?, suggested?, autodiscover?, note?, error?}` |
| `connect_mock` | `endpoint` | `{status:'ok', inboxId, encrypted, serverVersion}` — demo path for a local Exchange mock (default `http://127.0.0.1:8080/EWS/Exchange.asmx`, mock server `--none`) |
| `connect_exchange` | `endpoint, username, domain?, mailbox?` — non-secret fields only; no password | `{status:'ok', accountId, inboxId, encrypted, serverVersion, account: Account, sync: SyncState}` |
| `onboarding_complete` | `aiMode?, provider?` | `{onboarding:{complete:true}}` |
| `simulate` (mock/dev only) | `state: {offline?, banners?, sync?, triage?: 'off'\|'on'\|'unavailable'\|'cap', categorySource?: 'exchange'\|'local'}` | `{sync, banners}` |

`Automation` (list contract): `{id, name, trigger, actions: string[], policy, lastRunAt,
lastStatus:'ok'|'error'|'never', enabled}`.

### Account setup and credentials

- The production path is `discover_account` (alias `discover_exchange`) →
  `connect_exchange`. It carries only the mailbox address, EWS endpoint and
  optional non-secret username/domain. `password` is deliberately absent from
  the contract.
- The native runtime loads the NTLM password from the OS keychain itself and
  resolves `connect_exchange` with `Account` and `SyncState`. A sync failure is
  returned as `sync.status:'error'` without rejecting the connection; the UI
  shows that message instead of a simulated progress count. Errors never
  include raw XML, stack traces or credential material.
- Production connects over HTTPS directly and uses the OS/system proxy (and
  PAC) when configured. No per-account proxy field is part of D4.
- The local demo path is still `connect_mock` with a loopback endpoint; it is
  chosen explicitly in onboarding and is unchanged.

## Events

- `mailagent://triage` — `{changedConversations: string[], status: TriageStatus}`. Emitted when a triage result, queue or model status changes; contains no mail text or summaries. In browser mock mode `api/triage-live.ts` emits the same payload.

## Behaviour the UI assumes

- **Reads are local-first and may be incomplete**; `total` is the local total.
- **Writes are confirmed** by the response, never optimistic across restarts. The
  UI may show an undo toast using `undoToken`; a later `undo` op is additive.
- **Approvals** are answered in the chat of the main window.
- **Errors** are user-ready: "Can't reach the server." with no error codes.
- **Dates** are ISO 8601 UTC; formatting and Jalali conversion happen in the UI
  through `Intl`.
- **Mail HTML** is already sanitized by the core; `mode:'paper'` means rich mail.
  The UI still renders it in a sandboxed iframe without scripts.
- The mock implementation of every op above lives in
  `apps/desktop/ui/src/api/mock.ts`; it is the executable reference for shapes.

## Composer attachments

`save_draft` answers `uploaded: [{id, serverId}]` for the files it uploaded; the composer then names them by `serverId` without `contentBase64`, so a file goes up once. `removedAttachments` lists server ids the user took off a draft or a forward. A forward keeps the original's files unless removed.

An `Approval` for `create_event` carries `event: {title, start, end, location?, allDay}`.
Timed events from the assistant must have a UTC offset on `start` and `end`.

`AgentSendContext.openConversationId` names the conversation on screen. It is
sent even when nothing new is attached, so "this email" has one meaning.
`AgentThread.mail` maps each conversation to the message ids the assistant can
still read (snippets and dropped text do not count); attaching again sends only
the rest, under the same ref. Draft `replyTo` accepts a ref, and a reply or
forward approval carries `replyingTo: {from, subject, date}`.

`restore_messages {accountId, ids, folderId}` moves drafts back to Drafts, the
owner's own mail to Sent Items and everything else to the Inbox; it returns an
`undoToken`. `delete_messages_permanently {..., confirmed: true}` is an EWS soft
delete (recoverable on the server, no undo). `empty_folder {accountId,
folderId, confirmed: true}` empties Deleted Items or Junk only, checked against
their distinguished ids, and keeps subfolders. `delete_messages` refuses
messages already under Deleted Items.

`get_draft {accountId, draftId}` reads one draft from the server for editing and
returns `{draft: null}` when it no longer exists. `delete_draft` of a draft
that is already gone succeeds with `updated: 0`.

## Notes

A note is plain text under a key: `system`, `memory`, `composer`, `triage`, an
email address (a person), `mail:<conversationId>`, `event:<eventId>`, or a short
name added by the user or the assistant. Only added names have a description.

- `list_notes {accountId}` returns `{notes: [{key, kind, content, label,
  description, limit, updatedAt}]}`; the four reserved keys are always listed.
- `save_note {accountId, key, content, description?, label?}` returns `{note}`.
  Empty `content` deletes it.

The assistant reads with `load_note` and changes notes only through `edit_note`
and `delete_note`, which always ask, also in auto mode. `system`, `memory` and
the index of added notes are part of every chat prompt; `triage` is appended to
the triage prompt; a draft is turned back until `composer` was loaded.

When the assistant saves a draft it is remembered. If the user changes it and
sends it (`send_message` with its `id`), and `agentLearnFromEdits` is on, one
model call without tools suggests note changes from the difference.

- `list_note_suggestions {accountId}` returns `{suggestions: [{id, subject,
  written, sent, changes: [{key, old?, new, reason}]}], pending}`.
- `decide_note_suggestion {accountId, id, change, accept, text?}` saves the
  change (with the user's `text`, if given) or records the refusal. `change` is
  the suggested `new` text.

A note approval carries `note: {name, before, after, description?}`, and each
suggested change carries `before` (the note now), so both can be shown as a diff.
