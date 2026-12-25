import test from 'node:test';
import assert from 'node:assert/strict';

import { replyFor, chunkText, generateStream, createFakeStream } from '../src/lib/fakeServer.js';

function makeClock() {
  let current = 0;
  let seq = 0;
  let timers = [];
  return {
    now: () => current,
    setTimer: (fn, ms) => {
      const timer = { id: ++seq, at: current + ms, ms, fn };
      timers.push(timer);
      return timer.id;
    },
    clearTimer: (id) => {
      timers = timers.filter((t) => t.id !== id);
    },
    runNext() {
      if (timers.length === 0) return false;
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = timers.shift();
      current = next.at;
      next.fn();
      return true;
    },
    runAll(limit = 5000) {
      let steps = 0;
      while (timers.length > 0) {
        if (steps++ > limit) throw new Error('timer loop did not settle');
        this.runNext();
      }
      return steps;
    },
    get pending() {
      return timers.length;
    },
  };
}

test('fakeServer: same seed and id give an identical chunk sequence', () => {
  const a = generateStream({ seed: 42, messageId: 1502 });
  const b = generateStream({ seed: 42, messageId: 1502 });
  assert.equal(a.text, b.text);
  assert.deepEqual(a.chunks, b.chunks);
  assert.ok(a.chunks.length > 10);
  assert.equal(a.chunks.join(''), a.text);

  const c = generateStream({ seed: 42, messageId: 1503 });
  const d = generateStream({ seed: 43, messageId: 1502 });
  assert.notEqual(c.text, a.text);
  assert.notDeepEqual(c.chunks, a.chunks);
  assert.notEqual(d.text, a.text);
  assert.equal(replyFor(42, 1502), a.text);
});

test('fakeServer: chunks are 1..8 words and concatenate to the exact reply', () => {
  for (let id = 1501; id <= 1540; id++) {
    const stream = generateStream({ seed: 42, messageId: id });
    assert.equal(stream.chunks.join(''), stream.text);
    const wordTotal = stream.chunks.reduce((sum, c) => {
      const n = (c.match(/\S+/g) ?? []).length;
      assert.ok(n >= 1 && n <= 8, `chunk word count ${n} out of range`);
      return sum + n;
    }, 0);
    assert.equal(wordTotal, (stream.text.match(/\S+/g) ?? []).length);
  }
  // Custom text uses the same exact chunking.
  const custom = 'streaming   several   words\n\nacross lines and code\n```js\nconst x = 1;\n```\n';
  const chunks = chunkText(custom, 42, 99);
  assert.equal(chunks.join(''), custom);
});

test('fakeServer: replies are a few hundred words and sometimes include code blocks', () => {
  let withCode = 0;
  let withoutCode = 0;
  const wordCounts = [];
  for (let id = 1501; id <= 1600; id++) {
    const text = replyFor(42, id);
    const words = (text.match(/\S+/g) ?? []).length;
    wordCounts.push(words);
    if (text.includes('```')) withCode++;
    else withoutCode++;
    assert.ok(words >= 150, `reply ${id} too short: ${words} words`);
    assert.ok(words <= 450, `reply ${id} too long: ${words} words`);
  }
  assert.ok(withCode > 10, 'expected some replies with code blocks');
  assert.ok(withoutCode > 30, 'expected some replies without code blocks');
  assert.ok(wordCounts.every((n) => Number.isInteger(n)));
});

test('fakeServer: scheduled stream delivers chunks in order on injected timers', () => {
  const clock = makeClock();
  const stream = createFakeStream({
    seed: 42,
    messageId: 1505,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const received = [];
  let donePayload = null;
  stream.start(
    (chunk) => received.push(chunk),
    (payload) => {
      donePayload = payload;
    }
  );
  assert.equal(clock.pending, 1, 'first chunk waits for a timer');
  clock.runAll();
  assert.deepEqual(received, stream.chunks);
  assert.equal(received.join(''), stream.text);
  assert.ok(donePayload);
  assert.equal(donePayload.chunks, stream.chunks.length);
  assert.equal(donePayload.elapsed, stream.timestamps.at(-1));
  for (let i = 1; i < stream.timestamps.length; i++) {
    assert.ok(stream.timestamps[i] > stream.timestamps[i - 1], 'timestamps are strictly increasing');
  }
  assert.equal(clock.pending, 0);
});

test('fakeServer: fast mode arrives every ~5ms and ignores no chunks', () => {
  function run(fast) {
    const clock = makeClock();
    const stream = createFakeStream({
      seed: 42,
      messageId: 1506,
      fast,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    const chunks = [];
    let done = null;
    stream.start((c) => chunks.push(c), (d) => (done = d));
    clock.runAll();
    return { chunks, done, timestamps: stream.timestamps };
  }
  const normalA = run(false);
  const normalB = run(false);
  assert.equal(normalA.done.elapsed, normalB.done.elapsed);
  assert.deepEqual(normalA.timestamps, normalB.timestamps);
  assert.deepEqual(normalA.chunks, normalB.chunks);

  const fast = run(true);
  assert.deepEqual(fast.chunks, normalA.chunks);
  assert.ok(fast.done.elapsed < normalA.done.elapsed);

  const gaps = [];
  for (let i = 1; i < fast.timestamps.length; i++) gaps.push(fast.timestamps[i] - fast.timestamps[i - 1]);
  const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  assert.ok(avgGap >= 4 && avgGap <= 6, `fast avg gap ${avgGap}`);
  const normalGaps = [];
  for (let i = 1; i < normalA.timestamps.length; i++) normalGaps.push(normalA.timestamps[i] - normalA.timestamps[i - 1]);
  const avgNormal = normalGaps.reduce((a, b) => a + b, 0) / normalGaps.length;
  assert.ok(avgNormal >= 4 && avgNormal <= 30, `normal avg gap ${avgNormal}`);
  assert.ok(normalGaps.every((g) => g >= 2 && g <= 130), 'normal bursts stay short with occasional pauses');
});

test('fakeServer: setFast affects upcoming chunks and cancel stops delivery', () => {
  const clock = makeClock();
  const stream = createFakeStream({
    seed: 9,
    messageId: 3,
    text: 'one two three four five six seven eight nine ten eleven twelve',
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const got = [];
  let done = false;
  stream.start((c) => {
    got.push(c);
    if (got.length === 1) stream.setFast(true);
  }, () => {
    done = true;
  });
  clock.runAll();
  assert.equal(done, true);
  assert.equal(got.join(''), stream.text);
  const gaps = [];
  for (let i = 2; i < stream.timestamps.length; i++) gaps.push(stream.timestamps[i] - stream.timestamps[i - 1]);
  assert.ok(gaps.every((g) => g >= 4 && g <= 6), `gaps after setFast(true): ${gaps}`);

  const clock2 = makeClock();
  const stream2 = createFakeStream({
    seed: 9,
    messageId: 4,
    now: clock2.now,
    setTimer: clock2.setTimer,
    clearTimer: clock2.clearTimer,
  });
  const got2 = [];
  let done2 = false;
  stream2.start((c) => {
    got2.push(c);
    if (got2.length === 2) stream2.cancel();
  }, () => {
    done2 = true;
  });
  clock2.runAll();
  assert.equal(stream2.cancelled, true);
  assert.equal(done2, false);
  assert.equal(got2.length, 2);
  assert.equal(clock2.pending, 0);
});
