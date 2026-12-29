# Design foundations

The base palette, typography and language rules for Mail Agent. [DESIGN.md](../DESIGN.md) builds on this file and wins where the two differ, for example on desktop sizes.

## 1. Theme and visual language

**Design intent.** Calm, flat and high-contrast: a mid-blue brand on white and cool-gray neutrals, a matching dark theme, generous touch targets, and status colors that are always paired with a label or icon.

**Role tokens, not raw colors.** Components use roles only (`bg-surface-default-secondary`, `text-content-default-secondary`, `border-border-default-primary`). Raw hex values appear in exactly one file, `styles/tokens.css`, which defines each role for `:root` (light) and `.dark`. That file is mapped onto shadcn's variables:

| shadcn variable | Role token |
|---|---|
| `--background` | `surface-default-primary` |
| `--card`, `--popover` | `surface-default-primary` (with a hairline border) |
| `--muted`, `--accent`, `--secondary` | `surface-default-secondary` |
| `--foreground` | `content-default-primary` |
| `--muted-foreground` | `content-default-secondary` |
| `--primary` / `--primary-foreground` | `surface-brand-primary` / `content-brand-onPrimary` |
| `--destructive` | `surface-negative-primary` |
| `--border` / `--input` | `border-default-secondary` for cards and dividers, `border-default-primary` for control edges |
| `--ring` | `border-brand-primary` |

**Palette.** Every text pair below was computed against WCAG AA (4.5:1 for body text, 3:1 for large text, icons and control edges). Recheck the pairs whenever a value changes.

| Role | Light | Dark | Notes |
|---|---|---|---|
| surface-default-primary (app background, cards) | `#ffffff` | `#1b2028` | |
| surface-default-secondary (muted blocks, tool lines, inputs) | `#f2f5f6` | `#2b3340` | |
| surface-brand-primary (primary button, user bubble) | `#2569c8` | `#75aaeb` | white on the light value is 5.3:1. In dark, `#1b2028` text on it is 6.8:1 |
| content-brand-onPrimary | `#ffffff` | `#1b2028` | |
| content-brand-primary (brand-colored text and icons on neutral) | `#2569c8` | `#75aaeb` | 5.3:1 on white, 6.8:1 on the dark page |
| surface-brand-secondary (selected row, brand chip, focus wash) | `#edf4fc` | `#2b3340` | |
| content-brand-onSecondary (text on that chip) | `#2366c6` | `#93bcf0` | 5.0:1 and 6.5:1 |
| content-default-primary | `#253035` | `#e4eaec` | 13.5:1 in both themes |
| content-default-secondary (captions, metadata) | `#587381` | `#a2b5be` | light: 5.0:1 on white, 4.6:1 on `#f2f5f6`. Dark: 7.7:1 on the page, 6.0:1 on cards |
| content-default-tertiary (placeholders and disabled hints only) | `#a2b5be` | `#718e9c` | 2.1:1 on white in light, so **placeholders only**, always paired with a visible label and never carrying needed information. Dark is 4.7:1 |
| border-default-primary (control edges, e.g. inputs) | `#718e9c` | `#718e9c` | 3.5:1 on white and 4.7:1 on the dark page, meeting the 3:1 control-edge minimum |
| border-default-secondary (cards, dividers) | `#e4eaec` | `#253035` | decorative hairlines, not control edges |
| positive: text and icons / fill / tint | `#00775b` / `#00ab84` / `#e5f7f4` | `#00bd92` / `#00bd92` / `#00392d` | `#00775b` is 5.5:1 on white and 5.0:1 on the tint. `#00ab84` is only 2.9:1 on white, so it is for **decorative fills only**. Dark text on the tint is `#aee5dd` (9.3:1) |
| negative: text and destructive fill / large shapes / tint | `#d6002a` / `#fe3259` / `#fff0f2` | `#ff627f` / `#ff627f` / `#6c232b` | `#d6002a` is 5.4:1 on white and 4.9:1 on the tint. `#fe3259` is 3.6:1 against white, so it is for icons and large shapes only. Dark text on the tint is `#ffc2cd` (7.2:1) |
| warning: text / fill / tint | `#806900` / `#ffd100` / `#fff8db` | `#ffeb92` / `#ffd824` / `#403400` | `#806900` is 5.0:1 on the tint. Text on the fill is `#253035`. Dark text on the tint is 10.3:1 |
| special (the purple tile, used for the Codex provider mark) | `#f2f1f9` with `#312a5a` | `#2e2b40` with `#f0d292` | 11.6:1 and 9.3:1 |
| overlay / pressed state | `rgba(12,16,17,.5)` / `rgba(12,16,17,.08)` | `rgba(12,16,17,.7)` / `rgba(12,16,17,.18)` | |

Dark surfaces step only 1.29:1 from the page to a card, so **cards rely on the hairline border** more than on tone.


