import test from 'node:test';
import assert from 'node:assert/strict';

import { StreamBuffer, createStreamBuffer } from '../src/lib/streamBuffer.js';

test('streamBuffer: pushes accumulate in pending until a flush', () => {
  const buf = createStreamBuffer();
  buf.push('Hel');
  buf.push('lo ');
  buf.push('world');
  assert.equal(buf.pending, 'Hello world');
  assert.equal(buf.committed, '');
  assert.equal(buf.flushes, 0);
  assert.equal(buf.pushes, 3);
  assert.equal(buf.frames, 0);
});

test('streamBuffer: one flush moves pending to committed once', () => {
  const calls = [];
  const buf = new StreamBuffer({ onFlush: (delta, committed) => calls.push([delta, committed]) });
  buf.push('a');
  buf.push('b');
  buf.push('c');
  const delta = buf.flush();
  assert.equal(delta, 'abc');
  assert.equal(buf.pending, '');
  assert.equal(buf.committed, 'abc');
  assert.equal(buf.flushes, 1);
  assert.deepEqual(calls, [['abc', 'abc']]);

  // A flush with nothing pending is a no-op and does not bump the counter.
  assert.equal(buf.flush(), '');
  assert.equal(buf.flushes, 1);
  assert.equal(calls.length, 1);

  buf.push('def');
  buf.flush();
  assert.equal(buf.committed, 'abcdef');
  assert.equal(buf.flushes, 2);
  assert.deepEqual(calls[1], ['def', 'abcdef']);
});

test('streamBuffer: a push made during onFlush is not lost', () => {
  const seen = [];
  let buf;
  buf = new StreamBuffer({
    onFlush: (delta, committed) => {
      seen.push([delta, committed]);
      if (commitmentIsFirst(seen)) buf.push('late');
    },
  });
  function commitmentIsFirst(entries) {
    return entries.length === 1;
  }
  buf.push('first');
  buf.flush();
  assert.deepEqual(seen, [['first', 'first']]);
  assert.equal(buf.pending, 'late');
  assert.equal(buf.committed, 'first');
  buf.flush();
  assert.deepEqual(seen[1], ['late', 'firstlate']);
  assert.equal(buf.committed, 'firstlate');
  assert.equal(buf.pushes, 2);
  assert.equal(buf.flushes, 2);
});

test('streamBuffer: rAF scheduling coalesces many pushes into one flush per frame', () => {
  const callbacks = [];
  const flushed = [];
  const frames = [];
  const buf = new StreamBuffer({
    requestFrame: (cb) => {
      const id = callbacks.length + 1;
      callbacks.push({ id, cb, cancelled: false });
      return id;
    },
    cancelFrame: (id) => {
      const entry = callbacks.find((c) => c.id === id);
      if (entry) entry.cancelled = true;
    },
    onFlush: (delta, committed) => flushed.push([delta, committed]),
  });

  for (let i = 0; i < 120; i++) {
    buf.push(`w${i} `);
  }
  assert.equal(callbacks.length, 1, 'only one frame is requested for many pushes');
  assert.equal(buf.flushes, 0);

  callbacks[0].cb();
  assert.equal(buf.frames, 1);
  assert.equal(buf.flushes, 1);
  assert.equal(flushed.length, 1);
  assert.equal(buf.pending, '');
  assert.equal(buf.committed.endsWith('w119 '), true);

  // Further pushes schedule exactly one more frame.
  for (let i = 0; i < 10; i++) buf.push('x');
  assert.equal(callbacks.length, 2);
  callbacks[1].cb();
  assert.equal(buf.flushes, 2);
  assert.equal(buf.frames, 2);
  assert.ok(buf.flushes <= buf.frames);
  assert.ok(buf.flushes < buf.pushes);
  assert.equal(buf.getCounters().pushes, 130);
  assert.equal(buf.getCounters().flushes, 2);
  assert.equal(flushed.at(-1)[1], buf.committed);
});

test('streamBuffer: cancelFrame prevents a scheduled flush and drop counters are tracked', () => {
  const callbacks = [];
  let cancelledId = null;
  const buf = new StreamBuffer({
    requestFrame: (cb) => {
      callbacks.push(cb);
      return 77;
    },
    cancelFrame: (id) => {
      cancelledId = id;
    },
  });
  buf.push('pending text');
  assert.equal(callbacks.length, 1);
  buf.cancelFrame();
  assert.equal(cancelledId, 77);
  assert.equal(buf.flushes, 0);
  assert.equal(buf.pending, 'pending text');
  assert.equal(buf.getCounters().pendingLength, 'pending text'.length);

  // Pushing again after a cancel schedules one fresh frame.
  buf.push(' more');
  assert.equal(callbacks.length, 2);
  callbacks[1]();
  assert.equal(buf.flushes, 1);
  assert.equal(buf.committed, 'pending text more');
  buf.close();
  assert.equal(buf.push('after close'), false);
  assert.equal(buf.push('again'), false);
  assert.equal(buf.getCounters().dropped, 2);
  assert.equal(buf.pushes, 2);
});
