import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Legal pages are plain Markdown files under src/content/legal so the notice
 * and terms can be edited without touching application code.
 *
 * The renderer below converts the small Markdown subset we use (## / ###
 * headings, paragraphs, "- " bullet lists, **bold** and safe links) directly
 * into React elements. It never uses dangerouslySetInnerHTML.
 */

export interface LegalMeta {
  updated: string;
  version: string;
}

export type LegalBlock =
  | { type: 'h2'; id: string; text: string }
  | { type: 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] };

export interface LegalDocumentData {
  meta: LegalMeta;
  blocks: LegalBlock[];
  headings: { id: string; text: string }[];
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
}

export function parseLegalDocument(source: string): LegalDocumentData {
  const meta: LegalMeta = { updated: '', version: '' };
  let body = source.replace(/\r\n/g, '\n');

  if (body.startsWith('---\n')) {
    const end = body.indexOf('\n---\n', 4);
    if (end > 0) {
      const header = body.slice(4, end);
      for (const line of header.split('\n')) {
        const separator = line.indexOf(':');
        if (separator < 0) continue;
        const key = line.slice(0, separator).trim();
        const value = line.slice(separator + 1).trim();
        if (key === 'updated') meta.updated = value;
        if (key === 'version') meta.version = value;
      }
      body = body.slice(end + 5);
    }
  }

  const blocks: LegalBlock[] = [];
  const headings: { id: string; text: string }[] = [];
  const seenIds = new Map<string, number>();

  const lines = body.split('\n');
  let paragraph: string[] = [];
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ type: 'p', text: paragraph.join(' ') });
    paragraph = [];
  };
  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push({ type: 'ul', items: listItems });
    listItems = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      flushAll();
      continue;
    }
    if (trimmed.startsWith('## ')) {
      flushAll();
      const text = trimmed.slice(3).trim();
      const base = slugifyHeading(text) || 'section';
      const count = seenIds.get(base) ?? 0;
      seenIds.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count + 1}`;
      blocks.push({ type: 'h2', id, text });
      headings.push({ id, text });
      continue;
    }
    if (trimmed.startsWith('### ')) {
      flushAll();
      blocks.push({ type: 'h3', text: trimmed.slice(4).trim() });
      continue;
    }
    if (trimmed.startsWith('- ')) {
      flushParagraph();
      listItems.push(trimmed.slice(2).trim());
      continue;
    }
    flushList();
    paragraph.push(trimmed);
  }
  flushAll();

  return { meta, blocks, headings };
}

/** Reads a legal content file, falling back to English when a translation is missing. */
export async function loadLegalDocument(
  name: 'privacy' | 'terms',
  locale: string,
): Promise<LegalDocumentData> {
  const directory = path.join(process.cwd(), 'src', 'content', 'legal');
  const safeLocale = /^[a-z]{2}$/.test(locale) ? locale : 'en';
  let source: string;
  try {
    source = await readFile(path.join(directory, `${name}.${safeLocale}.md`), 'utf8');
  } catch {
    source = await readFile(path.join(directory, `${name}.en.md`), 'utf8');
  }
  return parseLegalDocument(source);
}
