# smooth-chat

A React 19 + Vite demo of a responsive, smooth chat UI with 1,500 seeded
messages, optimistic sends, a fake streaming assistant, throttled markdown
rendering, and a virtualized list — plus a HUD that shows the work being
avoided.

## The problem

Chat UIs get janky because everything expensive lands on the main thread in the
same frame:

- A textarea that stores its draft in shared/app state re-renders the whole
  message list on every keystroke.
- Streaming one `setState` per token turns a 60-word reply into 60 renders and
  60 commits, each re-rendering every mounted row.
- Parsing markdown on every chunk makes tokenization and DOM diffing scale with
  message length × chunk count.
- Rendering 1,500 (or 2,500) message bubbles makes layout, paint, and style
  recalc cost grow with history size even though only ~10 rows are visible.
- Auto-scroll logic that reacts to stale `scrollTop`/`scrollHeight` readings
  either yanks the user back to the bottom while they read history, or silently
  falls off the bottom while following a stream.

`smooth-chat` isolates each of those costs and keeps the input path clear of
them.

## Optimizations and where they live

| Optimization | Implementation |
| --- | --- |
| Draft state lives only in the composer; keystrokes never touch the list | `src/components/Composer.jsx` |
| Memoized rows/list/composer/HUD so unchanged rows skip re-rendering | `src/components/MessageRow.jsx`, `MessageList.jsx`, `Composer.jsx`, `Hud.jsx` |
| Optimistic user message (`pending: true`) + queued replies | `src/App.jsx` |
| Tokens accumulate in a buffer; **one flush per animation frame** via rAF | `src/lib/streamBuffer.js`, `src/App.jsx` |
| Deterministic chunk server (1–8 words per chunk) with fast stress mode | `src/lib/fakeServer.js` |
| Markdown parse throttled to ≤ once per 120 ms while streaming; raw tail shown in between; full parse on completion | `src/components/MessageRow.jsx`, `src/lib/markdown.js` |
| Virtualized dynamic-height rows (`@tanstack/react-virtual` + ResizeObserver), overscan 6, only visible rows in the DOM | `src/components/MessageList.jsx` |
| Sticky bottom with a 48 px threshold, passive scroll listener, follow only when at bottom | `src/lib/scroll.js`, `src/components/MessageList.jsx` |
| Unread counter + floating "↓ Jump to latest" pill; clicking re-engages follow | `src/components/MessageList.jsx` |
| Prepend anchoring: visible message stays under the viewport after "Load 500 older" | `src/lib/scroll.js`, `src/components/MessageList.jsx` |
| Measurement-churn handling so pins and virtualizer resizes never flip follow off or yank the reader | `src/components/MessageList.jsx` |
| CSS containment, `content-visibility`, intrinsic row sizes, transform/opacity enter animation, reduced-motion mode | `src/styles.css` |
| Pure safe markdown tokenizer (no HTML tokens, no `dangerouslySetInnerHTML`, http/https links only) | `src/lib/markdown.js`, `src/components/Markdown.jsx` |
| Ref-based FPS/long-frame/commit/push/flush sampling; stress toggle | `src/App.jsx`, `src/components/Hud.jsx` |
| Deterministic seeded history + older-page generator | `src/lib/rng.js`, `src/lib/messages.js` |
| Test/browser hook (`window.__chat`, `window.__ready`) and URL params | `src/App.jsx` |

## Data flow

```
Composer (local draft)
  └─ send(text)
       ├─ App appends optimistic user message { pending: true } and clears composer
       ├─ fake ack after ~110ms flips pending → false and queues a reply
       └─ createFakeStream(seed, messageId, fast)
            ├─ replyFor(seed, id)            deterministic ~190–320 word reply
            ├─ chunkText(...)                deterministic 1–8-word chunks
            └─ timers deliver chunks every 2–5ms (bursts) / 4–6ms (fast)
                 └─ onChunk → StreamBuffer.push(chunk)
                      ├─ pending += chunk
                      ├─ at most one requestAnimationFrame scheduled
                      └─ rAF flush(): pending → committed, onFlush once
                           └─ setStreaming({ text })   (one React commit per frame)
                                └─ MessageList (memo)
                                     └─ streaming MessageRow (memo)
                                          └─ StreamingBody
                                               ├─ raw tail appended immediately (pre-wrap)
                                               └─ tokenizeMarkdown throttled to ~120ms
       onDone
         └─ final synchronous flush, buffer closes
              └─ streaming row is replaced by the committed assistant message
                   └─ Markdown does one final full parse
```

