import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOTTOM_THRESHOLD,
  distanceFromBottom,
  maxScrollTop,
  shouldFollow,
  computePrependScrollTop,
  prependAnchorDelta,
  clampScrollTop,
} from '../src/lib/scroll.js';

test('scroll: distanceFromBottom is computed and clamped to zero', () => {
  assert.equal(distanceFromBottom(0, 500, 1500), 1000);
  assert.equal(distanceFromBottom(1000, 500, 1500), 0);
  assert.equal(distanceFromBottom(1200, 500, 1500), 0, 'overscroll past bottom clamps to 0');
  assert.equal(distanceFromBottom(0, 500, 300), 0, 'short content clamps to 0');
  assert.equal(maxScrollTop(1500, 500), 1000);
  assert.equal(maxScrollTop(300, 500), 0);
});

test('scroll: shouldFollow uses the bottom threshold', () => {
  assert.equal(BOTTOM_THRESHOLD, 48);
  assert.equal(shouldFollow(0, 500, 500), true);
  assert.equal(shouldFollow(1000, 500, 1500), true);
  assert.equal(shouldFollow(952, 500, 1500), true, 'exactly at threshold');
  assert.equal(shouldFollow(951, 500, 1500), false, 'one pixel beyond threshold');
  assert.equal(shouldFollow(500, 500, 1500), false);
  assert.equal(shouldFollow(1000, 500, 1500, 0), true);
  assert.equal(shouldFollow(999, 500, 1500, 0), false);
  assert.equal(shouldFollow(900, 500, 1500, 100), true);
  assert.equal(shouldFollow(0, 500, 2000, 48), false);
});

test('scroll: prepend anchor math keeps the visible content fixed', () => {
  // 500 rows x 140px prepended above; user is reading 300px down from the
  // top of the old content.
  const oldScrollTop = 300;
  const oldScrollHeight = 20000;
  const newScrollHeight = 20000 + 500 * 140;
  const delta = prependAnchorDelta(oldScrollHeight, newScrollHeight);
  assert.equal(delta, 70000);
  const nextTop = computePrependScrollTop(oldScrollTop, oldScrollHeight, newScrollHeight);
  assert.equal(nextTop, 70300);
  // The anchored content now starts `delta` further down; viewport offset from
  // it is unchanged: anchoredContentTop - scrollTop is constant.
  const anchoredTopBefore = 8000;
  const anchoredTopAfter = anchoredTopBefore + delta;
  assert.equal(anchoredTopBefore - oldScrollTop, anchoredTopAfter - nextTop);

  // No growth (or a shrink) leaves scrollTop alone, and negative values clamp.
  assert.equal(prependAnchorDelta(1000, 1000), 0);
  assert.equal(prependAnchorDelta(1000, 800), 0);
  assert.equal(computePrependScrollTop(50, 1000, 900), 50);
  assert.equal(computePrependScrollTop(-20, 1000, 1100), 80);
});

test('scroll: prepending while at the bottom keeps the view at the bottom', () => {
  const clientHeight = 600;
  const oldScrollHeight = 15000;
  const oldTop = maxScrollTop(oldScrollHeight, clientHeight); // 14400
  assert.equal(shouldFollow(oldTop, clientHeight, oldScrollHeight), true);
  const newScrollHeight = oldScrollHeight + 500 * 120;
  const newTop = computePrependScrollTop(oldTop, oldScrollHeight, newScrollHeight);
  assert.equal(newTop, maxScrollTop(newScrollHeight, clientHeight));
  assert.equal(shouldFollow(newTop, clientHeight, newScrollHeight), true);
  assert.equal(distanceFromBottom(newTop, clientHeight, newScrollHeight), 0);

  // Scrolled up in history: distance from bottom grows by the prepended height,
  // so follow stays disengaged.
  const readingTop = 1000;
  assert.equal(shouldFollow(readingTop, clientHeight, oldScrollHeight), false);
  const after = computePrependScrollTop(readingTop, oldScrollHeight, newScrollHeight);
  assert.equal(shouldFollow(after, clientHeight, newScrollHeight), false);
  assert.equal(distanceFromBottom(after, clientHeight, newScrollHeight), distanceFromBottom(readingTop, clientHeight, oldScrollHeight));
});

test('scroll: clampScrollTop bounds values to the scrollable range', () => {
  assert.equal(clampScrollTop(-10, 1500, 500), 0);
  assert.equal(clampScrollTop(400, 1500, 500), 400);
  assert.equal(clampScrollTop(5000, 1500, 500), 1000);
  assert.equal(clampScrollTop(100, 300, 500), 0);
});
