# Spec: faster new-mail delivery, resilient streaming and dependable notifications

Status: proposal, not started. Written to be split between coding agents.

Companion: [`mail-sync-and-notifications-plan.md`](mail-sync-and-notifications-plan.md) built the
scheduler, the streaming worker and the notification center. This spec does not redo them. It fixes
what was found when new mail stopped appearing on its own (2026-12-20), and it shortens the time
between "a message reaches Exchange" and "the user sees or hears about it".

Scope: `crates/app-runtime` (scheduler, stream, sync), `crates/ews` (stream transport),
`apps/desktop/src-tauri` (notify, tray, window events) and `apps/desktop/ui` (shell, settings).

Goal: with a healthy connection, a new Inbox message is in the list within about 3 seconds and, when
the user has asked for it, a notification is shown within about 3 seconds. When something is wrong
(paused, offline, stream down), the app says so instead of silently showing stale mail.

---

## 1. What is true today (verified)

Evidence from the 2026-12-20 investigation. "Read" means read in code; "observed" means seen on the
running app. Nothing below needed message content.

| Fact | Where / how verified |
|---|---|
| **The reported failure was a paused sync.** `settings.json` held `syncPaused: true` (saved the day before). The saved value is loaded on start. While paused the coordinator rejects every request except a forced "Sync now", so stream events, the timer and window focus all do nothing. Manual refresh still worked because it is forced. | Observed (settings value, behaviour); `scheduler.rs` `handle_message`, `Pending::take_next` |
| The only sign of a pause is a small `Ⅱ Sync paused` line at the foot of the sidebar. | Read: `sidebar.tsx` `SyncLine` |
| The stream worker does not look at the pause flag. While paused it stays connected and keeps receiving events that are discarded. | Read: `stream.rs` |
| The stream itself was healthy: two connections to the server, one receiving a heartbeat about every 45 s. | Observed (socket counters, no content) |
| While the stream is `Connected`, Inbox polling slows to **300 s**. If the stream dies silently, the worst case is the 90 s read timeout plus up to 300 s of polling. | Read: `scheduler.rs` `inbox_interval`; `ews/src/stream.rs` `READ_TIMEOUT` |
| Every runtime request that talks to Exchange takes the **same** `mailbox.client` mutex: sync, body fetch, categorize, triage auto-apply, folder ops, contact lookups and profile photos. An Inbox sync waits behind any of them. | Read: 30+ `client.lock()` sites |
| A full sync (`All`, every 10 min and on stale focus) walks every mail folder serially while holding that lock. An Inbox request that arrives meanwhile waits for the whole sweep. | Read: `sync.rs` `sync_all`, `scheduler.rs` `run` |
| The stream subscribes to the **Inbox only**. Mail that a server rule files elsewhere is noticed by the 10-minute full sync. | Read: `stream.rs` (`FolderRef::distinguished("inbox")`) |
| After a reconnect the worker waits for an error, a read timeout or a backoff. There is no signal for "the machine woke up" or "the network came back". The poll loop detects a sleep only when its next tick is late. | Read: `stream.rs`, `poll_loop` |
| Notifications are **off** in the saved settings (`notifications: false`, the default). The tray's "Unread mail" item is a disabled placeholder. There is no unread count on the tray icon or the window title. | Observed (setting); read: `tray.rs` |
| The first notification of a burst waits for the 5 s grouping window (`GROUP_WINDOW_SECS`). | Read: `notify.rs`, `sync_bridge.rs` `consider` |
| `should_notify` rejects a message whose `received_at` is later than the local clock. A local clock that is behind the server silently drops the notification. | Read: `notify.rs` |
| No `CloseRequested` handler exists. Tauri's default is to exit when the last window closes, so closing the window most likely stops all syncing and notifying. The tray's Quit calls `exit(0)`. | Read (`src-tauri/src`); **not yet observed, check first** |
| `GetUserPhoto` returned HTTP 404 for four unknown addresses on the live server. The photo code treats only 500 as "no photo", so a 404 aborts the batch, caches nothing and is asked again. Your own address returned an error that the probe did not classify. | Observed (live probe, counts only); read: `ews/src/client.rs` |
| There is no latency measurement. We cannot say how long a message takes from arrival to list or toast. | Read: `synclog.rs` has counts and durations per sync only |

---

## 2. Decisions

1. **Measure before and after.** The first work item adds timestamps to the existing opt-in sync log.
   Every later change is judged against those numbers, not against code reading.
2. **A pause must be visible and must not survive by accident.** Pause stays a real feature, but it is
   shown loudly and ends on its own by default.
