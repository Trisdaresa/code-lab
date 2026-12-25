import test from 'node:test';
import assert from 'node:assert/strict';

import { createFakeStream, generateStream } from '../src/lib/fakeServer.js';
import { StreamBuffer } from '../src/lib/streamBuffer.js';

const FRAME_MS = 1000 / 60;

// Runs the fake server and the stream buffer on one virtual timeline: timers
// fire at their scheduled time, rAF callbacks fire on the next 60Hz vsync.
function runStream({ seed = 42, messageId = 1, fast = false }) {
  let now = 0;
  let seq = 0;
  let timers = [];
  let frameQueue = [];
  const flushedAt = [];

  const requestFrame = (cb) => {
    const id = ++seq;
    frameQueue.push({ id, cb });
    return id;
  };
  const cancelFrame = (id) => {
    frameQueue = frameQueue.filter((entry) => entry.id !== id);
  };
  const setTimer = (fn, ms) => {
    const id = ++seq;
    timers.push({ id, at: now + ms, fn });
    return id;
  };
  const clearTimer = (id) => {
    timers = timers.filter((entry) => entry.id !== id);
  };

  const stream = generateStream({ seed, messageId });
  const server = createFakeStream({
    seed,
    messageId,
    fast,
    now: () => now,
    setTimer,
    clearTimer,
  });
  const buffer = new StreamBuffer({
    requestFrame,
    cancelFrame,
    now: () => now,
    onFlush: () => flushedAt.push(now),
  });

  let done = false;
  let donePayload = null;
  const received = [];
  server.start(
    (chunk) => {
      received.push(chunk);
      buffer.push(chunk);
    },
    (payload) => {
      done = true;
      donePayload = payload;
    }
  );

  let guard = 0;
  while (timers.length > 0 || frameQueue.length > 0) {
    if (guard++ > 100000) throw new Error('virtual timeline did not settle');
    const nextTimerAt = timers.reduce((min, t) => Math.min(min, t.at), Infinity);
    const nextFrameAt = frameQueue.length > 0 ? (Math.floor(now / FRAME_MS) + 1) * FRAME_MS : Infinity;
    if (nextTimerAt <= nextFrameAt) {
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const timer = timers.shift();
      now = Math.max(now, timer.at);
      timer.fn();
    } else {
      now = Math.max(now, nextFrameAt);
      const batch = frameQueue;
      frameQueue = [];
      for (const entry of batch) entry.cb(now);
    }
  }

  // Final synchronous flush as the real app does when the stream completes.
  buffer.cancelFrame();
  buffer.flush();
  buffer.close();

  return {
    stream,
    buffer,
    done,
    donePayload,
    received,
    flushedAt,
    counters: buffer.getCounters(),
    elapsed: now,
    text: buffer.committed,
  };
}

test('integration: fake server → rAF buffer batches pushes and equals the full reply', () => {
  const normal = runStream({ seed: 42, messageId: 1502, fast: false });
  assert.equal(normal.done, true);
  assert.ok(normal.donePayload.chunks > 20);
  assert.deepEqual(normal.received, normal.stream.chunks);
  assert.equal(normal.buffer.pushes, normal.stream.chunks.length);
  assert.equal(normal.text, normal.stream.text);
  assert.equal(normal.buffer.pending, '');
  assert.equal(normal.counters.dropped, 0);
  assert.ok(normal.counters.flushes < normal.counters.pushes, 'flushes should be far fewer than pushes');
  assert.ok(normal.counters.flushes <= normal.counters.frames, 'at most one flush per executed frame');
  assert.ok(
    normal.counters.pushes >= normal.counters.flushes * 2,
    `expected pushes >= 2x flushes, got ${normal.counters.pushes}/${normal.counters.flushes}`
  );
  assert.equal(normal.flushedAt.length, normal.counters.flushes);
  for (let i = 1; i < normal.flushedAt.length; i++) {
    assert.ok(normal.flushedAt[i] > normal.flushedAt[i - 1], 'flushes happen on distinct frames');
  }
});

test('integration: fast stress mode still batches and reduces only the chunk delays', () => {
  const normal = runStream({ seed: 42, messageId: 1505, fast: false });
  const fast = runStream({ seed: 42, messageId: 1505, fast: true });
  assert.deepEqual(fast.received, normal.received);
  assert.equal(fast.text, normal.stream.text);
  assert.equal(fast.text, fast.stream.text);
  assert.ok(fast.counters.pushes === normal.counters.pushes);
  assert.ok(fast.counters.flushes < fast.counters.pushes);
  assert.ok(fast.counters.flushes <= fast.counters.frames);
  assert.ok(
    fast.counters.pushes >= fast.counters.flushes * 2,
    `fast pushes/flushes ${fast.counters.pushes}/${fast.counters.flushes}`
  );
  assert.ok(fast.donePayload.elapsed < normal.donePayload.elapsed, 'fast stream finishes sooner');
  assert.ok(fast.donePayload.elapsed <= normal.donePayload.elapsed * 0.75);
});

test('integration: a long custom reply stays batched and reconstructs exactly', () => {
  const text = Array.from({ length: 40 }, (_, i) => `Sentence ${i + 1} keeps the synthetic reply flowing with several words per chunk.`).join(' ') + '\n\n```js\nconst batched = true;\n```';
  const result = runStream({ seed: 7, messageId: 9001, fast: true });
  assert.equal(result.received.join(''), result.stream.text);
  assert.equal(result.text, result.stream.text);

  // Custom text goes through the exact same chunker/buffer path.
  let now = 0;
  const frames = [];
  const custom = new StreamBuffer({
    requestFrame: (cb) => {
      frames.push(cb);
      return frames.length;
    },
    onFlush: () => {},
  });
  const stream = createFakeStream({
    seed: 7,
    messageId: 9001,
    text,
    fast: true,
    now: () => now,
    setTimer: (fn) => {
      fn();
      return 1;
    },
    clearTimer: () => {},
  });
  stream.start((chunk) => custom.push(chunk), () => {});
  while (frames.length > 0) frames.shift()();
  custom.flush();
  assert.equal(custom.committed, text);
  assert.ok(custom.pushes > 10);
  assert.ok(custom.flushes < custom.pushes);
});
