# Regenerate the Mail Agent demos

Use Node.js 22.19 or later, npm, FFmpeg with PNG and GIF support, and a Chromium build supported by Playwright. Run these commands from the repository root on Linux or macOS with a glob-enabled FFmpeg build.

```sh
npm ci
npx playwright install chromium
npm run demo:readme
```

The last command installs the locked rendering dependencies in this directory. Hyperframes can download its own browser on first use. To share an existing Chromium executable with Playwright, set `HYPERFRAMES_BROWSER_PATH` to its absolute path before running the command.

## What gets recorded

- `capture.mjs` starts Vite on loopback, opens fresh Chromium contexts with `?mock=1`, blocks off-origin requests and fixes the clock to the sample mailbox date. It opens Sara’s thread, enters the prompts, checks the assistant response and declines the proposed draft. A separate Persian context captures the weekly calendar.
- `fixtures.mjs` changes two sample strings for this Vite session only. It aligns the summary and the assistant’s scripted answer with the questions in Sara’s message. If those fixtures change, review this adapter. No model or Exchange connection is needed.
- `composition.mjs` uses the recorded control positions to animate a pointer and a camera over screenshots. The edit compresses typing and response times. Playback speed does not measure model latency.
- `render.mjs` renders lossless PNG sequences through Hyperframes and uses FFmpeg to build a palette for each 960 × 600 loop. It copies the two GIFs and the Persian screenshot to `docs/media/` after both renders succeed.

## Adjust the edit

After one full run, change the timeline and run `node tools/readme-demo/render.mjs --reuse` from the root to reuse the captured states. Run the full command again after changing the UI, prompts or fixtures.

Open both GIFs at README width. Check the citation, the external address warning, the final denial and the loop boundary. Confirm the calendar starts on Saturday. Commit only the finished media and source files. The temporary captures in `.work/` are ignored and cleared on the next full run.
