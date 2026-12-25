import test from 'node:test';
import assert from 'node:assert/strict';

import {
  tokenizeMarkdown,
  tokenizeInline,
  escapeHtml,
  isSafeUrl,
} from '../src/lib/markdown.js';

const BLOCK_TYPES = new Set(['paragraph', 'code', 'list']);
const INLINE_TYPES = new Set(['text', 'bold', 'italic', 'code', 'link']);

function collectInline(tokens) {
  const out = [];
  const walk = (inline) => {
    for (const tok of inline) {
      out.push(tok);
      if (Array.isArray(tok.children)) walk(tok.children);
    }
  };
  for (const block of tokens) {
    if (block.type === 'paragraph') walk(block.inline);
    if (block.type === 'list') {
      for (const item of block.items) walk(item);
    }
  }
  return out;
}

test('markdown: bold, italic and inline code tokens are parsed', () => {
  const blocks = tokenizeMarkdown('A **strong** word, an *emphasised* one and `const x = 1`.');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'paragraph');
  const inline = blocks[0].inline;
  assert.ok(inline.some((t) => t.type === 'bold' && t.text === 'strong'));
  assert.ok(inline.some((t) => t.type === 'italic' && t.text === 'emphasised'));
  assert.ok(inline.some((t) => t.type === 'code' && t.text === 'const x = 1'));
  assert.ok(inline.some((t) => t.type === 'text' && t.text.includes('word')));
});

test('markdown: fenced code blocks keep language and content', () => {
  const blocks = tokenizeMarkdown('Intro line\n\n```js\nconst a = 1;\nconsole.log(a);\n```\n\nOutro');
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(blocks[1].type, 'code');
  assert.equal(blocks[1].lang, 'js');
  assert.equal(blocks[1].closed, true);
  assert.equal(blocks[1].code, 'const a = 1;\nconsole.log(a);');
  assert.equal(blocks[2].type, 'paragraph');
});

test('markdown: an unclosed fence renders as an open code block', () => {
  const blocks = tokenizeMarkdown('Here is the start:\n\n```js\nfunction f() {\n  return 1;');
  assert.equal(blocks.length, 2);
  assert.equal(blocks[1].type, 'code');
  assert.equal(blocks[1].lang, 'js');
  assert.equal(blocks[1].closed, false);
  assert.equal(blocks[1].code, 'function f() {\n  return 1;');
  assert.equal(blocks[1].error, undefined);
});

test('markdown: bullet lists become list blocks with inline items', () => {
  const blocks = tokenizeMarkdown('A few things:\n\n- first **item**\n- second `item`\n- third\n\nDone');
  assert.equal(blocks.length, 3);
  assert.equal(blocks[1].type, 'list');
  assert.equal(blocks[1].ordered, false);
  assert.equal(blocks[1].items.length, 3);
  assert.ok(blocks[1].items[0].some((t) => t.type === 'bold' && t.text === 'item'));
  assert.ok(blocks[1].items[1].some((t) => t.type === 'code' && t.text === 'item'));
  assert.equal(blocks[1].items[2][0].text, 'third');
});

test('markdown: raw HTML stays text and escapeHtml escapes it', () => {
  const blocks = tokenizeMarkdown('<script>alert("x")</script> & <b>bold?</b>');
  assert.equal(blocks.length, 1);
  const inline = blocks[0].inline;
  const all = collectInline(blocks);
  assert.ok(all.every((t) => INLINE_TYPES.has(t.type)), 'only inline token types allowed');
  assert.ok(all.every((t) => t.type !== 'html'));
  assert.equal(inline.map((t) => t.text).join(''), '<script>alert("x")</script> & <b>bold?</b>');
  const escaped = escapeHtml('<script>alert("x")</script> & <b>bold?</b>');
  assert.equal(escaped, '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;bold?&lt;/b&gt;');
  assert.ok(!escaped.includes('<script>'));
  assert.equal(escapeHtml(`it's`), 'it&#39;s');
});

test('markdown: only http and https links become link tokens', () => {
  const blocks = tokenizeMarkdown(
    '[docs](https://example.com/a?b=1) [old](http://example.com/x) [bad](javascript:alert(1)) [data](data:text/html,hi) [local](/relative)'
  );
  const links = collectInline(blocks).filter((t) => t.type === 'link');
  assert.equal(links.length, 2);
  assert.deepEqual(links[0], { type: 'link', text: 'docs', href: 'https://example.com/a?b=1' });
  assert.deepEqual(links[1], { type: 'link', text: 'old', href: 'http://example.com/x' });
  const text = collectInline(blocks).filter((t) => t.type === 'text').map((t) => t.text).join(' ');
  assert.ok(text.includes('[bad](javascript:alert(1))'));
  assert.ok(text.includes('[local](/relative)'));
  assert.equal(isSafeUrl('HTTPS://example.com/ok'), true);
  assert.equal(isSafeUrl('ftp://example.com'), false);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('https://'), false);
});

test('markdown: inline tokenizer ignores markers inside code and unclosed markers', () => {
  const tokens = tokenizeInline('run `a **b** c` and **unclosed and *also unclosed');
  assert.ok(tokens.some((t) => t.type === 'code' && t.text === 'a **b** c'));
  assert.ok(tokens.every((t) => t.type !== 'bold' && t.type !== 'italic'));
  assert.ok(tokens.some((t) => t.type === 'text' && t.text.includes('**unclosed')));
  for (const t of tokens) assert.ok(INLINE_TYPES.has(t.type));

  const blocks = tokenizeMarkdown('before\n\n**bold**\n\n- item\n\n```\nunclosed code');
  for (const b of blocks) assert.ok(BLOCK_TYPES.has(b.type));
  assert.equal(blocks[blocks.length - 1].closed, false);
  assert.equal(tokenizeMarkdown('').length, 0);
  assert.deepEqual(tokenizeMarkdown(''), []);
});