3. **Streaming stays an upgrade over polling.** Polling must keep working with streaming off, as in
   the first spec. Nothing here makes streaming required.
4. **Sync gets its own client.** Background sync stops competing with user actions, photo lookups and
   triage for one connection. Sync itself stays serial (one sync at a time), because two syncs of the
   same folder would race on its cursor.
5. **A notification still means "go and sync".** Data keeps arriving through the delta sync. No second
   write path.
6. **Notifications stay opt-in.** Faster delivery must not turn into noise or into a surprise.
7. **No new dependencies planned.** Sleep and network signals use what Tauri and the OS already give
   us. If a crate is needed it is named in the work item and agreed first.

---

## 3. Work items

Each item lists what to build, how to test it and a rough size (S, M, L).

### Phase 0 — measure and make the state visible

#### 0.1 Latency timestamps in the sync log (S)
Extend `MAIL_AGENT_SYNC_LOG=1` output (counts and times only, never subjects, addresses or text):
- `stream: event received` (kind only), `coordinator: inbox requested (source=stream|timer|focus|user)`,
  `coordinator: waited Nms for client`, `coordinator: sync done in Nms`, `bridge: ui event emitted`,
  `notify: queued` and `notify: shown`.
- For each new message, one summary line: `new-mail latency: event→list Nms, event→toast Nms`.
  It needs the stream event time carried through the request, so add an optional timestamp to
  `SyncRequest::Inbox` callers (a small struct, not a new variant).
- Test: unit test that the log lines contain no address or subject characters (same pattern as
  `error_classes_never_carry_server_text`), and an app-runtime test with the mock that a delivered
  message produces one latency line.

#### 0.2 Make pause obvious and temporary (S–M)
- A banner in the app shell while paused: "Sync is paused. New mail will not appear." with a **Resume**
  button. It uses the shared controls and is added to the gallery.
- The tray menu item shows "Resume sync" while paused.
- A pause is **not saved across restarts** by default. On start, `syncPaused` is ignored and cleared,
  with a one-time toast "Sync was paused; resumed" when it had been set. An option "Keep sync paused
  after restart" (off by default) keeps the old behaviour for people who need it.
- Optional timed pause in the Pause menu: 1 hour, until tomorrow, until I resume. Default is 1 hour.
- Tests: UI tests for the banner and its button; a runtime test that a saved `syncPaused: true` does
  not pause the next start; the opt-in keeps it.

#### 0.3 Stop the stream while paused (S)
- The stream worker closes its connection on `Pause` and reconnects on `Resume`, instead of receiving
  events nobody reads. This also frees the server subscription.
- Test: with the mock, pause closes the subscription (the mock counts open subscriptions); resume
  opens one and runs one Inbox sync.

#### 0.4 Stream and sync status in Settings → Advanced (S)
- Show: state (live, connecting, unavailable with a plain reason), last heartbeat, last event time,
  reconnect count, current Inbox poll interval, last sync time and last error.
- Test: UI test with a mocked status payload; no credentials or message data in the payload.

### Phase 1 — shorten the path from event to list

#### 1.1 Dedicated sync client (M)
- Give `Mailbox` a second client used only by the coordinator's `perform_sync`. All other code keeps
  `mailbox.client`. The sync client is created with `fork()` like the stream's, and shares the same
  configuration and credentials.
- Photo lookups, body fetches, categorize and triage no longer delay a sync.
- NTLM is connection-bound, so this costs one more authenticated connection. Check the server's
  connection limit per user on the live server before shipping.
- Keep one sync at a time. Do **not** add a second concurrent sync path: Inbox and a full sync both
  touch the Inbox cursor.
- Tests: with the mock, hold the action client busy (a slow request) and assert an Inbox sync still
  completes promptly; the existing sync and scheduler tests pass unchanged.
- Risk: a user action that depends on a fresh sync (move, then list) must still see the result. Writes
  already trigger a sync through the coordinator and then read from the store, so ordering is by the
  store, not the client.

#### 1.2 Let an Inbox sync interrupt a full sync (M)
- `sync_all` checks, between folders, whether an Inbox request is waiting. If so it finishes the
  current folder, runs the Inbox sync, then continues with the remaining folders.
- Implementation sketch: the coordinator passes a cheap `should_yield()` handle (an atomic flag set by
  `Pending::push` for `Inbox`) into `SyncEngine::sync_all`.
- The final report still lists every folder that changed. The yielded Inbox sync reports its own
  `new_unread` as usual.
- Tests: with the mock and several folders, request an Inbox sync during a full sync; assert it runs
  after at most one more folder, and that the full sync still completes with the right totals.

