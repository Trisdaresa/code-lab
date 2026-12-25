import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import MessageRow from './MessageRow.jsx';
import { BOTTOM_THRESHOLD, computePrependScrollTop, maxScrollTop, shouldFollow } from '../lib/scroll.js';

const OVERSCAN = 6;
const INITIAL_SETTLE_MS = 300;
const USER_SCROLL_COOLDOWN_MS = 90;

function estimateRowHeight(message) {
  if (!message) return 140;
  const text = message.text || '';
  const lines = Math.max(1, Math.ceil(text.length / 64));
  const base = message.role === 'user' ? 64 : 92;
  return Math.max(64, Math.min(560, base + lines * 21));
}

const MessageList = memo(function MessageList({ messages, streaming, onLoadOlder, perfRef, apiRef }) {
  const scrollRef = useRef(null);
  const innerRef = useRef(null);

  const items = useMemo(() => (streaming ? [...messages, streaming] : messages), [messages, streaming]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const [unseen, setUnseen] = useState(0);
  const unseenRef = useRef(0);
  const pendingAnchorRef = useRef(null);
  const anchorRafRef = useRef(null);
  const userIntentAtRef = useRef(-Infinity);
  const pointerDownRef = useRef(false);
  const pinnedTopRef = useRef(null);
  const pinnedHeightRef = useRef(null);
  const initialSettleRef = useRef(true);
  const pinRafRef = useRef(null);
  const pinFramesRef = useRef(0);
  const prevProgressRef = useRef({ count: 0, lastId: null, streamLen: 0 });

  const getScrollElement = useCallback(() => scrollRef.current, []);
  const getItemKey = useCallback((index) => itemsRef.current[index]?.id ?? index, []);
  const estimateSize = useCallback((index) => estimateRowHeight(itemsRef.current[index]), []);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement,
    estimateSize,
    getItemKey,
    overscan: OVERSCAN,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  const pinToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !atBottomRef.current) return;
    if (performance.now() - userIntentAtRef.current < USER_SCROLL_COOLDOWN_MS) return;
    const target = maxScrollTop(el.scrollHeight, el.clientHeight);
    if (Math.abs(el.scrollTop - target) > 0.5) el.scrollTop = target;
    pinnedTopRef.current = el.scrollTop;
    pinnedHeightRef.current = el.scrollHeight;
  }, []);

  // Pin for a few frames so late measurements settle at the true bottom.
  const requestPin = useCallback(
    (frames = 3) => {
      if (!atBottomRef.current) return;
      pinFramesRef.current = Math.max(pinFramesRef.current, frames);
      if (pinRafRef.current != null) return;
      const tick = () => {
        pinRafRef.current = null;
        if (!atBottomRef.current || pinFramesRef.current <= 0) return;
        pinFramesRef.current -= 1;
        pinToBottom();
        if (pinFramesRef.current > 0 && atBottomRef.current) {
          pinRafRef.current = requestAnimationFrame(tick);
        }
      };
      pinRafRef.current = requestAnimationFrame(tick);
    },
    [pinToBottom]
  );

  const jumpToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = true;
    setAtBottom(true);
    unseenRef.current = 0;
    setUnseen(0);
    userIntentAtRef.current = -Infinity;
    pointerDownRef.current = false;
    el.scrollTop = maxScrollTop(el.scrollHeight, el.clientHeight);
    pinnedTopRef.current = el.scrollTop;
    pinnedHeightRef.current = el.scrollHeight;
    requestPin(5);
  }, [requestPin]);

  // Initial jump to the latest message. The scroll listener keeps treating the
  // first few hundred ms as "settling" so measurements can't flip atBottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = maxScrollTop(el.scrollHeight, el.clientHeight);
      pinnedTopRef.current = el.scrollTop;
      pinnedHeightRef.current = el.scrollHeight;
    }
    requestPin(5);
    const settleTimer = setTimeout(() => {
      initialSettleRef.current = false;
      const node = scrollRef.current;
      if (!node) return;
      const near = shouldFollow(node.scrollTop, node.clientHeight, node.scrollHeight, BOTTOM_THRESHOLD);
      atBottomRef.current = near;
      setAtBottom(near);
      if (near) {
        requestPin(3);
      } else {
        unseenRef.current = 0;
        setUnseen(0);
      }
    }, INITIAL_SETTLE_MS);
    return () => clearTimeout(settleTimer);
  }, [requestPin]);

  // Passive scroll tracking: sticky bottom only while within 48px of the end.
  // Programmatic pins also emit scroll events. While following, a not-near
  // reading is ignored and repinned when the viewport is still sitting at our
  // last pinned offset (content grew between the pin and the event). Anywhere
  // else means the user (or a test) moved the viewport, so follow disengages.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;

    const isUserDriven = () =>
      pointerDownRef.current || performance.now() - userIntentAtRef.current < USER_SCROLL_COOLDOWN_MS;

    const isAtPinnedOffset = () =>
      pinnedTopRef.current != null && Math.abs(el.scrollTop - pinnedTopRef.current) <= 2;

    // Measurement churn can move scrollTop and resize the content between two
    // pins; that must not be mistaken for the user reading history.
    const heightChangedSincePin = () =>
      pinnedHeightRef.current != null && Math.abs(el.scrollHeight - pinnedHeightRef.current) > 2;

    const onScroll = () => {
      const near = shouldFollow(el.scrollTop, el.clientHeight, el.scrollHeight, BOTTOM_THRESHOLD);
      if (near) {
        // Record this offset as the bottom reference so any later content
        // growth at this position is recognised as stale-pin churn.
        pinnedTopRef.current = el.scrollTop;
        pinnedHeightRef.current = el.scrollHeight;
        if (initialSettleRef.current && isUserDriven()) initialSettleRef.current = false;
        if (!atBottomRef.current) {
          atBottomRef.current = true;
          setAtBottom(true);
        }
        if (unseenRef.current !== 0) {
          unseenRef.current = 0;
          setUnseen(0);
        }
        return;
      }
      if (atBottomRef.current) {
        if (!isUserDriven() && (isAtPinnedOffset() || heightChangedSincePin())) {
          // Stale pin / measurement churn while following: stay glued.
          requestPin(3);
        } else {
          initialSettleRef.current = false;
          atBottomRef.current = false;
          setAtBottom(false);
        }
      }
    };

    const markUserIntent = () => {
      userIntentAtRef.current = performance.now();
    };
    const onPointerDown = () => {
      pointerDownRef.current = true;
      markUserIntent();
    };
    const onPointerUp = () => {
      pointerDownRef.current = false;
    };
    const onKeyDown = (event) => {
      const tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(event.key)) markUserIntent();
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', markUserIntent, { passive: true });
    el.addEventListener('touchstart', onPointerDown, { passive: true });
    el.addEventListener('touchmove', markUserIntent, { passive: true });
    el.addEventListener('touchend', onPointerUp, { passive: true });
    el.addEventListener('touchcancel', onPointerUp, { passive: true });
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    onScroll();

    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', markUserIntent);
      el.removeEventListener('touchstart', onPointerDown);
      el.removeEventListener('touchmove', markUserIntent);
      el.removeEventListener('touchend', onPointerUp);
      el.removeEventListener('touchcancel', onPointerUp);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      if (pinRafRef.current != null) cancelAnimationFrame(pinRafRef.current);
    };
  }, [requestPin]);

  // While a reply streams and we are following, pin every frame. If the user
  // scrolls up, atBottom flips false and this loop stops immediately.
  const streamingActive = !!streaming;
  const streamingLength = streaming ? streaming.text.length : 0;
  useEffect(() => {
    if (!streamingActive || !atBottom) return undefined;
    let alive = true;
    let raf = 0;
    const loop = () => {
      if (!alive || !atBottomRef.current) return;
      pinToBottom();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [streamingActive, atBottom, pinToBottom]);

  // New rows, streaming text growth, and row measurements can all change the
  // content height; repin immediately after the DOM commit (before paint) and
  // again for a few frames while late measurements settle.
  useLayoutEffect(() => {
    if (!atBottomRef.current) return;
    pinToBottom();
    requestPin(3);
  }, [items.length, streamingLength, pinToBottom, requestPin]);

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (!atBottomRef.current) return;
      pinToBottom();
      requestPin(3);
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [pinToBottom, requestPin]);

  const handleLoadOlder = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !onLoadOlder) return;
    if (anchorRafRef.current != null) {
      cancelAnimationFrame(anchorRafRef.current);
      anchorRafRef.current = null;
    }
    // Anchor on the first row visible at the top of the viewport.
    const scrollRect = el.getBoundingClientRect();
    const rows = el.querySelectorAll('[data-chat-row]');
    let anchorId = null;
    let anchorViewportTop = 0;
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > scrollRect.top + 1) {
        const index = Number(row.dataset.index);
        const item = itemsRef.current[index];
        anchorId = item ? item.id : null;
        anchorViewportTop = rect.top - scrollRect.top;
        break;
      }
    }
    pendingAnchorRef.current = {
      id: anchorId,
      viewportTop: anchorViewportTop,
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      firstId: itemsRef.current[0]?.id ?? null,
      userIntentAt: userIntentAtRef.current,
      atBottom: atBottomRef.current,
      startedAt: performance.now(),
    };
    onLoadOlder();
  }, [onLoadOlder]);

  // Anchor the message that was visible before a prepend. First shift scrollTop
  // by the scrollHeight growth so the virtualizer starts rendering near the
  // right range, then for a few frames correct against the anchor row's real
  // rendered rect. Correcting by DOM rect absorbs any estimate→measured
  // adjustments the virtualizer makes for newly prepended rows.
  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    if (!anchor) return;
    const firstId = items[0]?.id;
    if (firstId == null || anchor.firstId == null || firstId >= anchor.firstId) return;
    pendingAnchorRef.current = null;
    const el = scrollRef.current;
    if (!el) return;

    const initialTarget = computePrependScrollTop(anchor.scrollTop, anchor.scrollHeight, el.scrollHeight);
    el.scrollTop = Math.min(initialTarget, maxScrollTop(el.scrollHeight, el.clientHeight));

    if (anchor.atBottom) {
      // Following the bottom: the pin logic keeps the latest message visible.
      atBottomRef.current = true;
      pinnedTopRef.current = el.scrollTop;
      pinnedHeightRef.current = el.scrollHeight;
      pinToBottom();
      requestPin(4);
      return;
    }
    if (anchor.id == null) return;
    const anchorIndex = items.findIndex((item) => item.id === anchor.id);
    if (anchorIndex < 0) return;

    let frames = 0;
    const correct = () => {
      anchorRafRef.current = null;
      if (scrollRef.current !== el) return;
      if (userIntentAtRef.current !== anchor.userIntentAt) return;
      if (atBottomRef.current) return;
      if (performance.now() - anchor.startedAt > 700) return;

      const max = maxScrollTop(el.scrollHeight, el.clientHeight);
      const messageNode = el.querySelector(`[data-message-id="${anchor.id}"]`);
      const row = messageNode ? messageNode.closest('[data-chat-row]') : null;
      if (row) {
        const currentTop = row.getBoundingClientRect().top - el.getBoundingClientRect().top;
        const diff = currentTop - anchor.viewportTop;
        if (Math.abs(diff) > 0.5) {
          el.scrollTop = Math.min(max, Math.max(0, el.scrollTop + diff));
        }
      } else {
        const offsetInfo = virtualizer.getOffsetForIndex(anchorIndex, 'start');
        if (offsetInfo) {
          const desired = Math.min(max, Math.max(0, offsetInfo[0] - anchor.viewportTop));
          if (Math.abs(el.scrollTop - desired) > 0.5) el.scrollTop = desired;
        }
      }
      frames += 1;
      if (frames < 10) anchorRafRef.current = requestAnimationFrame(correct);
    };
    anchorRafRef.current = requestAnimationFrame(correct);
  }, [items, pinToBottom, requestPin, virtualizer]);

  useEffect(
    () => () => {
      if (anchorRafRef.current != null) cancelAnimationFrame(anchorRafRef.current);
    },
    []
  );

  // Unread / new-content counter for the jump pill. Prepends and the streaming
  // row being committed do not count as "new" content.
  useEffect(() => {
    const lastItem = items[items.length - 1];
    const prev = prevProgressRef.current;
    const baseline = prev.count === 0 && prev.lastId == null;
    const nextLastId = lastItem ? lastItem.id : null;
    let added = 0;
    if (!baseline && items.length > prev.count) {
      const appended = prev.lastId == null || nextLastId !== prev.lastId;
      if (appended) added = items.length - prev.count;
    }
    const currentStreamLen = streaming ? streaming.text.length : 0;
    const streamGrew = !baseline && !!streaming && currentStreamLen > prev.streamLen;
    prevProgressRef.current = { count: items.length, lastId: nextLastId, streamLen: currentStreamLen };

    if (atBottomRef.current) {
      if (unseenRef.current !== 0) {
        unseenRef.current = 0;
        setUnseen(0);
      }
      return;
    }
    const delta = added + (streamGrew ? 1 : 0);
    if (delta > 0) {
      unseenRef.current += delta;
      setUnseen(unseenRef.current);
    }
  }, [items, streaming]);

  // Render-commit counter for the HUD.
  useEffect(() => {
    perfRef.current.commits += 1;
    perfRef.current.mountedRows = virtualItems.length;
  });

  useEffect(() => {
    if (!apiRef) return undefined;
    apiRef.current = {
      getScrollElement: () => scrollRef.current,
      isAtBottom: () => atBottomRef.current,
      getUnseen: () => unseenRef.current,
      jumpToBottom,
    };
    return () => {
      if (apiRef.current && apiRef.current.jumpToBottom === jumpToBottom) apiRef.current = null;
    };
  }, [apiRef, jumpToBottom]);

  return (
    <div className="chat-main">
      <div className="list-toolbar">
        <button type="button" className="older-btn" onClick={handleLoadOlder} disabled={!onLoadOlder}>
          Load 500 older
        </button>
        <span className="toolbar-meta">{messages.length.toLocaleString('en-US')} loaded</span>
      </div>

      <div className="chat-scroll" ref={scrollRef} role="log" aria-label="Chat messages">
        <div className="virtual-inner" ref={innerRef} style={{ height: totalSize }}>
          {virtualItems.map((virtualItem) => {
            const item = items[virtualItem.index];
            if (!item) return null;
            const isStreamingRow = !!streaming && item.id === streaming.id;
            return (
              <div
                key={virtualItem.key}
                ref={virtualizer.measureElement}
                data-index={virtualItem.index}
                data-chat-row="true"
                className="virtual-row"
                style={{ transform: `translateY(${virtualItem.start}px)` }}
              >
                <MessageRow message={item} streaming={isStreamingRow} />
              </div>
            );
          })}
        </div>
      </div>

      {!atBottom ? (
        <button type="button" className="jump-pill" onClick={jumpToBottom}>
          <span aria-hidden="true" className="pill-arrow">
            &darr;
          </span>
          <span>Jump to latest</span>
          {unseen > 0 ? <span className="pill-count">{unseen}</span> : null}
        </button>
      ) : null}
    </div>
  );
});

export default MessageList;
