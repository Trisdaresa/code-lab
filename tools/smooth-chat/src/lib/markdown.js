// Pure markdown tokenizer for the small subset smooth-chat renders.
//
// Blocks:  paragraph | code | list
// Inline:  text | bold | italic | code | link
//
// The tokenizer never emits HTML. All text is kept raw in token.text and the
// React renderer (or escapeHtml) is responsible for escaping it. Links are
// only recognised when they use http: or https:.

const FENCE_OPEN = /^\s{0,3}```(.*)$/;
const FENCE_CLOSE = /^\s{0,3}```\s*$/;
const LIST_ITEM = /^\s{0,3}[-*+]\s+(.*)$/;
const INLINE_PATTERN = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\s\n](?:[^*\n]*[^*\s\n])?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

export function isSafeUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (/[\u0000-\u001f\s]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function tokenizeInline(input) {
  const text = String(input ?? '');
  const tokens = [];
  let lastIndex = 0;
  INLINE_PATTERN.lastIndex = 0;
  let match;

  const pushText = (value) => {
    if (!value) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === 'text') {
      prev.text += value;
    } else {
      tokens.push({ type: 'text', text: value });
    }
  };

  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match[0].length === 0) {
      INLINE_PATTERN.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) pushText(text.slice(lastIndex, match.index));

    if (match[1] !== undefined) {
      tokens.push({ type: 'code', text: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'bold', text: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'italic', text: match[3] });
    } else {
      const label = match[4];
      const href = match[5];
      if (isSafeUrl(href)) {
        tokens.push({ type: 'link', text: label, href });
      } else {
        // Unsafe or malformed URLs are not turned into links.
        pushText(match[0]);
      }
    }
    lastIndex = INLINE_PATTERN.lastIndex;
  }

  if (lastIndex < text.length) pushText(text.slice(lastIndex));
  return tokens;
}

export function tokenizeMarkdown(input) {
  const source = String(input ?? '').replace(/\r\n?/g, '\n');
  const lines = source.split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fence = FENCE_OPEN.exec(line);
    if (fence) {
      const lang = fence[1].trim().split(/\s+/)[0] || '';
      const codeLines = [];
      let closed = false;
      i += 1;
      while (i < lines.length) {
        if (FENCE_CLOSE.test(lines[i])) {
          closed = true;
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'code', lang, code: codeLines.join('\n'), closed });
      continue;
    }

    if (/^\s*$/.test(line)) {
      i += 1;
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const items = [];
      while (i < lines.length) {
        const item = LIST_ITEM.exec(lines[i]);
        if (!item) break;
        items.push(tokenizeInline(item[1].trim()));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    const paragraphLines = [];
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !FENCE_OPEN.test(lines[i]) &&
      !LIST_ITEM.test(lines[i])
    ) {
      paragraphLines.push(lines[i]);
      i += 1;
    }

    if (paragraphLines.length > 0) {
      blocks.push({ type: 'paragraph', inline: tokenizeInline(paragraphLines.join('\n')) });
    } else {
      // Defensive: always make progress if a line matched nothing above.
      i += 1;
    }
  }

  return blocks;
}
