import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Composer from './components/Composer.jsx';
import Hud from './components/Hud.jsx';
import MessageList from './components/MessageList.jsx';
import { createFakeStream } from './lib/fakeServer.js';
import { StreamBuffer } from './lib/streamBuffer.js';
import { DEFAULT_SEED, INITIAL_COUNT, OLDER_COUNT, generateHistory, generateOlder } from './lib/messages.js';

function readUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const rawSeed = params.get('seed');
  const numeric = rawSeed != null && rawSeed !== '' ? Number(rawSeed) : NaN;
  return {
    seed: Number.isFinite(numeric) ? Math.trunc(numeric) : DEFAULT_SEED,
    stress: params.get('stress') === '1',
    hud: params.get('hud') === '1',
    test: params.get('test') === '1',
  };
}

const ACK_DELAY_MS = 110;

export default function App() {
  const paramsRef = useRef(null);
  if (paramsRef.current === null) paramsRef.current = readUrlParams();
  const params = paramsRef.current;

  const [messages, setMessages] = useState(() => generateHistory(params.seed, INITIAL_COUNT));
  const [streaming, setStreaming] = useState(null);
  const [fast, setFast] = useState(params.stress);

  const seedRef = useRef(params.seed);
  const messagesRef = useRef(messages);
  const streamingRef = useRef(streaming);
  const fastRef = useRef(params.stress);
  const nextIdRef = useRef(INITIAL_COUNT + 1);
  const streamRef = useRef(null);
  const queueRef = useRef([]);
  const ackTimersRef = useRef(new Set());
  const startNextRef = useRef(() => {});
  const apiRef = useRef(null);
  const perfRef = useRef({
    frameTimes: [],
    longFrames: 0,
    pushes: 0,
    flushes: 0,
    dropped: 0,
    commits: 0,
    mountedRows: 0,
  });

  useLayoutEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useLayoutEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  const finalizeActiveStream = useCallback(() => {
    const current = streamRef.current;
    if (!current) return null;
    streamRef.current = null;
    current.server.cancel();
    current.buffer.cancelFrame();
    current.buffer.flush();
    current.buffer.close();
    const text = current.buffer.committed;
    setStreaming((prev) => (prev && prev.id === current.id ? null : prev));
    if (text) {
      const finalMessage = { id: current.id, role: 'assistant', text, pending: false, fresh: true };
      setMessages((prev) => [...prev, finalMessage]);
    }
    return text;
  }, []);

  const beginStream = useCallback(
    ({ text = null, fast: fastOverride } = {}) => {
      finalizeActiveStream();
      const id = nextIdRef.current;
      nextIdRef.current += 1;
      const useFast = fastOverride === undefined ? fastRef.current : !!fastOverride;
      const server = createFakeStream({
        seed: seedRef.current,
        messageId: id,
        text,
        fast: useFast,
      });
      const state = { id, server, buffer: null, text: '' };
      const buffer = new StreamBuffer({
        requestFrame: (callback) => requestAnimationFrame(callback),
        cancelFrame: (handle) => cancelAnimationFrame(handle),
        onFlush: (delta, committed) => {
          state.text = committed;
          perfRef.current.flushes += 1;
          setStreaming((prev) => (prev && prev.id === id ? { ...prev, text: committed } : prev));
        },
      });
      state.buffer = buffer;
      streamRef.current = state;
      setStreaming({ id, role: 'assistant', text: '', pending: false, streaming: true, fresh: true });

      server.start(
        (chunk) => {
          if (streamRef.current !== state) return;
          perfRef.current.pushes += 1;
          buffer.push(chunk);
        },
        () => {
          if (streamRef.current !== state) return;
          finalizeActiveStream();
          startNextRef.current();
        }
      );
      return id;
    },
    [finalizeActiveStream]
  );

  const processQueue = useCallback(() => {
    if (streamRef.current || queueRef.current.length === 0) return;
    queueRef.current.shift();
    beginStream({ text: null });
  }, [beginStream]);

  useEffect(() => {
    startNextRef.current = processQueue;
  }, [processQueue]);

  const send = useCallback(
    (raw) => {
      const text = String(raw ?? '').trim();
      if (!text) return null;
      const id = nextIdRef.current;
      nextIdRef.current += 1;

      // Optimistic message: visible at the bottom immediately, with pending:true.
      setMessages((prev) => [...prev, { id, role: 'user', text, pending: true, fresh: true }]);

      const timer = setTimeout(() => {
        ackTimersRef.current.delete(timer);
        setMessages((prev) => prev.map((m) => (m.id === id && m.pending ? { ...m, pending: false } : m)));
        queueRef.current.push({ userId: id });
        processQueue();
      }, ACK_DELAY_MS);
      ackTimersRef.current.add(timer);
      return id;
    },
    [processQueue]
  );

  const simulateStream = useCallback(
    (text, options = {}) => {
      let replyText = null;
      let opts = options && typeof options === 'object' ? options : {};
      if (typeof text === 'string' && text.length > 0) {
        replyText = text;
      } else if (text && typeof text === 'object') {
        opts = text;
      }
      return beginStream({ text: replyText, fast: opts.fast });
    },
    [beginStream]
  );

  const handleFastChange = useCallback(
    (next) => {
      const value = !!next;
      fastRef.current = value;
      setFast(value);
      if (streamRef.current) streamRef.current.server.setFast(value);
      if (value && !streamRef.current) {
        if (queueRef.current.length > 0) processQueue();
        else beginStream({ text: null, fast: true });
      }
    },
    [beginStream, processQueue]
  );

  const loadOlder = useCallback(() => {
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const firstId = prev[0].id;
      const older = generateOlder(seedRef.current, firstId, OLDER_COUNT);
      return [...older, ...prev];
    });
  }, []);

  const readMetrics = useCallback(() => {
    const perf = perfRef.current;
    const now = performance.now();
    const cutoff = now - 1000;
    const times = perf.frameTimes;
    while (times.length > 0 && times[0] < cutoff) times.shift();
    return {
      fps: times.length,
      longFrames: perf.longFrames,
      pushes: perf.pushes,
      flushes: perf.flushes,
      commits: perf.commits,
      mountedRows: perf.mountedRows,
      dropped: perf.dropped,
    };
  }, []);

  const getState = useCallback(() => {
    const list = messagesRef.current;
    const streamRow = streamingRef.current;
    const last = streamRow ?? list[list.length - 1] ?? null;
    const api = apiRef.current;
    const scrollEl = api?.getScrollElement?.() ?? document.querySelector('.chat-scroll');
    const domRowCount = scrollEl ? scrollEl.querySelectorAll('[data-chat-row]').length : 0;
    return {
      messageCount: list.length + (streamRow ? 1 : 0),
      domRowCount,
      lastMessage: last
        ? {
            id: last.id,
            role: last.role,
            text: last.text,
            pending: !!last.pending,
            streaming: !!streamRow && last.id === streamRow.id,
          }
        : null,
      atBottom: api?.isAtBottom ? api.isAtBottom() : true,
      seed: seedRef.current,
      fast: fastRef.current,
      unseen: api?.getUnseen ? api.getUnseen() : 0,
    };
  }, []);

  useEffect(() => {
    fastRef.current = fast;
    if (streamRef.current) streamRef.current.server.setFast(fast);
  }, [fast]);

  // Live FPS sampler: frames in the last second plus a cumulative count of
  // long frames (> 16.7ms). Kept in refs so sampling never re-renders React.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (time) => {
      const delta = time - last;
      last = time;
      const perf = perfRef.current;
      if (delta > 16.7) perf.longFrames += 1;
      perf.frameTimes.push(time);
      if (perf.frameTimes.length > 240) perf.frameTimes.splice(0, perf.frameTimes.length - 120);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const hook = {
      ready: true,
      send: (text) => send(text),
      getState,
      metrics: readMetrics,
      simulateStream: (text, opts) => simulateStream(text, opts),
    };
    window.__chat = hook;
    window.__ready = true;
    return () => {
      if (window.__chat === hook) {
        window.__chat = null;
        window.__ready = false;
      }
    };
  }, [send, getState, readMetrics, simulateStream]);

  // ?stress=1 auto-starts a fast synthetic stream once mounted, unless
  // ?test=1 asks for no auto-send at all.
  useEffect(() => {
    if (params.stress && !params.test) {
      simulateStream(null, { fast: true });
    }
    return () => {
      const current = streamRef.current;
      streamRef.current = null;
      if (current) {
        current.server.cancel();
        current.buffer.cancelFrame();
        current.buffer.close();
      }
      for (const timer of ackTimersRef.current) clearTimeout(timer);
      ackTimersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalCount = messages.length + (streaming ? 1 : 0);

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span />
          </div>
          <div className="brand-text">
            <h1>smooth-chat</h1>
            <p>virtualized &middot; rAF-batched &middot; markdown</p>
          </div>
        </div>
        <div className="header-right">
          <span className="message-count">
            {totalCount.toLocaleString('en-US')} messages{streaming ? ' \u00b7 streaming' : ''}
          </span>
          <Hud
            readMetrics={readMetrics}
            initialOpen={params.hud}
            fast={fast}
            onFastChange={handleFastChange}
            messageCount={totalCount}
          />
        </div>
      </header>

      <MessageList
        messages={messages}
        streaming={streaming}
        onLoadOlder={loadOlder}
        perfRef={perfRef}
        apiRef={apiRef}
      />

      <Composer onSend={send} />
    </div>
  );
}
