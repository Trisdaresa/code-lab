// Deterministic fake assistant replies and a scheduled chunk stream.
//
// Everything the "server" does is derived from (seed, messageId):
//   - replyFor(seed, id)       -> full reply text
//   - chunkText(text, seed,id) -> 1..8 word chunks whose concatenation is exact
//   - createFakeStream(...)    -> delivers those chunks on injected timers
//
// Tests can inject setTimer/clearTimer/now so no real time passes.

import { createRng, hashSeed } from './rng.js';

const SUBJECTS = [
  'the stream buffer',
  'the virtualized list',
  'the scroll anchor',
  'the markdown parser',
  'the fake server',
  'the composer draft',
  'the rAF flush loop',
  'the resize observer',
  'the message cache',
  'the typing indicator',
  'the pending queue',
  'the row measurement',
  'the jump-to-latest pill',
];

const VERBS = [
  'batches',
  'throttles',
  'measures',
  'tracks',
  'keeps',
  'renders',
  'skips',
  'pins',
  'flushes',
  'debounces',
  'coalesces',
  'preserves',
];

const OBJECTS = [
  'multiple chunks into one frame',
  'the visible range',
  'the pending text',
  'long frames under pressure',
  'the latest message',
  'the draft state',
  'only the streaming row',
  'the scroll position',
  'new content at the bottom',
  'the measured row heights',
  'the inline tokens',
  'the unread count',
  'the overscan window',
];

const BENEFITS = [
  'input stays responsive',
  'the list never jumps',
  'typing stays close to 60fps',
  'the browser does less layout work',
  'the DOM stays small',
  'a reply can stream smoothly',
];

const FIXES = [
  'flushing once per animation frame',
  'moving the draft state into the composer',
  'raising the overscan a little',
  'parsing markdown on a timer',
  'caching the tokenized rows',
  'guarding the scroll listener with a passive flag',
  'measuring rows with a ResizeObserver',
];

const TRADEOFFS = [
  'a tiny bit of visual lag',
  'one extra rAF per batch',
  'a little more bookkeeping',
  'a short warm-up on first mount',
  'slightly larger chunks at the end',
  'a small delay before the first token',
];

const CHECKS = [
  'watching the flush count in the HUD',
  'counting mounted rows in DevTools',
  'recording a performance profile while typing',
  'logging commits from the list component',
  'throttling the CPU and scrolling quickly',
  'comparing pushes against flushes',
];

const OPENERS = [
  'Good question - here is how I would approach it.',
  'I looked at this for a minute and found a simple path.',
  'Short answer first, then the details.',
  'I think this is mostly about doing less work per frame.',
  'There is a clean way to handle this.',
  'I checked a couple of options and one stands out.',
];

const CLOSERS = [
  'Want me to sketch the next step?',
  'Let me know if you want me to wire that up.',
  'Happy to dig deeper if any part feels off.',
  'That should keep things smooth under load.',
  'If it still stutters, send over a profile and I will take another look.',
  'I can turn this into a small patch if that helps.',
];

const CODE_NAMES = ['normalize', 'mergeItems', 'nextFrame', 'clamp', 'measureRow', 'scheduleChunk'];
const CODE_ARGS = ['values', 'items', 'chunks', 'queue'];

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function makeSentence(rng) {
  const pick = (list) => list[Math.floor(rng.next() * list.length)];
  const subject = pick(SUBJECTS);
  const verb = pick(VERBS);
  const object = pick(OBJECTS);
  switch (Math.floor(rng.next() * 8)) {
    case 0:
      return `${capitalize(subject)} ${verb} ${object}, so ${pick(BENEFITS)}.`;
    case 1:
      return `I would start by ${pick(FIXES)}.`;
    case 2:
      return `The trade-off is ${pick(TRADEOFFS)}, which is fine here.`;
    case 3:
      return `You can confirm it by ${pick(CHECKS)}.`;
    case 4:
      return `If ${subject} still ${verb} ${object}, try ${pick(FIXES)}.`;
    case 5:
      return `One detail: ${subject} ${verb} ${object} without extra renders.`;
    case 6:
      return `In practice ${subject} ${verb} ${object}.`;
    default:
      return `The fix is ${pick(FIXES)}, and ${pick(BENEFITS)}.`;
  }
}

function makeParagraph(rng, minSentences, maxSentences) {
  const count = rng.int(minSentences, maxSentences);
  const sentences = [];
  for (let i = 0; i < count; i++) sentences.push(makeSentence(rng));
  return sentences.join(' ');
}

function makeCodeSnippet(rng) {
  const pick = (list) => list[Math.floor(rng.next() * list.length)];
  const name = pick(CODE_NAMES);
  const arg = pick(CODE_ARGS);
  switch (rng.int(0, 4)) {
    case 0:
      return `function ${name}(${arg}) {\n  const values = ${arg}.filter(Boolean);\n  return values.map((value) => value.trim());\n}`;
    case 1:
      return `const ${name} = (${arg}) => {\n  const total = ${arg}.length;\n  return total > 0 ? ${arg}.slice(0, 4) : [];\n};`;
    case 2:
      return `requestAnimationFrame(() => {\n  const next = buffer.flush();\n  if (next) setText(next);\n});`;
    case 3:
      return `if (distanceFromBottom(scrollTop, clientHeight, scrollHeight) <= 48) {\n  follow = true;\n}`;
    default:
      return `const rows = ${arg}.slice(${arg}.length - 4);\nfor (const row of rows) {\n  schedule(row.id);\n}`;
  }
}

