import React, { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';

const MAX_HEIGHT = 160;
const MIN_HEIGHT = 24;

// The draft lives here and nowhere else: keystrokes re-render only this
// component, never the message list.
const Composer = memo(function Composer({ onSend }) {
  const [draft, setDraft] = useState('');
  const textareaRef = useRef(null);

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, el.scrollHeight));
    el.style.height = `${next}px`;
  }, []);

  useLayoutEffect(() => {
    resize();
  }, [draft, resize]);

  const submit = useCallback(() => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  }, [draft, onSend]);

  const handleKeyDown = useCallback(
    (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        submit();
      }
    },
    [submit]
  );

  const handleChange = useCallback((event) => {
    setDraft(event.target.value);
  }, []);

  const handleSubmit = useCallback(
    (event) => {
      event.preventDefault();
      submit();
    },
    [submit]
  );

  const empty = draft.trim().length === 0;

  return (
    <footer className="composer-bar">
      <form className="composer" onSubmit={handleSubmit}>
        <textarea
          ref={textareaRef}
          className="composer-input"
          rows={1}
          value={draft}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder="Message smooth-chat..."
          aria-label="Message"
          autoComplete="off"
          spellCheck="false"
        />
        <button type="submit" className="send-btn" disabled={empty} aria-label="Send message">
          Send
        </button>
      </form>
      <p className="composer-hint">Enter to send &middot; Shift+Enter for a new line</p>
    </footer>
  );
});

export default Composer;