Scrolling runs alongside that flow:

- A passive `scroll` listener computes `distanceFromBottom` and keeps
  `atBottom = distance <= 48px`.
- When content grows (new message, stream flush, row measurement, prepend),
  `MessageList` pins only if `atBottom`. Pins happen in layout effects and
  ResizeObserver callbacks so the DOM is already at the bottom before paint.
- If the user (wheel/touch/scrollbar/keyboard) or a test moves the viewport away
  from the bottom, follow disengages. New content is left alone, the pill shows
  `↓ Jump to latest` with a count of new messages/chunks, and the streaming
  markdown keeps growing below without moving the viewport.
- While following, stale scroll events emitted by our own pins, and virtualizer
  measurement churn, are detected (pinned offset / height changed since pin) and
  re-pinned rather than mistaken for user scrolling.
- "Load 500 older" captures the top visible message and its viewport offset.
  After prepending, it seeks via the list's height delta and then corrects over
  a few frames against the anchor row's rendered rect, so late row measurements
  cannot drift the anchor.

## Run it

Requires Node 20+ (developed on Node 26) and npm.

```bash
cd tools/smooth-chat
npm install
npm run dev        # Vite dev server
npm test           # node --test test/*.test.mjs (pure lib tests, no DOM)
npm run build      # writes dist/ with relative ./assets paths
npm run preview    # serve the production build via Vite
```

Or serve the committed `dist/` from any static server / sub-path:

```bash
python3 -m http.server 8471 --directory dist
# open http://127.0.0.1:8471/
```

`vite.config.js` sets `base: './'`, so `dist/` works from a sub-directory too.

### URL params

| Param | Effect |
| --- | --- |
| `seed` | History/reply seed (default `42`). Same seed → same 1,500 messages, ids and content. |
| `hud=1` | Open the performance HUD on load. |
| `stress=1` | Auto-start a synthetic fast stream (~5 ms chunks) after mount. |
| `test=1` | Suppress all auto-sends (overrides `stress=1`); history/seed still loads. |

### Browser hook

Once mounted, `window.__ready === true` and:

```js
window.__chat.ready                       // true
window.__chat.send('hello')               // optimistic send + fake reply
window.__chat.getState()                  // { messageCount, domRowCount, lastMessage, atBottom, seed, ... }
window.__chat.metrics()                   // { fps, longFrames, pushes, flushes, commits, mountedRows, dropped }
window.__chat.simulateStream(text?, { fast })  // stream assistant reply (text or generated)
```

`getState().lastMessage` is `{ id, role, text, pending, streaming }`. While a
reply streams it is the in-flight assistant row; otherwise it is the last
committed message. `messageCount` counts the streaming row while active.

## How tests and the HUD prove the behavior

### Unit tests

`npm test` runs 34 `node:test` cases (7 files) against the pure `src/lib/*`
modules; none import React or touch the DOM:

- `rng`: same seed → same sequence; different seeds differ; hashing separates
  streams.
- `messages`: 1,500 deterministic messages, ordered unique ids, alternating
  roles, varied content (plain, inline markup, fenced code, bullet lists,
  links), and 500-message older batches with preserved alternation.
- `markdown`: bold/italic/inline-code tokens, closed and unclosed fences, lists,
  raw-HTML-as-text plus `escapeHtml`, http/https-only links (javascript/data/
  relative rejected), no HTML token types.
- `streamBuffer`: pending accumulation, single flush move, pushes during
  `onFlush` are retained, rAF coalescing (120 pushes → 1 frame), counters,
  `flushes <= frames`, cancel/drop behavior.
- `fakeServer`: deterministic chunks per seed+id, exact concatenation, 1–8 word
  sizes, few-hundred-word replies with/code blocks, virtual-clock delivery
  (no real sleeping), ~5 ms fast cadence, `setFast`, cancel.
