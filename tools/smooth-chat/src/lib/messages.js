// Deterministic seeded chat-history generator.
//
// Message ids are integers; id parity decides the role (odd = user,
// even = assistant). Starting the seeded history at id 1 therefore alternates
// user/assistant, and prepending an even number of older ids keeps alternation
// intact. Content for a message depends only on (seed, id), never on position.

import { createRng, hashSeed } from './rng.js';

export const DEFAULT_SEED = 42;
export const INITIAL_COUNT = 1500;
export const OLDER_COUNT = 500;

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
  'that effect',
  'the pending queue',
  'the row measurement',
  'the history seed',
  'the code fence',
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
  'guards',
  'recycles',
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
  'the background work',
  'the unread count',
  'the optimistic bubble',
  'the code block language',
  'the overscan window',
];

const BENEFITS = [
  'input stays responsive',
  'the list never jumps',
  'typing stays close to 60fps',
  'the browser does less layout work',
  'the DOM stays small',
  'a reply can stream smoothly',
  'scrolling stays predictable',
];

const FIXES = [
  'flushing once per animation frame',
  'moving the draft state into the composer',
  'raising the overscan slightly',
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

const LINK_LABELS = [
  ['the ResizeObserver docs', 'https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver'],
  ['the React memo guide', 'https://react.dev/reference/react/memo'],
  ['TanStack Virtual', 'https://tanstack.com/virtual/latest'],
  ['the rAF guide', 'https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame'],
];

const CODE_NAMES = ['normalize', 'mergeItems', 'nextFrame', 'clamp', 'measureRow', 'scheduleChunk'];
const CODE_ARGS = ['values', 'items', 'chunks', 'queue'];

const ALT_APPROACHES = [
  'rewriting the whole list',
  'replacing the virtualizer',
  'pushing state upward',
  'parsing the reply on every keystroke',
  'scrolling on every render',
  'storing the draft in global state',
];

const INLINE_SYMBOLS = ['flush()', 'atBottom', 'draft', 'pending', 'tokenizeMarkdown()', 'measureElement'];

const SHORT_USER = [
  'Quick question: is the list re-rendering on every keystroke?',
  'Can you check the scroll position after a prepend?',
  'The stream feels much smoother now.',
  'Does the buffered flush still hold up with 1500 messages?',
  'I think I found a jump when older rows load - can you take a look?',
  'Nice, typing stays instant even while a reply streams.',
  'Should the jump pill reset when I scroll back to the bottom?',
  'What happens if I toggle stress mode mid-reply?',
  'The code blocks look good, even the unfinished ones.',
  'Can we keep the composer draft local to the textarea?',
];

const SHORT_ASSISTANT = [
  'Yes - the draft state stays inside the composer, so the list never re-renders on keystrokes.',
  'That is expected: the anchor math adds the prepend height to scrollTop.',
  'Glad it feels better - the buffer only flushes once per animation frame.',
  'It should. Only the rows inside the visible range plus a small overscan are mounted.',
  'Good catch. I would capture scrollTop and scrollHeight before prepending, then restore the offset.',
  'It does - and the HUD should show far fewer flushes than chunk pushes.',
  'Yep, returning to the bottom re-engages follow and clears the unread count.',
  'Fast mode just shortens the server delay to about 5ms per chunk; batching still keeps flushes low.',
  'The tokenizer treats an unclosed fence as an open code block until the closing line arrives.',
  'Agreed. Keeping the draft local avoids touching the virtualized list at all.',
];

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
  const count = rng.int(2, 5);
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push(`- ${capitalize(pick(SUBJECTS))} ${pick(VERBS)} ${pick(OBJECTS)}.`);
  }
  return items.join('\n');
}

export function roleForId(id) {
  return id % 2 !== 0 ? 'user' : 'assistant';
}

export function generateMessageText(seed, id) {
  const rng = createRng(hashSeed('message', seed, id));
  const pick = (list) => list[Math.floor(rng.next() * list.length)];
  const role = roleForId(id);

  if (rng.chance(0.26)) {
    return pick(role === 'user' ? SHORT_USER : SHORT_ASSISTANT);
  }

  const roll = rng.next();
  if (roll < 0.3) {
    const paragraphs = [];
    const count = rng.int(1, 2);
    for (let i = 0; i < count; i++) {
      paragraphs.push(makeParagraph(rng, i === 0 ? 1 : 1, i === 0 ? 3 : 2));
    }
    return paragraphs.join('\n\n');
  }

  if (roll < 0.54) {
    const intro = makeParagraph(rng, 1, 1);
    const marked = `I would focus on **${pick(FIXES)}** rather than *${pick(ALT_APPROACHES)}*, and keeping \`${pick(INLINE_SYMBOLS)}\` local helps.`;
    const outro = makeParagraph(rng, 1, 2);
    return `${intro} ${marked} ${outro}`;
  }

  if (roll < 0.72) {
    const intro = rng.chance(0.6) ? makeParagraph(rng, 1, 1) : 'Here is the shape I would use:';
    const lang = rng.chance(0.75) ? 'js' : 'ts';
    const outro = rng.chance(0.55) ? `\n\n${makeParagraph(rng, 1, 1)}` : '';
    return `${intro}\n\n\`\`\`${lang}\n${makeCodeSnippet(rng)}\n\`\`\`${outro}`;
  }

  if (roll < 0.88) {
    const intro = rng.chance(0.6) ? 'A few things I would check:' : 'My short list:';
    const outro = rng.chance(0.6) ? `\n\n${makeParagraph(rng, 1, 1)}` : '';
    return `${intro}\n\n${makeList(rng)}${outro}`;
  }

  const [label, url] = pick(LINK_LABELS);
  return `${makeParagraph(rng, 1, 2)} For background, see [${label}](${url}) for the details. ${makeParagraph(rng, 1, 1)}`;
}

export function makeMessage(seed, id) {
  return {
    id,
    role: roleForId(id),
    text: generateMessageText(seed, id),
  };
}

export function generateHistory(seed = DEFAULT_SEED, count = INITIAL_COUNT, { startId = 1 } = {}) {
  const messages = [];
  for (let offset = 0; offset < count; offset++) {
    messages.push(makeMessage(seed, startId + offset));
  }
  return messages;
}

export function generateOlder(seed = DEFAULT_SEED, firstId = 1, count = OLDER_COUNT) {
  return generateHistory(seed, count, { startId: firstId - count });
}
