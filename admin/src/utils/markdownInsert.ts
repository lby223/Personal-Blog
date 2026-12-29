/** 在受控 textarea 上插入 Markdown 标记并回写选区。 */

export type InsertKind =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'ul'
  | 'ol'
  | 'quote'
  | 'code'
  | 'codeblock'
  | 'link'
  | 'image'
  | 'table'
  | 'hr';

interface Applied {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

function wrapLine(prefix: string, line: string, numberedPrefix?: (n: number) => string): string {
  return numberedPrefix ? numberedPrefix(1) + line : prefix + line;
}

/** 返回插入后的新值和新选区；调用方负责 setState 与 focus。 */
export function applyInsert(
  kind: InsertKind,
  value: string,
  start: number,
  end: number,
): Applied {
  const selected = value.slice(start, end);
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const lineEndIdx = value.indexOf('\n', end);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  const replaceBlock = (nextLines: string[], caretOffset?: number): Applied => {
    const nextBlock = nextLines.join('\n');
    const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
    const caret = lineStart + (caretOffset ?? nextBlock.length);
    return { value: nextValue, selectionStart: caret, selectionEnd: caret };
  };

  const wrap = (before: string, after: string, placeholder: string): Applied => {
    const text = selected || placeholder;
    const nextValue = value.slice(0, start) + before + text + after + value.slice(end);
    const selStart = start + before.length;
    return { value: nextValue, selectionStart: selStart, selectionEnd: selStart + text.length };
  };

  switch (kind) {
    case 'bold':
      return wrap('**', '**', '粗体文字');
    case 'italic':
      return wrap('*', '*', '斜体文字');
    case 'strike':
      return wrap('~~', '~~', '删除线');
    case 'code':
      return wrap('`', '`', '代码');
    case 'h1':
    case 'h2':
    case 'h3': {
      const level = Number(kind.slice(1));
      const hashes = '#'.repeat(level) + ' ';
      const nextLines = lines.map((line) => hashes + line.replace(/^#{1,6}\s+/, ''));
      return replaceBlock(nextLines);
    }
    case 'ul':
      return replaceBlock(lines.map((line) => (line ? `- ${line.replace(/^[-*+]\s+/, '')}` : line)));
    case 'ol':
      return replaceBlock(
        lines.map((line, i) => (line ? `${i + 1}. ${line.replace(/^\d+\.\s+/, '')}` : line)),
      );
    case 'quote':
      return replaceBlock(lines.map((line) => (line ? `> ${line.replace(/^>\s?/, '')}` : '>')));
    case 'codeblock': {
      const body = selected || '代码';
      const nextValue = value.slice(0, start) + '```\n' + body + '\n```' + value.slice(end);
      const selStart = start + 4;
      return { value: nextValue, selectionStart: selStart, selectionEnd: selStart + body.length };
    }
    case 'link':
      return wrap('[', '](https://)', selected || '链接文字');
    case 'image':
      return wrap('![', '](https://)', selected || '图片描述');
    case 'table': {
      const table = [
        '| 列 1 | 列 2 |',
        '| --- | --- |',
        '| 内容 | 内容 |',
      ];
      const nextValue = value.slice(0, start) + table.join('\n') + value.slice(end);
      const caret = start + table[0].length + 1;
      return { value: nextValue, selectionStart: caret, selectionEnd: caret };
    }
    case 'hr': {
      const nextValue = value.slice(0, start) + '\n---\n' + value.slice(end);
      const caret = start + 5;
      return { value: nextValue, selectionStart: caret, selectionEnd: caret };
    }
    default:
      return { value, selectionStart: start, selectionEnd: end };
  }
}

/** 在选区两端补换行，保证块级语法独立成段。 */
export { wrapLine };
