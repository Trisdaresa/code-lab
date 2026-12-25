import test from 'node:test';
import assert from 'node:assert/strict';

import { mulberry32, hashSeed, createRng } from '../src/lib/rng.js';

test('rng: same seed produces the same sequence', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const seqA = Array.from({ length: 100 }, () => a());
  const seqB = Array.from({ length: 100 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
});

test('rng: different seeds differ, including seed 0 vs 1', () => {
  const a = Array.from({ length: 20 }, mulberry32(0));
  const b = Array.from({ length: 20 }, mulberry32(1));
  const c = Array.from({ length: 20 }, mulberry32(42));
  assert.notDeepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.notDeepEqual(b, c);
});

test('rng: createRng helpers are deterministic and bounded', () => {
  const r1 = createRng(7);
  const r2 = createRng(7);
  for (let i = 0; i < 50; i++) {
    const lo = r1.int(-3, 9);
    assert.equal(lo, r2.int(-3, 9));
    assert.ok(lo >= -3 && lo <= 9);
    assert.equal(r1.pick(['a', 'b', 'c']), r2.pick(['a', 'b', 'c']));
    assert.equal(r1.chance(0.5), r2.chance(0.5));
  }
});

test('rng: hashSeed is stable and separates salts', () => {
  assert.equal(hashSeed('message', 42, 1), hashSeed('message', 42, 1));
  assert.notEqual(hashSeed('message', 42, 1), hashSeed('message', 42, 2));
  assert.notEqual(hashSeed('message', 42, 1), hashSeed('reply', 42, 1));
  assert.notEqual(hashSeed('message', 42, 1), hashSeed('message', 43, 1));
  assert.ok(Number.isInteger(hashSeed('x')) && hashSeed('x') >= 0);
});
