import React, { memo, useEffect, useRef, useState } from 'react';
import Markdown, { MarkdownBlocks } from './Markdown.jsx';
import { tokenizeMarkdown } from '../lib/markdown.js';

export const MARKDOWN_THROTTLE_MS = 120;

// Streaming body: incoming word chunks update the text at rAF speed, but the
// markdown parse runs at most once per MARKDOWN_THROTTLE_MS. Anything newer
// than the last parsed snapshot is appended as raw pre-wrapped text, so text
// keeps appearing smoothly without parsing on every flush. On completion the
// parent swaps this row for the normal (full, unthrottled) Markdown renderer.
function StreamingBody({ text }) {
  const [parsed, setParsed] = useState(() => ({ text, blocks: tokenizeMarkdown(text) }));
  const latestRef = useRef(text);
  latestRef.current = text;
  const lastParseRef = useRef(Date.now());
  const timerRef = useRef(null);

  useEffect(() => {
    const now = Date.now();
    const due = lastParseRef.current + MARKDOWN_THROTTLE_MS - now;
    if (due <= 0) {
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      lastParseRef.current = now;
      const current = latestRef.current;
      setParsed((prev) => (prev.text === current ? prev : { text: current, blocks: tokenizeMarkdown(current) }));
      return;
    }
    if (timerRef.current == null) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        lastParseRef.current = Date.now();
        const current = latestRef.current;
        setParsed((prev) => (prev.text === current ? prev : { text: current, blocks: tokenizeMarkdown(current) }));
      }, due);
    }
  }, [text]);

  useEffect(
    () => () => {
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    []
  );

  const tail = text.startsWith(parsed.text) ? text.slice(parsed.text.length) : '';

  return (
    <div className="streaming-body">
      <MarkdownBlocks blocks={parsed.blocks} tail={tail} />
      <span className="typing-indicator" role="status" aria-label="Assistant is typing">
        <span />
        <span />
        <span />
      </span>
    </div>
  );
}

const MessageRow = memo(function MessageRow({ message, streaming = false }) {
  const isUser = message.role === 'user';
  const pending = !!message.pending;
  const classes = [
    'msg',
    isUser ? 'is-user' : 'is-assistant',
    message.fresh ? 'is-new' : '',
    streaming ? 'is-streaming-row' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} data-message-id={message.id} data-role={message.role}>
      <div className="avatar" aria-hidden="true">
        {isUser ? 'You' : 'AI'}
      </div>
      <div
        className={[
          'bubble',
          isUser ? 'bubble-user' : 'bubble-assistant',
          streaming ? 'is-streaming' : '',
          pending ? 'is-pending' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {streaming ? (
          <StreamingBody text={message.text} />
        ) : (
          <Markdown text={message.text} />
        )}
        {pending ? (
          <span className="pending-tag" aria-label="Sending">
            sending...
          </span>
        ) : null}
      </div>
    </div>
  );
});

export default MessageRow;
