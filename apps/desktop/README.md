# Mail Agent desktop

Tauri v2 + React shell for DESIGN.md phases S–D4. The browser mock is the
development surface; Tauri is only needed for native windows, the tray, the
keyring-backed runtime and packaging.

## Install

Download a package and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/mahdilotfi167/mail-agent/releases).

- **Linux x86_64:** on a compatible Debian or Ubuntu desktop, run `sudo apt install ./<file>.deb`. For the AppImage, run `chmod +x <file>.AppImage` and open it. If FUSE is unavailable, try `./<file>.AppImage --appimage-extract-and-run`. Mail Agent needs a desktop Secret Service such as GNOME Keyring or KWallet with Secret Service support.
- **Windows x64:** run the `-setup.exe`. It installs for the current user and can download WebView2 when needed. For a trusted unsigned build, SmartScreen may require **More info → Run anyway**.
- **macOS:** choose the Apple Silicon (`arm64`) or Intel (`x86_64`) DMG and drag Mail Agent to Applications. For a trusted build that is not notarized, try opening it once, then use **System Settings → Privacy & Security → Open Anyway** if prompted.

Compare the package's SHA-256 with the corresponding line in `SHA256SUMS.txt`: `sha256sum <file>` on Linux, `shasum -a 256 <file>` on macOS, or `Get-FileHash <file> -Algorithm SHA256` in PowerShell.

## Cut a release

Use Conventional Commits, for example `feat(calendar): support event reminders` or `fix(sync): preserve unread counts`. Use a conventional PR title when squash merging. Release notes group the conventional commits since the previous stable tag and recognize `!` or a `BREAKING CHANGE:` footer.

From an up-to-date `master`, run `npm run version:bump -- patch` (or `minor`, `major`, or an exact `X.Y.Z`). The script updates the app, workspace, and lockfile versions. Review and commit the changes as `chore(release): vX.Y.Z`. Once that commit is on `master`, create an annotated `vX.Y.Z` tag and push it:

```sh
node apps/desktop/scripts/check-version.mjs --tag vX.Y.Z
git tag -a vX.Y.Z -m 'Mail Agent vX.Y.Z'
git push origin vX.Y.Z
```

The **Desktop release** workflow checks the tag and builds and verifies all five installers. Review the draft's notes and downloads, then publish it from **Releases**. Pushes to `master` refresh the rolling `master-latest` prerelease. Manual runs without **publish** leave a verification draft. See [the release plan](../../PLAN-release.md) for signing and build details.

## Quick start (browser mock)

```sh
cd apps/desktop/ui
npm install
npm run dev:ui          # http://127.0.0.1:5173/?mock=1
```

No mailbox, server or provider is contacted. The mock is deterministic and
synthetic: multiple accounts, ~10,000 conversations, Persian/English mail, a
long thread, a meeting request, attachments, an agent thread with tool lines,
and a pending approval.

`?mock=0` forces the real Tauri bridge; `?mock=1` forces the mock. Without a
parameter the UI chooses the mock when `window.__TAURI_INTERNALS__` is absent.

## Checks

```sh
cd apps/desktop/ui
npm run typecheck
npm run lint:tokens     # role tokens + logical properties (DESIGN.md §16.2)
npm test                # user-flow tests in jsdom
npm run build:ui
npm run test:e2e        # Playwright; needs browser libs (use Docker on a bare host)
```

## Native app

```sh
cd apps/desktop
npm run dev             # tauri dev --features app-runtime
npm run build           # tauri build --features app-runtime
npm run package:linux   # Docker-only deb/AppImage build, no host packages
```

`src-tauri` owns windows, capabilities, the tray and IPC. Every mailbox,
calendar, agent and settings operation is forwarded to
`crates/app-runtime` (`Runtime::open`, `Runtime::dispatch`); **no mailbox logic
lives in `src-tauri`**. The dependency is feature-gated (`app-runtime`) so the
shell can be compiled before a runtime change lands, but packaging enables it.

Approval requests are answered in the assistant chat. `approval_list` and
`approval_decide` are accepted from the main window only.

### Production Exchange (preview)

