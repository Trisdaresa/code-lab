// Pure scroll math used by the sticky-bottom and prepend-anchor logic.

export const BOTTOM_THRESHOLD = 48;

export function distanceFromBottom(scrollTop, clientHeight, scrollHeight) {
  return Math.max(0, scrollHeight - scrollTop - clientHeight);
}

export function maxScrollTop(scrollHeight, clientHeight) {
  return Math.max(0, scrollHeight - clientHeight);
}

export function shouldFollow(scrollTop, clientHeight, scrollHeight, threshold = BOTTOM_THRESHOLD) {
  return distanceFromBottom(scrollTop, clientHeight, scrollHeight) <= threshold;
}

// When content is inserted above the viewport the total scrollHeight grows.
// Adding that growth to scrollTop keeps the anchored message at the same
// viewport position.
export function computePrependScrollTop(scrollTop, oldScrollHeight, newScrollHeight) {
  const growth = Math.max(0, newScrollHeight - oldScrollHeight);
  return Math.max(0, scrollTop + growth);
}

// Same math expressed as a delta, handy for tests and for incremental updates.
export function prependAnchorDelta(oldScrollHeight, newScrollHeight) {
  return Math.max(0, newScrollHeight - oldScrollHeight);
}

export function clampScrollTop(value, scrollHeight, clientHeight) {
  return Math.min(maxScrollTop(scrollHeight, clientHeight), Math.max(0, value));
}