- `scroll`: `distanceFromBottom` clamping, `shouldFollow` threshold boundary,
  prepend anchor math, at-bottom prepend, clamping.
- `streaming` (integration): drives `fakeServer` + `StreamBuffer` on a virtual
  clock + 60Hz rAF timeline and asserts `flushes <= frames`, `pushes >= 2×
  flushes` in normal and fast modes, exact text reconstruction, and that fast
  mode finishes sooner.

### HUD — what to observe

Open the HUD with the header button (or `?hud=1`), then send a message or toggle
**Stress: stream fast**:

- **Messages** counts 1,500+ while **Rows mounted** stays around 8–20. In
  DevTools, `document.querySelectorAll('[data-chat-row]').length` matches it;
  `window.__chat.getState().domRowCount` matches too.
- **Flushes / pushes**: the first number visibly lags the second while text
  streams, typically 2.5–4× fewer flushes than chunk pushes in both normal and
  fast modes. `pushes=0, flushes=0` before any reply.
- **FPS (1s)** stays near 60 (headless/background tabs may report lower) and
  **Long frames** counts rAF deltas > 16.7 ms. Typing into the composer while a
  stress stream runs leaves the draft responsive.
- **Render commits** increments once per committed List render; typing in the
  composer does not change it. During streaming it tracks list renders (flush
  commits plus virtualizer measurement passes).
- Scroll up during a stream: the viewport stays put, the `↓ Jump to latest`
  pill appears with a count, and clicking it returns to the bottom and resumes
  following.
- Click **Load 500 older** while reading mid-history: the message at the top of
  the viewport stays put; while at the bottom it stays pinned to the newest
  message.

Programmatic checks:

```js
const before = window.__chat.metrics().commits;
// type in the composer textarea...
window.__chat.metrics().commits === before        // true

window.__chat.send('hi');
window.__chat.getState().lastMessage.pending      // true right away
// after the reply finishes:
const m = window.__chat.metrics();
m.pushes > m.flushes;                             // batching held
window.__chat.getState().lastMessage.streaming;   // false
```

## Project layout

```
index.html
vite.config.js
src/
  main.jsx, App.jsx, styles.css
  components/  MessageRow.jsx, MessageList.jsx, Composer.jsx, Hud.jsx, Markdown.jsx
  lib/         rng.js, messages.js, markdown.js, streamBuffer.js, scroll.js, fakeServer.js
test/          *.test.mjs
dist/          committed production build
```

## Known limits

- **Synthetic server only.** Replies come from a seeded deterministic generator
  in `fakeServer.js`; there is no network, model, auth, or error/retry state.
  Replies don't respond to message content.
- **No persistence.** History is regenerated from the seed on every load; sent
  messages and loaded older pages live in memory only. "Load 500 older" has no
  cap (ids keep counting down) and resets on refresh.
- **Markdown subset only.** Paragraphs, `**bold**`, `*italic*`, `` `inline
  code` ``, fenced code blocks (with a language label, including an unclosed
  fence while streaming), bullet lists, and `http:`/`https:` links rendered with
  `target="_blank" rel="noopener noreferrer"`. No nested inline markup, headings,
  ordered lists, blockquotes, tables, images, or raw HTML.
- **Synthetic scroll math.** Follow and anchoring use pixel math against the
  virtualizer's estimated/measured rows; extremely unusual browser zoom or
  assistive scrolling behavior may still surface edge cases. Scrollbar drag is
  detected via pointer events while the pointer is down.
- **Metrics are environment-dependent.** FPS/long frames come from rAF; hidden
  tabs, headless browsers, and screenshots reduce the measured rate. The 1 s
  FPS window under-reports during the first second after mount.
- **Streaming finalization.** Streams normally update once per animation frame;
  on completion the remaining pending text is committed with one final
  synchronous flush right before the streaming row becomes the final markdown
  message, so the tail never lags behind the completion state.
- **Desktop/mobile layout only.** Verified at 1440×900 and 390×844; no special
  tablet/split-pane treatment beyond responsive CSS.