#### 1.3 Subscribe to more than the Inbox (M)
- Subscribe to the Inbox plus the user's other mail folders that can receive mail (not Deleted,
  Junk or Drafts), up to a cap (default 20), with `SubscriptionId` per request or a multi-folder
  `Subscribe` if the server accepts it. A folder event requests `SyncRequest::Folder(id)`, not `All`.
- If the server refuses (too many subscriptions or folders), fall back to Inbox only and log the
  reason class.
- Tests: mock delivers into a non-Inbox folder; assert a folder sync runs without waiting for the
  10-minute full sync.

### Phase 2 — resilience

#### 2.1 Shorter safety poll while streaming (S)
- Replace the fixed 300 s with a configurable value, default **90 s**, key `syncStreamSafetySeconds`
  (clamped 30–600 like the others). An Inbox delta sync with nothing new is one small request.
- Also run an Inbox sync when the stream reports `Connected` after a gap (already done) and when the
  window is focused after more than 60 s hidden.
- Test: scheduler test that the interval is the configured value only while `Connected`.

#### 2.2 Reconnect on wake and on network change (M)
- The shell reports "system resumed" and "network up" to the runtime. The stream worker abandons the
  current connection at once, reconnects, and requests an Inbox sync. The poll loop does the same.
- Source of the signals (to decide in implementation): Tauri window events and the OS power and network
  notifications that the existing plugins expose. If none is available, fall back to a **keepalive
  probe**: a cheap request every 30 s while the stream is `Connected`; two failures close the stream.
- Tests: with the mock, drop the stream connection without a close; assert reconnect and an Inbox sync
  within the probe interval. Manual check: suspend and resume the laptop.

#### 2.3 Heartbeat-based liveness (S)
- The server sends a heartbeat about every 45 s. Treat a missing heartbeat for 2 intervals as a dead
  stream, instead of waiting for the 90 s read timeout. Make the interval a constant tied to the
  heartbeat value the worker requests.
- Test: mock stops sending heartbeats; assert reconnect after the shorter limit.

### Phase 3 — notifications

#### 3.1 Show the first notification at once (S)
- The first new message of a burst is shown immediately. Messages that arrive in the next 5 s are
  grouped into one follow-up ("3 more messages"). Today nothing is shown until the window ends.
- Update `should_notify`/`flush` tests for the new grouping; `consider` keeps the deadline for the
  follow-up only.

#### 3.2 Clock skew tolerance (S)
- Replace `received_at <= now` with `received_at <= now + 10 minutes`. Compare against the server's
  clock offset learned from response `Date` headers when available.
- Test: a message stamped 5 minutes in the future still notifies; one 2 hours ahead does not.

#### 3.3 Turn notifications on deliberately (S)
- The onboarding step "Tell me about new mail" asks once and sets `notifications`. If the user already
  finished onboarding with it off, show a one-time hint in Settings → Notifications and in the pause
  banner area only when sync is healthy. No notification is ever sent before the user agrees.
- Test: UI test for the onboarding step and for the setting being written.

#### 3.4 Unread count on the tray and the window title (S–M)
- Tray tooltip and (where supported) icon badge show the Inbox unread count. The window title becomes
  `(3) Mail Agent`. The disabled tray item "Unread mail" shows the count and opens the unread view.
- Works with notifications off.
- Test: pure function for the title and tooltip text; manual check on Linux (tray support varies by
  desktop environment) with a note for Windows and macOS.

#### 3.5 Choose what is worth a notification (M)
- Settings → Notifications: "All new mail", "People I have emailed and VIPs", "Only mail that needs a
  reply" (uses the triage result when it is ready, otherwise the first rule).
- Default stays "All new mail". The filter is a pure function of the message, the sender history and
  the setting, tested like `should_notify`.
- Depends on the AI plans for the third option; the first two can ship alone.

#### 3.6 Keep running when the window closes (M)
- **First check:** close the window on Linux and confirm whether the process exits. If it does, add a
  `CloseRequested` handler that hides the window instead and keeps the runtime and tray alive, with a
  setting "Keep running in the tray when I close the window" (on by default once the tray is
  available; off where no tray exists, so the app cannot become invisible).
- Quit stays in the tray menu and in the app menu. First close shows a one-time explanation.
- Test: shell test for the close handler where possible; manual check on each OS.

### Phase 4 — related fixes found on the way

#### 4.1 Profile photos: classify 404 and stay off the sync path (S)
- Treat HTTP 404 and 500 from `GetUserPhoto` as "no photo" (cached for 7 days). Keep authentication
  and transport failures as errors.
