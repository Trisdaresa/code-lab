import React, { memo, useMemo } from 'react';
import { tokenizeMarkdown, isSafeUrl } from '../lib/markdown.js';

// Renders inline tokens as React children. Strings are escaped by React; no
// HTML injection APIs are used anywhere in this app.
function InlineTokens({ tokens }) {
  return tokens.map((token, index) => {
    switch (token.type) {
      case 'bold':
        return <strong key={index}>{token.text}</strong>;
      case 'italic':
        return <em key={index}>{token.text}</em>;
      case 'code':
        return (
          <code className="md-inline-code" key={index}>
            {token.text}
          </code>
        );
      case 'link':
        if (!isSafeUrl(token.href)) {
          return <React.Fragment key={index}>{token.text}</React.Fragment>;
        }
        return (
          <a key={index} href={token.href} target="_blank" rel="noopener noreferrer">
            {token.text}
          </a>
        );
      default:
        return <React.Fragment key={index}>{token.text}</React.Fragment>;
    }
  });
}

export const MarkdownBlocks = memo(function MarkdownBlocks({ blocks, tail = '' }) {
  const lastIndex = blocks.length - 1;
  const tailOutside = tail && (lastIndex < 0 || blocks[lastIndex].type !== 'paragraph');
  return (
    <div className="md">
      {blocks.map((block, index) => {
        if (block.type === 'code') {
          return (
            <div
              className={`md-code${block.closed === false ? ' is-open' : ''}`}
              key={index}
              data-lang={block.lang || 'text'}
            >
              {block.lang ? <span className="md-code-lang">{block.lang}</span> : null}
              <pre>
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }
        if (block.type === 'list') {
          return (
            <ul className="md-list" key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <InlineTokens tokens={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index}>
            <InlineTokens tokens={block.inline} />
            {index === lastIndex && tail ? <span className="md-tail">{tail}</span> : null}
          </p>
        );
      })}
      {tailOutside ? <span className="md-tail">{tail}</span> : null}
    </div>
  );
});

const Markdown = memo(function Markdown({ text }) {
  const blocks = useMemo(() => tokenizeMarkdown(text), [text]);
  return <MarkdownBlocks blocks={blocks} />;
});

export default Markdown;