**Shape, size and motion.**
- **Radius:** `10px` is the default control radius (`--radius`), `12px` and `16px` for larger cards, `20px` for sheets, and fully round for avatars, icon discs and pills.
- **Targets:** control heights step 40, 44, 48, 52 and 56 px. The primary button and the composer are **48 px**, and nothing interactive is below 40 px.
- **Elevation:** flat. Cards are `surface-default-primary` plus a 1 px `border-default-secondary`, with **no resting shadow**. Popovers and dialogs sit over a dim overlay (the overlay tokens above).
- **Icon discs:** a 64 px round disc in `surface-brand-primary` with a `content-brand-onPrimary` glyph for the empty and first-run states. Provider tiles use a smaller 40 px disc in the same style, with the tints from the palette table.
- **Type scale:** base size 16 px and line height 1.5. Load weights **400, 500 and 700 only**.
- **Loading:** a skeleton shimmer from `#d9e1e4` to `#f2f5f6` (dark `#4a5f6a` to `#253035`) where the content shape is known, instead of spinners.
- **Motion:** short (150 to 200 ms) fades and slides, and respect `prefers-reduced-motion`.

**Typography.** All fonts are bundled with the app (no CDN, `font-display: swap`, weights 400, 500 and 700 only):
- **Inter** (variable, OFL) for Latin text, **JetBrains Mono** (variable, OFL) for code, and **Vazirmatn** (variable, OFL, Arabic and Latin-extended subsets) for Persian and Arabic script. There is no font option: the font set is fixed.
- One stack, with per-character fallback so each script gets the right face: `--font-persian: "Vazirmatn Variable", "Noto Sans Arabic", Tahoma;` `--font-content: "Inter", var(--font-persian), system-ui, sans-serif;` `--font-ui: var(--font-content);` and `:root:lang(fa) { --font-ui: var(--font-persian), sans-serif; }`. Code uses `"JetBrains Mono", ui-monospace, monospace` followed by the Persian stack. Message content uses `--font-content` in both interface languages. Line height is 1.5 for UI and 1.6 for message content.
- **Font facts to design around.** Digits are localized by the formatting layer (section 2), never by the font: Vazirmatn renders ASCII digits Latin-shaped. Vazirmatn has no `→ ✓`, so use icons, not those characters. Inter does not cover `ł ş ğ`, and Vazirmatn's Latin-extended subset does, so keep that subset bundled.
- **Licensing.** All bundled fonts are open-licensed (OFL) and ship with their licence files, so the build is freely distributable.

**Directionality.** Use logical properties everywhere (`ms-*`, `me-*`, `ps-*`, `text-start`, `start-0`), set `lang` and `dir` on `<html>` from the interface language, and let message content follow its own script per block (section 2). Icons that imply direction (back, send, chevrons) carry `data-mirror-rtl` and flip in RTL.

