import React, { memo } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { NoteCitation } from '@/components/notebook/ai-copilot';

/** Escape HTML special characters before building TipTap HTML nodes. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Extract markdown links while balancing one level of parentheses inside URLs
 * (e.g., Wikipedia links) before HTML escaping, preventing `&` double-escaping.
 */
function extractMarkdownLinks(text: string): {
  replaced: string;
  links: Array<{ label: string; url: string }>;
} {
  const links: Array<{ label: string; url: string }> = [];
  let out = '';
  let i = 0;

  while (i < text.length) {
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        let depth = 1;
        let j = closeBracket + 2;
        while (j < text.length && depth > 0) {
          if (text[j] === '(') depth++;
          else if (text[j] === ')') depth--;
          j++;
        }
        if (depth === 0) {
          const label = text.slice(i + 1, closeBracket);
          const url = text.slice(closeBracket + 2, j - 1);
          const token = `\u0000LNK${links.length}\u0000`;
          links.push({ label, url });
          out += token;
          i = j;
          continue;
        }
      }
    }
    out += text[i];
    i++;
  }

  return { replaced: out, links };
}

function inlineMarkdownToHtml(text: string): string {
  // Preserve code spans and links before escaping the surrounding prose
  const codeSegments: string[] = [];
  const withCodePlaceholders = text.replace(/`([^`]+)`/g, (_match, code: string) => {
    const token = `\u0000CODE${codeSegments.length}\u0000`;
    codeSegments.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });

  const { replaced, links } = extractMarkdownLinks(withCodePlaceholders);

  let out = escapeHtml(replaced);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/(^|[\s(])_([^_]+)_/g, '$1<em>$2</em>');

  out = out.replace(/\u0000LNK(\d+)\u0000/g, (_m, idxStr: string) => {
    const link = links[Number(idxStr)];
    if (!link) return '';
    const safeUrl = sanitizeHref(link.url);
    const safeLabel = escapeHtml(link.label);
    if (!safeUrl) return safeLabel;
    return `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${safeLabel}</a>`;
  });

  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => codeSegments[Number(idx)] ?? '');
  return out;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.length > 0 && cells.every((c) => /^\s*:?-{3,}:?\s*$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** Convert Markdown (e.g., AI responses) into sanitized HTML suitable for TipTap insertion. */
export function markdownToHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '<p></p>';

  const lines = normalized.split('\n');
  const htmlParts: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  const listStack: Array<{ type: 'ul' | 'ol'; indent: number }> = [];

  const closeListsTo = (targetIndent = -1) => {
    while (listStack.length > 0 && listStack[listStack.length - 1]!.indent > targetIndent) {
      const top = listStack.pop()!;
      htmlParts.push(`</${top.type}>`);
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      closeListsTo(-1);
      if (inCodeBlock) {
        htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      closeListsTo(-1);
      continue;
    }

    // Markdown table block
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]!)) {
      closeListsTo(-1);
      const headerCells = parseTableRow(rawLine);
      htmlParts.push('<table><thead><tr>');
      for (const cell of headerCells) {
        htmlParts.push(`<th>${inlineMarkdownToHtml(cell)}</th>`);
      }
      htmlParts.push('</tr></thead><tbody>');
      i += 2;
      while (i < lines.length && lines[i]!.trim().includes('|')) {
        const rowCells = parseTableRow(lines[i]!);
        htmlParts.push('<tr>');
        for (const cell of rowCells) {
          htmlParts.push(`<td>${inlineMarkdownToHtml(cell)}</td>`);
        }
        htmlParts.push('</tr>');
        i++;
      }
      i--;
      htmlParts.push('</tbody></table>');
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      closeListsTo(-1);
      htmlParts.push('<hr />');
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      closeListsTo(-1);
      const level = Math.min(headingMatch[1]!.length, 3);
      htmlParts.push(`<h${level}>${inlineMarkdownToHtml(headingMatch[2]!)}</h${level}>`);
      continue;
    }

    const taskMatch = rawLine.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
    const ulMatch = !taskMatch ? rawLine.match(/^(\s*)[-*+]\s+(.*)$/) : null;
    const olMatch = rawLine.match(/^(\s*)\d+\.\s+(.*)$/);

    if (taskMatch || ulMatch || olMatch) {
      const indent = (taskMatch?.[1] ?? ulMatch?.[1] ?? olMatch?.[1] ?? '').length;
      const desiredType: 'ul' | 'ol' = olMatch ? 'ol' : 'ul';
      const content = taskMatch
        ? `${taskMatch[2]!.toLowerCase() === 'x' ? '[x] ' : '[ ] '}${taskMatch[3]!}`
        : (ulMatch?.[2] ?? olMatch?.[2] ?? '');

      closeListsTo(indent);
      const top = listStack[listStack.length - 1];
      if (!top || top.indent < indent || top.type !== desiredType) {
        if (top && top.indent === indent && top.type !== desiredType) {
          listStack.pop();
          htmlParts.push(`</${top.type}>`);
        }
        listStack.push({ type: desiredType, indent });
        htmlParts.push(`<${desiredType}>`);
      }
      htmlParts.push(`<li><p>${inlineMarkdownToHtml(content)}</p></li>`);
      continue;
    }

    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      closeListsTo(-1);
      htmlParts.push(`<blockquote><p>${inlineMarkdownToHtml(quoteMatch[1]!)}</p></blockquote>`);
      continue;
    }

    closeListsTo(-1);
    htmlParts.push(`<p>${inlineMarkdownToHtml(trimmed)}</p>`);
  }

  if (inCodeBlock && codeLines.length > 0) {
    htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  closeListsTo(-1);

  return htmlParts.join('') || '<p></p>';
}

interface MarkdownMessageProps {
  content: string;
  citations?: NoteCitation[];
  onSelectCitationNote?: (noteId: string) => void;
}

function renderInlineNodes(
  text: string,
  citations?: NoteCitation[],
  onSelectCitationNote?: (noteId: string) => void,
): React.ReactNode[] {
  const tokenRegex =
    /(\[source:\s*"([^"]+)"\]|\[([^\]]+)\]\(([^()\s]+(?:\([^()]*\)[^()\s]*)*)\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|(?:^|(?<=[\s(]))_([^_]+)_(?=[\s).,!?:;]|$))/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    if (match[2]) {
      const sourceTitle = match[2];
      const matchedCitation = citations?.find(
        (c) => c.title.trim().toLowerCase() === sourceTitle.trim().toLowerCase(),
      );
      if (matchedCitation && onSelectCitationNote) {
        nodes.push(
          <button
            key={`cit-${key++}`}
            type="button"
            onClick={() => onSelectCitationNote(matchedCitation.note_id)}
            className="mx-0.5 inline-flex max-w-[200px] items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-foreground hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring align-baseline"
          >
            <CheckCircle2 className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{sourceTitle}</span>
          </button>,
        );
      } else {
        nodes.push(
          <span
            key={`cit-${key++}`}
            className="mx-0.5 inline-flex max-w-[200px] items-center rounded bg-muted/70 px-1.5 py-0.5 text-xs text-muted-foreground align-baseline"
          >
            <span className="truncate">{sourceTitle}</span>
          </span>,
        );
      }
    } else if (match[3] && match[4]) {
      const safeUrl = sanitizeHref(match[4]);
      if (safeUrl) {
        nodes.push(
          <a
            key={`lnk-${key++}`}
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            {match[3]}
          </a>,
        );
      } else {
        nodes.push(match[3]);
      }
    } else if (match[5]) {
      nodes.push(
        <code key={`code-${key++}`} className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
          {match[5]}
        </code>,
      );
    } else if (match[6] || match[7]) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold">
          {match[6] || match[7]}
        </strong>,
      );
    } else if (match[8] || match[9]) {
      nodes.push(
        <em key={`i-${key++}`} className="italic">
          {match[8] || match[9]}
        </em>,
      );
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/** Render sanitized Markdown inside AI Copilot messages and previews. */
export const MarkdownMessage = memo(function MarkdownMessage({ content, citations, onSelectCitationNote }: MarkdownMessageProps) {
  const normalized = content.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized.split('\n');
  const blocks: React.ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listItems: Array<{ text: string; checked?: boolean; indent: number }> = [];
  let listType: 'ul' | 'ol' | null = null;
  let key = 0;

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    if (listType === 'ul') {
      blocks.push(
        <ul key={`ul-${key++}`} className="space-y-1 pl-5 list-disc">
          {listItems.map((item, idx) => (
            <li
              key={idx}
              style={{ marginLeft: item.indent > 0 ? `${Math.min(item.indent, 6) * 0.5}rem` : undefined }}
              className={item.checked !== undefined ? 'list-none -ml-3 flex items-start gap-2' : undefined}
            >
              {item.checked !== undefined && (
                <input
                  type="checkbox"
                  checked={item.checked}
                  readOnly
                  aria-label="Task item"
                  className="mt-1 h-3.5 w-3.5 rounded border-border accent-primary"
                />
              )}
              <span>{renderInlineNodes(item.text, citations, onSelectCitationNote)}</span>
            </li>
          ))}
        </ul>,
      );
    } else {
      blocks.push(
        <ol key={`ol-${key++}`} className="list-decimal space-y-1 pl-5">
          {listItems.map((item, idx) => (
            <li
              key={idx}
              style={{ marginLeft: item.indent > 0 ? `${Math.min(item.indent, 6) * 0.5}rem` : undefined }}
            >
              {renderInlineNodes(item.text, citations, onSelectCitationNote)}
            </li>
          ))}
        </ol>,
      );
    }
    listItems = [];
    listType = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      flushList();
      if (inCode) {
        blocks.push(
          <pre key={`pre-${key++}`} className="overflow-x-auto max-w-full rounded-lg bg-muted p-3 font-mono text-xs">
            <code>{codeLines.join('\n')}</code>
          </pre>,
        );
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      flushList();
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]!)) {
      flushList();
      const headers = parseTableRow(rawLine);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.trim().includes('|')) {
        rows.push(parseTableRow(lines[i]!));
        i++;
      }
      i--;
      blocks.push(
        <div key={`tbl-${key++}`} className="overflow-x-auto max-w-full rounded-lg border border-border">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-muted/70">
              <tr>
                {headers.map((cell, cIdx) => (
                  <th key={cIdx} className="border-b border-border px-2.5 py-1.5 font-semibold">
                    {renderInlineNodes(cell, citations, onSelectCitationNote)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-border/60 last:border-b-0">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 align-top">
                      {renderInlineNodes(cell, citations, onSelectCitationNote)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      blocks.push(<hr key={`hr-${key++}`} className="my-2 border-border" />);
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1]!.length;
      const headingText = renderInlineNodes(headingMatch[2]!, citations, onSelectCitationNote);
      blocks.push(
        <p
          key={`h-${key++}`}
          className={
            level === 1
              ? 'text-base font-semibold leading-snug mt-3 first:mt-0 text-balance'
              : level === 2
                ? 'text-[0.9375rem] font-semibold leading-snug mt-2.5 first:mt-0 text-balance'
                : 'text-sm font-semibold leading-snug mt-2 first:mt-0 text-balance'
          }
        >
          {headingText}
        </p>,
      );
      continue;
    }

    const taskMatch = rawLine.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
    const ulMatch = !taskMatch ? rawLine.match(/^(\s*)[-*+]\s+(.*)$/) : null;
    const olMatch = rawLine.match(/^(\s*)\d+\.\s+(.*)$/);

    if (taskMatch || ulMatch || olMatch) {
      const nextType: 'ul' | 'ol' = olMatch ? 'ol' : 'ul';
      if (listType !== nextType) {
        flushList();
        listType = nextType;
      }
      const indent = (taskMatch?.[1] ?? ulMatch?.[1] ?? olMatch?.[1] ?? '').length;
      if (taskMatch) {
        listItems.push({
          text: taskMatch[3]!,
          checked: taskMatch[2]!.toLowerCase() === 'x',
          indent,
        });
      } else {
        listItems.push({
          text: (ulMatch?.[2] ?? olMatch?.[2] ?? ''),
          indent,
        });
      }
      continue;
    }

    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushList();
      blocks.push(
        <blockquote key={`bq-${key++}`} className="border-l-2 border-primary/50 pl-3 italic text-muted-foreground">
          {renderInlineNodes(quoteMatch[1]!, citations, onSelectCitationNote)}
        </blockquote>,
      );
      continue;
    }

    flushList();
    blocks.push(
      <p key={`p-${key++}`}>{renderInlineNodes(trimmed, citations, onSelectCitationNote)}</p>,
    );
  }

  if (inCode && codeLines.length > 0) {
    blocks.push(
      <pre key={`pre-${key++}`} className="overflow-x-auto max-w-full rounded-lg bg-muted p-3 font-mono text-xs">
        <code>{codeLines.join('\n')}</code>
      </pre>,
    );
  }
  flushList();

  return <div className="space-y-2 break-words min-w-0 max-w-[65ch]">{blocks}</div>;
});