- Photo lookups use the action client (after 1.1) and run in small batches (for example 5 addresses at
  a time, releasing the client between batches).
- Find out what the live server returns for the user's own address. Use the live probe again with a
  richer result class (`HTTP status`, `EWS code` only, no content), then decide.
- Tests: mock returns 404 for a missing photo and the cache stores "none"; a failing address does not
  stop the rest of the batch; a long batch does not delay a queued sync.

---

## 4. Order and dispatch

| Step | Items | Why first |
|---|---|---|
| 1 | 0.1, 0.2, 0.3, 0.4 | Small. Makes the failure we just had visible and gives the numbers. |
| 2 | 1.1, 1.2, 4.1 | Biggest expected gain in "event to list". |
| 3 | 3.1, 3.2, 3.3, 3.4 | Makes notifications dependable. |
| 4 | 2.1, 2.2, 2.3, 1.3 | Closes the remaining gaps in stream coverage. |
| 5 | 3.5, 3.6 | Product choices. Do after the open questions are answered. |

| Agent | Items | Depends on |
|---|---|---|
| A. Runtime | 0.1, 0.3, 1.1, 1.2, 2.1, 2.3 | – |
| B. EWS and mock | 1.3, 2.2 (probe), 4.1 (404), mock support for multi-folder events and silent drops | – |
| C. Shell and UI | 0.2, 0.4, 3.1–3.6, 2.2 (signals) | A's status payload for 0.4 |

Gates for every step (same as the rest of the repo): `cargo test --locked --workspace --
--test-threads=1`, `npm run typecheck`, `npm run lint:tokens`, `npm test` in `apps/desktop/ui`, then a
debug build and a manual check against the mock. Steps 2 and 4 also need a live check against
the test server with permission, reporting counts and times only.

UI work follows `DESIGN.md` §6.1a and `AGENTS.md`: shared controls, nothing wraps, new controls and
states in the gallery.

---

## 5. How to know it worked

Using the latency log from 0.1, on the real mailbox with streaming healthy:

| Measure | Target |
|---|---|
| Message reaches Exchange → appears in the list | median under 3 s, 95th percentile under 8 s |
| Message reaches Exchange → notification shown (opted in, window hidden) | median under 3 s |
| Inbox sync waiting for the client | under 500 ms at the 95th percentile, including during a full sync |
| Stream silently dead → detected and recovered | under 2 minutes |
| Paused sync → user can tell within one glance | banner present, 100% of the time |

Record the "before" numbers first (0.1 only), so the improvement is measured and not assumed.

---

## 6. Risks

| Risk | Mitigation |
|---|---|
| A second authenticated connection hits a per-user connection limit on the server. | Check the limit on the live server before 1.1. Fall back to the shared client if the sync client cannot connect. |
| Yielding inside a full sync (1.2) leaves it half done after an error. | The full sync keeps its per-folder results and cursors, so a restart resumes. Test an error between folders. |
| Many folder subscriptions (1.3) trigger throttling. | Cap, back off, and fall back to Inbox only. |
| A shorter safety poll (2.1) adds load. | One delta request per 90 s per client, the same as the earlier 30 s polling the server already served. Configurable. |
| Clearing a saved pause surprises a user who paused on purpose. | One-time toast explains it, and the opt-in keeps pause across restarts. |
| Keeping the app in the tray (3.6) makes it hard to quit or hides a broken state. | Quit in the tray and app menu, first-close explanation, tray only where supported, status shown in the tooltip. |
| Faster notifications annoy. | Opt-in, the first-sync rule, the grouping of follow-ups, and the filters in 3.5. |
| Power and network signals differ by OS. | Provide the keepalive probe as the portable fallback and test it on the mock. |

---

## 7. Out of scope

- Mobile push and any server-side relay (it would need a hosted service, which this app avoids).
- Notifications for folders other than the Inbox. (1.3 syncs them faster; notifying is separate.)
- Calendar and contacts live updates.
- Exchange Online and OAuth.
- Changing the delta-sync algorithm or the store schema.

---

## 8. Open questions for the product owner

1. Should a pause end on its own at the next start (recommended), or stay until the user resumes?
2. Should the app keep running in the tray when the window closes (recommended where a tray exists)?
3. Which notifications do you want by default: every new message, or only people you have emailed?
4. Is a 90 s safety poll acceptable to you and your server administrators?
5. May the live checks (multi-folder subscription, connection limit, photo error for your own
   address) run against the test server, reporting counts and times only?
6. Does the server reject a second connection for the same user? (Item 1.1 depends on it; a quick live
   probe would answer it.)