**Icons.** `lucide-react` (shadcn's default): the outline style for chrome and filled discs for status. Icon-only buttons all have an `aria-label`.

**Accessibility rules.** Body text at least 4.5:1, and large text, icons and control edges at least 3:1. A visible 2 px focus ring in `border-brand-primary` with a 2 px offset in the page background: it is 5.3:1 on white, 4.9:1 on `#f2f5f6` and 6.8:1 in dark, so it passes the 3:1 non-text minimum on its own. Color is never the only signal (status pills always have a label, and errors have an icon). A contrast unit test should parse `tokens.css` and cover every text and background pairing in both themes.

**Changing the look later.** Components use only role tokens, so the brand hue, the neutrals or the radius can be changed in `tokens.css` alone; recheck contrast afterwards.

## 2. Languages and mixed-language text

Two independent layers: the **interface language** (the app's own labels and messages, English or Persian) and the **content language** (mail and chat text, any language, mixed freely, decided per block). Switching the first never rewrites the second.

**Interface language**
- **No state loss.** Switching re-renders live and keeps drafts, the chat, scroll position and settings. Pending live-region announcements are cleared.
- **Mirroring.** All layout uses logical properties, so panels, popovers, composer and message alignment mirror automatically. Direction-implying icons flip via `data-mirror-rtl`. An empty auto-direction field (composer, search) has no strong character yet, so in an RTL interface it starts RTL and start-aligned.

**Translations**
- **Mechanism.** English source strings are the keys. A Persian dictionary maps key to translation. A missing entry falls back to English, never to a blank. Messages use `{name}` placeholders. Numbers are formatted by Intl for the active locale, and **every interpolated argument is wrapped in Unicode isolates** (U+2068 and U+2069) so a Latin subject, address or ID inside a Persian sentence cannot reorder the words around it.
- **Scope.** Only the app's own copy is translated: labels, statuses, errors, approval prompts, provider setup text and empty states. Mail, tool output, model replies and anything the user typed are never translated or altered by this layer.
- **Terminology and style.** Keep a short glossary at the top of the dictionary file so wording stays consistent: Inbox صندوق ورودی, Sent ارسال‌شده‌ها, Drafts پیش‌نویس‌ها, Deleted حذف‌شده‌ها, Junk هرزنامه, Archive بایگانی, Reply پاسخ, Reply all پاسخ به همه, Forward ارسال مجدد, Attachment پیوست, Calendar تقویم, Meeting جلسه, Unread خوانده‌نشده, Flag پرچم, Category دسته‌بندی (to be reviewed by a native speaker). Provider and product names stay in Latin script. Write compounds with the half-space (ZWNJ, as in می‌شود) and use Persian punctuation (، ؛ ؟ «»).
- **Accessibility.** Every `aria-label`, tooltip, live-region announcement and error message is translated too.

**Mixed-language content (mail and chat)**
- **Direction per block.** Every paragraph, heading, list, table cell, quote, chip and bubble gets its own direction and aligns with `text-align: start`, so a Persian paragraph followed by an English one each sit on their correct side. The rule, in one shared `direction.ts`: ignore code spans, URLs and email addresses, count letters by script, **majority wins, a tie falls to the first strong letter, and no letters means LTR** (sentences that begin with a Latin token such as "TRM گزینه‌ها…" are correctly RTL). Streamdown's `dir="auto"` applies the same majority idea to markdown blocks. Everything we render ourselves (user bubbles, mail subjects and previews, tool cards, the composer) uses the shared helper. While a block is still streaming, the direction is first-strong until about 12 letters have arrived and then **locks** for that block, so it cannot flip back and forth.
- **Lists and code.** A list's direction comes from the first letter of its first item (the browser cannot discover it from independently directed children), its indent sits on the inline-start side, and nested lists and `start` numbers are preserved. Code blocks and inline code are always LTR. Tables are wrapped in a scroll container with per-cell direction. Block quotes put their rule on the inline-start side.
- **Inline fragments.** Names, addresses, subjects, folder names and message IDs that appear inside a sentence are wrapped in `<bdi>`.
- **Mail HTML bodies.** When a mail preview is shown, sanitize first, then apply per-block direction, honoring an explicit `dir` the sender's HTML already carries (common in Persian mail). The model receives plain text.
- **Fonts per script.** Latin runs use Inter, Persian runs use Vazirmatn, and fallback is per character (section 1).
- **Mail sanitization (display and model).** Remove direction overrides (U+202A to U+202E), zero-width space, word joiner and BOM, and Unicode tag characters (U+E0000 to U+E007F), because they enable spoofed filenames and addresses and invisible prompt injection. **Keep** ZWNJ, ZWJ, LRM, RLM and the isolates, which Persian text needs. In the model-facing copy only, normalize Arabic presentation forms (U+FB50 to U+FDFF, U+FE70 to U+FEFF) with NFKC, which fixes text pasted from PDFs. Displayed letters are otherwise left exactly as written.
- **Composer and input.** The composer is `dir="auto"`. Persian and Arabic-Indic digits are accepted. Before they reach a tool argument that needs a number or date, digits are folded to ASCII. The user's text itself is passed as typed.

**Search**
- Local filtering (history, model picker, folder list) normalizes both sides: Arabic ي and ى to ی, ك to ک, strip ZWNJ and whitespace, and fold digits to ASCII.
- For server-side mail search, test how the index handles ی/ي, ک/ك, ZWNJ, and Persian/Arabic/ASCII digits. Only expand over variants the server doesn't already normalize, and verify OR semantics on the chosen search operation before enabling query expansion.

**Agent language behavior**
- The system prompt tells the agent to **reply in the language of the user's latest message** unless asked otherwise, to quote mail text verbatim, never to translate or alter names, addresses and IDs, and to write drafts in the language of the thread unless told otherwise.
- Suggestion chips include **Summarize in Persian**, **Summarize in English** and **Translate this email**, whichever the interface language makes relevant.
- The prompt also carries **today's date in both calendars, the time zone and the week start (Saturday)**, so "فردا", "هفته آینده" and "۱۴ آذر" resolve correctly. Tools accept ISO-8601 dates only, and the agent converts.

**Dates, numbers and calendars**
- **Defaults.** Persian interface: Jalali calendar and Persian digits (what Intl `fa-IR` gives). English interface: Gregorian and Latin digits. Options has two independent settings, **Calendar** (Jalali or Gregorian) and **Digits** (Persian or Latin), each defaulting to "follow the interface language". The locale tag is assembled from them, for example `fa-IR-u-ca-gregory-nu-latn`.
- **Everything through Intl.** `DateTimeFormat`, `NumberFormat` (file sizes and durations as unit formats), `RelativeTimeFormat` (دیروز, ۳ ساعت پیش), `ListFormat`, `PluralRules` and `Collator` for sorting names. The week starts on **Saturday** for the Persian locale, and calendar views follow that.
- **Time zone.** Display in the user's time zone with an override in Agent settings. Parsing Jalali dates typed by the user can use a small MIT library such as `jalaali-js`, which agrees with Intl's Persian calendar.
- **Never localized.** Raw IDs, API values, code, file extensions and anything copied to the clipboard for a technical purpose stay ASCII and LTR.