function makeList(rng) {
  const pick = (list) => list[Math.floor(rng.next() * list.length)];
  const count = rng.int(2, 4);
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push(`- ${capitalize(pick(SUBJECTS))} ${pick(VERBS)} ${pick(OBJECTS)}.`);
  }
  return items.join('\n');
}

// A plausible multi-paragraph chat reply, roughly 200-350 words depending on
// whether the optional list / code block show up.
export function replyFor(seed = 0, messageId = 0) {
  const rng = createRng(hashSeed('reply', seed, messageId));
  const pick = (list) => list[Math.floor(rng.next() * list.length)];
  const parts = [];
  parts.push(pick(OPENERS));

  const paragraphCount = 5 + rng.int(0, 1);
  for (let i = 0; i < paragraphCount; i++) {
    parts.push(makeParagraph(rng, 2, 4));
    if (i === 1 && rng.chance(0.55)) {
      parts.push(makeList(rng));
    }
    if (i === 2 && rng.chance(0.5)) {
      const lang = rng.chance(0.8) ? 'js' : 'ts';
      parts.push(`Here is a small sketch:\n\n\`\`\`${lang}\n${makeCodeSnippet(rng)}\n\`\`\``);
    }
  }
  parts.push(pick(CLOSERS));
  return parts.join('\n\n');
}

// Split text into chunks of 1..8 whitespace-delimited tokens. Sizes are biased
// toward the smaller end so chunk pushes comfortably outnumber rendered frames.
// Tokens keep their trailing whitespace so chunks.join('') reproduces the
// original text exactly.
export function chunkText(text, seed = 0, messageId = 0, { maxWords = 8 } = {}) {
  const source = String(text ?? '');
  if (source.length === 0) return [];
  const words = source.match(/\S+\s*/g) ?? [source];
  const rng = createRng(hashSeed('chunks', seed, messageId));
  const chunks = [];
  let index = 0;
  while (index < words.length) {
    const size = 1 + Math.floor(rng.next() * rng.next() * maxWords);
    chunks.push(words.slice(index, index + size).join(''));
    index += size;
  }
  return chunks;
}

export function generateStream({ seed = 0, messageId = 0, text = null, maxWords = 8 } = {}) {
  const fullText = text != null ? String(text) : replyFor(seed, messageId);
  const chunks = chunkText(fullText, seed, messageId, { maxWords });
  return { text: fullText, chunks };
}

// Scheduled delivery of a generated stream.
// `fast` chunks arrive every ~5ms; normal chunks every ~22-62ms.
// Both delay schedules are deterministic for a given (seed, messageId).
export function createFakeStream({
  seed = 0,
  messageId = 0,
  text = null,
  fast = false,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  const { text: fullText, chunks } = generateStream({ seed, messageId, text });
  // Normal mode delivers short bursts (2..5ms apart, so several chunks land
  // in one animation frame) with occasional 60..110ms pauses. Fast mode is a
  // steady 4..6ms cadence (~5ms) for stress testing.
  const timingNormal = createRng(hashSeed('timing', seed, messageId));
  const timingFast = createRng(hashSeed('timing-fast', seed, messageId));
  const normalDelays = chunks.map((_, index) => {
    let delay = 2 + Math.floor(timingNormal.next() * 4);
    if (index === 0) {
      delay += 24 + Math.floor(timingNormal.next() * 26);
    } else if (timingNormal.chance(0.08)) {
      delay += 60 + Math.floor(timingNormal.next() * 50);
    }
    return delay;
  });
  const fastDelays = chunks.map(() => 4 + Math.floor(timingFast.next() * 3)); // 4..6ms (avg 5)

  let isFast = !!fast;
  let cancelled = false;
  let timerId = null;
  let startedAt = null;
  let delivered = 0;
  let running = false;
  const timestamps = [];

  function finish(onDone) {
    running = false;
    const elapsed = startedAt == null ? 0 : now() - startedAt;
    if (onDone) onDone({ elapsed, chunks: delivered, timestamps: timestamps.slice() });
  }

  const api = {
    text: fullText,
    chunks,
    timestamps,
    get fast() {
      return isFast;
    },
    get delivered() {
      return delivered;
    },
    get cancelled() {
      return cancelled;
    },
    setFast(value) {
      isFast = !!value;
    },
    start(onChunk, onDone) {
      if (running) return api;
      cancelled = false;
      running = true;
      delivered = 0;
      timestamps.length = 0;
      startedAt = now();
      let index = 0;

      const step = () => {
        timerId = null;
        if (cancelled) return;
        if (index >= chunks.length) {
          finish(onDone);
          return;
        }
        timestamps.push(now());
        const chunk = chunks[index];
        index += 1;
        delivered = index;
        if (onChunk) onChunk(chunk, delivered, chunks.length);
        if (cancelled) return;
        if (index >= chunks.length) {
          finish(onDone);
          return;
        }
        const delay = isFast ? fastDelays[index] : normalDelays[index];
        timerId = setTimer(step, delay);
      };

      if (chunks.length === 0) {
        finish(onDone);
      } else {
        const firstDelay = isFast ? fastDelays[0] : normalDelays[0];
        timerId = setTimer(step, firstDelay);
      }
      return api;
    },
    cancel() {
      cancelled = true;
      running = false;
      if (timerId != null) {
        clearTimer(timerId);
        timerId = null;
      }
    },
  };

  return api;
}
