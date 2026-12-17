import type { ReactNode } from 'react';
import type { LegalBlock } from '@/lib/legal';

function safeHref(href: string): string | null {
  const trimmed = href.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('mailto:')) return trimmed;
  return null;
}

/** Renders **bold** and [label](href) inline without HTML injection. */
export function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    index += 1;
    if (match[1] !== undefined) {
      nodes.push(<strong key={`${keyPrefix}-b-${index}`}>{match[1]}</strong>);
    } else {
      const label = match[2] ?? '';
      const href = safeHref(match[3] ?? '');
      if (href) {
        const external = href.startsWith('https://');
        nodes.push(
          <a
            key={`${keyPrefix}-a-${index}`}
            href={href}
            className="link"
            {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

export function LegalBlocks({ blocks }: { blocks: LegalBlock[] }) {
  return (
    <>
      {blocks.map((block, blockIndex) => {
        const key = `${block.type}-${blockIndex}`;
        if (block.type === 'h2') {
          return (
            <h2 key={key} id={block.id} className="scroll-mt-24">
              {renderInline(block.text, key)}
            </h2>
          );
        }
        if (block.type === 'h3') {
          return (
            <h3 key={key} className="mt-5 text-[1.125rem]">
              {renderInline(block.text, key)}
            </h3>
          );
        }
        if (block.type === 'p') {
          return <p key={key}>{renderInline(block.text, key)}</p>;
        }
        return (
          <ul key={key}>
            {block.items.map((item, itemIndex) => (
              <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
            ))}
          </ul>
        );
      })}
    </>
  );
}
