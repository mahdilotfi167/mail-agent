<p align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" width="72" alt="">
</p>
<h1 align="center">Mail Agent</h1>
<p align="center">
  <strong>Ask a long email thread a short question.</strong><br>
  A desktop client for Exchange with local search, a calendar and an AI assistant<br>
  that asks before changing your mailbox.
</p>
<p align="center">
  <a href="#try-the-demo">Try the demo</a> ·
  <a href="#review-a-draft">Review a draft</a> ·
  <a href="#english-and-persian">English &amp; فارسی</a> ·
  <a href="#run-the-desktop-app">Desktop setup</a>
</p>

![Mail Agent opens the Q4 budget thread. Asking “What does Sara need?” reveals two questions about travel and contractor costs, with a link back to the email.](docs/media/briefing.gif)

**Two questions are holding up Thursday’s sign-off.** Open Sara’s thread and ask what she needs. The assistant pulls out both questions and links back to the source, so you can check the wording before replying.

*Recorded in the browser demo with synthetic mail and scripted assistant responses.*

## Try the demo

From the repository root, with Node.js 22.12 or newer installed, run

```sh
npm ci
npm run dev
```

Open the [demo inbox](http://127.0.0.1:5173/?mock=1). No Exchange account or model key is required. Changes stay in the demo.

1. Open **Q4 budget review** and read the summary above the messages.
2. Choose **New chat** in the assistant panel. Type `Draft a reply to Sara.` and press Enter.
3. Check the recipients and attachment. Select **Deny** to leave the draft unsaved.

## Review a draft

Sara’s reply has a second recipient outside the organization. Mail Agent flags that address and shows the proposed text and attachment together. You can stop the action here. Approving this particular request would **save a draft**, not send the message.

![Dark mode demo. The assistant proposes a budget reply, flags an external recipient and shows the attachment. Choosing Deny leaves the mailbox unchanged.](docs/media/approval.gif)

## English and Persian

Switch between English and Persian, choose light or dark mode and adjust the reading density. In Persian, the calendar runs right to left and the week starts on Saturday.

<details>
<summary>See the Persian calendar · نمای هفتگی تقویم</summary>

![نمای هفتگی تقویم به زبان فارسی، از شنبه تا جمعه](docs/media/calendar-fa.png)

</details>

## Run the desktop app

**Preview** · Download installers for Linux x86_64, Windows x64, and macOS (Intel or Apple Silicon) from [GitHub Releases](https://github.com/mahdilotfi167/mail-agent/releases). See the [installation and checksum guide](apps/desktop/README.md#install).

The native app connects through Exchange Web Services (EWS). Microsoft 365 and outgoing attachments are unsupported.

To build from source, install Rust and the Tauri v2 system dependencies for your platform. After `npm ci`, run `npm run dev:desktop` to launch the app or `npm run build:desktop` to build it.

Start with the [mock Exchange server](tools/mock-exchange/README.md) for integration testing. Before connecting a mailbox, read the [Exchange setup](docs/d4-exchange-signin-contract.md) and [platform validation notes](docs/platform-validation.md). The [desktop guide](apps/desktop/README.md#native-app) covers Linux packaging with Docker.

### Where your mail goes

- **Model choice matters.** A cloud provider receives your chat and any mail the assistant reads. Enabling triage also sends conversations in the background. Choose a local model to keep inference on your machine.
- **Voice input is optional.** Dictation downloads a speech model only when you ask, then runs on your machine. The transcribed text goes to your chosen model like anything you type.
- **Local storage.** The desktop app encrypts the local mail store and keeps credentials in the system keychain.
- **Approvals.** Rust checks assistant approvals. Read each request carefully, especially calendar events that can send invitations to attendees. Treating email as untrusted input reduces the risk of prompt injection but cannot eliminate it.

## Development

The [React UI](apps/desktop/ui/) calls the [Tauri host](apps/desktop/src-tauri/) through the [desktop command contract](apps/desktop/CONTRACT.md). The [Rust runtime](crates/app-runtime/) coordinates Exchange, storage and assistant operations.

| From the repository root | Purpose |
| --- | --- |
| `npm run check` | Check types, design tokens and Tauri capabilities, run UI tests and build the UI |
| `npm test` | Run the desktop UI tests with Vitest |
| `npm run build` | Build the UI in `apps/desktop/ui/dist/` |
| `npm run test:e2e` | Run browser tests after `npx playwright install chromium` |
| `cargo test --workspace --locked` | Run the Rust tests |
| `npm run demo:readme` | [Regenerate the demos](tools/readme-demo/README.md) with Playwright, Hyperframes and FFmpeg |

[Architecture decisions](docs/adr/) · [Design specification](DESIGN.md)

## Licence

Mail Agent is licensed under the [Apache License 2.0](LICENSE). Bundled fonts retain their own licences.