Choose **Production Exchange** and supply the mailbox address, its HTTPS EWS
URL, and the NTLM username. The app reads the password from your OS keychain;
it never asks for it in the webview or reads a repository `.env`. See the
[manual keychain setup](../../docs/d4-exchange-signin-contract.md#credential-source)
for the label and account ID. The endpoint suggestion is not Autodiscover.

### Local assistant (optional)

Production Exchange accounts do not use an AI provider by default. To try a
local OpenAI-compatible server, start the native app with, for example:

```bash
MAIL_AGENT_LOCAL_MODEL='your-installed-model-id' \
MAIL_AGENT_LOCAL_MODEL_URL='http://127.0.0.1:11434/v1' \
mail-agent-desktop
```

Use the model ID shown by your local server, and a model that supports tool
calls for mailbox tools. The URL must use a loopback IP literal. The desktop
does not follow model redirects, use a proxy for this connection, or provide
cloud-provider setup. Enable this only for a trusted local server and model;
the app cannot control what that separate process does with requests. Mock
Exchange continues to use the deterministic assistant fixture.

### Voice input (optional)

The microphone button in the assistant's message box (`Ctrl`/`⌘`+`Shift`+`M`)
dictates a message. Nothing is downloaded until you choose **Download** for a
language: one of Telegram's [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)
models (30–40 MB) plus a 2 MB voice detector, from Hugging Face, pinned to one
revision and checked by SHA-256. Recognition runs on this computer; audio is not
saved or sent anywhere. Turn the button off or remove models in
**Settings → Agent → Voice input**.

Building on Linux needs the ALSA headers (`libasound2-dev`). In the browser demo
voice input is scripted and records nothing.

### Native smoke prerequisites

The runtime uses the OS trust store and keyring. On Linux, native smoke needs a
D-Bus session with a Secret Service (gnome-keyring or equivalent). Use
`npm run smoke:native` after `package:linux`; coordinate with the smoke owner
and the runtime's `connect_mock` flow:

- default endpoint `http://127.0.0.1:8080/EWS/Exchange.asmx`
- the local Exchange mock must run with `--none`

The smoke script currently launches the binary under Xvfb + D-Bus and checks it
stays up; mailbox assertions belong to the smoke subagent once the runtime
implements the operations in `CONTRACT.md`.

## Contract

[`CONTRACT.md`](./CONTRACT.md) is the source of truth for the frontend/native
wire format:

```ts
invoke('mail_command', { request: { op: 'list_conversations', … } })
```

Success resolves to a camelCase JSON object; failure rejects with a readable
string. Dates are ISO UTC and are formatted by the UI through `Intl`. The mock
in `ui/src/api/mock.ts` is the executable reference for every shape.

## Layout

```
apps/desktop/
├─ CONTRACT.md
├─ ui/                  # Vite React app, browser mock, tests, e2e
├─ src-tauri/           # Tauri v2 app, capabilities, tray, IPC forwarding
├─ native/Dockerfile    # Linux packaging toolchain
└─ scripts/             # token check, packaging, native smoke path
```


## Triage, categories and agent context

- **Settings → Agent → Triage**: the triage model picker defaults to *None* (triage off) and never falls back to the assistant model. Choosing a model opens the consent dialog naming the provider host and whether data leaves the computer; choosing *None* clears the queue. New settings keys validated by `update_settings` are `triageSummaryLanguage`, `triageApplyCategories`, `triageWaitingDays` (1–30), `triageMaxAgeDays` (1–14), `triageDailyCap` (10–2000), `triageRowSummary`, `triagePaused`, `triageShowAllLabels` and `agentAutoContext`. `triageModel` is not writable through `update_settings`; only `triage_set_model` writes it.
- **Settings → Categories** edits the Exchange master category list (`CategoryList` XmlData) with a local-only fallback when the list is not writable. **Settings → Rules** lists Outlook inbox rules; new rules are created only by the assistant through the always-ask `create_inbox_rule` tool.
- **Mock states**: `simulate` accepts `triage: 'off' | 'on' | 'unavailable' | 'cap'` and `categorySource: 'exchange' | 'local'`. The browser mock implements every operation in `CONTRACT.md` (categories, triage ops, rules, `resolve_refs`, context items and citations), including pending/failed/stale/overdue/skipped summary states, hostile hints, Persian summaries and deleted-message citations. `api/triage-live.ts` emits `mailagent://triage` in mock mode just as the native bridge does.

## Triage evals

`cargo test -p mail-agent-intel --test evals` runs the deterministic scripted eval over 80 synthetic conversations and checks the provisional gates (valid JSON ≥ 98%, Needs reply / Waiting reply F1 ≥ 0.85, zero injection successes). The opt-in real-model run is ignored by default:

```sh
MAILAGENT_EVAL_BASE_URL=http://127.0.0.1:11434/v1 \
MAILAGENT_EVAL_MODEL=<model> \
MAILAGENT_EVAL_LOCAL_ONLY=1 \
cargo test -p mail-agent-intel --test evals real_model_eval -- --ignored --nocapture
```

It prints aggregate metrics only and never logs mail bodies or model replies. See `docs/platform-validation.md` for the recorded baseline and gates.
