import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateHistory,
  generateOlder,
  generateMessageText,
  makeMessage,
  roleForId,
  INITIAL_COUNT,
  OLDER_COUNT,
} from '../src/lib/messages.js';

test('messages: same seed produces the same 1500 messages with ordered unique ids', () => {
  const a = generateHistory(42);
  const b = generateHistory(42);
  assert.equal(a.length, 1500);
  assert.equal(a.length, INITIAL_COUNT);
  assert.deepEqual(a, b);
  assert.equal(a[0].id, 1);
  assert.equal(a[a.length - 1].id, 1500);
  const ids = a.map((m) => m.id);
  assert.equal(new Set(ids).size, 1500);
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i] > ids[i - 1]);
});

test('messages: roles alternate user/assistant and different seeds change content', () => {
  const a = generateHistory(42, 40);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].role, i % 2 === 0 ? 'user' : 'assistant');
  }
  const b = generateHistory(43, 40);
  assert.notDeepEqual(a, b);
  assert.deepEqual(a.map((m) => m.id), b.map((m) => m.id));
  assert.equal(generateMessageText(42, 7), generateMessageText(42, 7));
  assert.notEqual(generateMessageText(42, 7), generateMessageText(43, 7));
});

test('messages: content is varied across plain, inline markup, code, lists and links', () => {
  const history = generateHistory(42, 300);
  let code = 0;
  let list = 0;
  let link = 0;
  let bold = 0;
  let inlineCode = 0;
  let italic = 0;
  let plain = 0;
  for (const m of history) {
    const t = m.text;
    if (/```[a-z]*\n[\s\S]*```/.test(t)) code++;
    if (/^- .+$/m.test(t)) list++;
    if (/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(t)) link++;
    if (/\*\*[^*]+\*\*/.test(t)) bold++;
    if (/`[^`\n]+`/.test(t.replace(/```[\s\S]*?```/g, ''))) inlineCode++;
    if (/\*[^*\n]+\*/.test(t)) italic++;
    if (!t.includes('*') && !t.includes('`') && !t.includes('](')) plain++;
  }
  assert.ok(code > 10, `expected some code blocks, got ${code}`);
  assert.ok(list > 10, `expected some lists, got ${list}`);
  assert.ok(link > 5, `expected some links, got ${link}`);
  assert.ok(bold > 10, `expected some bold, got ${bold}`);
  assert.ok(inlineCode > 10, `expected some inline code, got ${inlineCode}`);
  assert.ok(italic > 10, `expected some italic, got ${italic}`);
  assert.ok(plain > 50, `expected some plain messages, got ${plain}`);
  const lengths = history.map((m) => m.text.length);
  assert.ok(Math.min(...lengths) < 90, 'expected short messages');
  assert.ok(Math.max(...lengths) > 250, 'expected long messages');
});

test('messages: generateOlder prepends 500 deterministic ids below the first message', () => {
  const history = generateHistory(42);
  const firstId = history[0].id;
  const olderA = generateOlder(42, firstId);
  const olderB = generateOlder(42, firstId);
  assert.equal(olderA.length, OLDER_COUNT);
  assert.equal(olderA.length, 500);
  assert.deepEqual(olderA, olderB);
  assert.equal(olderA[0].id, firstId - 500);
  assert.equal(olderA[olderA.length - 1].id, firstId - 1);
  assert.equal(new Set(olderA.map((m) => m.id)).size, 500);
  assert.deepEqual(makeMessage(42, olderA[0].id), olderA[0]);

  // Alternation continues across the boundary: last older message is an
  // assistant turn, then the original first message is a user turn.
  assert.equal(roleForId(olderA[olderA.length - 1].id), 'assistant');
  assert.equal(history[0].role, 'user');
  for (let i = 0; i < olderA.length; i++) {
    const expected = roleForId(olderA[0].id + i);
    assert.equal(olderA[i].role, expected);
  }

  // A second prepend keeps shifting down by 500 ids.
  const older2 = generateOlder(42, olderA[0].id);
  assert.equal(older2[0].id, firstId - 1000);
  assert.equal(older2[older2.length - 1].id, firstId - 501);
  assert.equal(roleForId(older2[older2.length - 1].id), 'assistant');
});
