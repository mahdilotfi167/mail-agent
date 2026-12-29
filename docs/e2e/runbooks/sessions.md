# Runbook: sessions

Three browser sessions, one Chrome instance each, each with its own profile directory and loopback debugging port. Agents attach to them with Playwright over CDP. Agents never see or type a password.

## Fixed assignments

| ID | Port | Profile directory | Page | Account |
|---|---|---|---|---|
| A | 9231 | `/tmp/opencode/e2e/chrome-9231` | the debug-served app ([app control](app-control.md)) | me |
| B | 9232 | its own private profile | `https://mail.example.test/owa/` | me |
| C | 9233 | its own private profile | `https://mail.example.test/owa/` | peer |

Bind debugging to `127.0.0.1` only. A debugging port grants full access to its profile, so nothing else may expose it.

Replace `me@example.test`, `peer@example.test` and `mail.example.test` with your own two test mailboxes and server. Keep the real values in your environment, never in the repo.

## Bring-up

1. Check memory first (`free -m`). Three Chrome instances are heavy.
2. For each session, check whether the port answers: `curl -s http://127.0.0.1:<port>/json/version`.
3. If a port is free, start Chrome with its own profile, for example:
   ```sh
   install -d -m 700 /tmp/opencode/e2e/chrome-9231
   google-chrome --no-first-run --no-default-browser-check \
     --remote-debugging-address=127.0.0.1 --remote-debugging-port=9231 \
     --user-data-dir=/tmp/opencode/e2e/chrome-9231 --new-window <url>
   ```
   Prefer a transient user service (`systemd-run --user --unit mail-agent-e2e-a ...`) so it survives the agent that started it.
4. The operator signs in to B and C. The assistant says which window is which and waits until both show the mail list. Session A needs no sign-in: the app restores its saved session.

## Identity check (before every area run)

A tester must prove each session it uses is on the expected account before touching anything. Use visible, non-secret signals only:

- Outlook Web: the page title and account menu show the mailbox address. Expect `me@example.test` on B and `peer@example.test` on C.
- Session A: the app shows the me account and the real Inbox, not seeded mock rows.

If a session shows a login page, a different account, or an unexpected sign-out: **hard stop** ([safety](safety.md)). Do not try to sign in again.

## Tabs

A debugging port serves every tab of that browser. Each tester:

- opens **its own tab** and works only in it;
- never navigates, reloads or closes tabs it did not open (sign-in tabs, other sites, other testers' tabs);
- closes its tab at the end.

## Playwright MCP wiring

One Playwright MCP server controls one browser, so each session needs its own server entry attached by CDP. Add to the `mcp` block of the OpenCode config (shown here for reference; the operator applies it):

```json
"pw-app": { "type": "local", "command": ["npx", "-y", "@playwright/mcp@latest", "--cdp-endpoint", "http://127.0.0.1:9231"] },
"pw-me":  { "type": "local", "command": ["npx", "-y", "@playwright/mcp@latest", "--cdp-endpoint", "http://127.0.0.1:9232"] },
"pw-as":  { "type": "local", "command": ["npx", "-y", "@playwright/mcp@latest", "--cdp-endpoint", "http://127.0.0.1:9233"] }
```

- `pw-app` = A, `pw-me` = B, `pw-as` = C.
- Connecting by CDP reuses the running browser and its logins; the MCP server never launches or closes it. Do not call `browser_close` on these sessions: that would end the operator's browser.
- A freshly attached server may report an existing tab as current. The first action of a tester is to open its own tab and select it.
- If a tester agent cannot see all three servers, it must say so and stop rather than improvise another way into a session.

## Tear-down

Close only tabs you opened. Leave Chrome instances and profiles in place unless the operator says otherwise: they hold the logins. Stopping the app (A) is covered by [app control](app-control.md).
