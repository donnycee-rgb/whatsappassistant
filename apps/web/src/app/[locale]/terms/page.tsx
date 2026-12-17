import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ScrollText } from 'lucide-react';
import { localizedMetadata } from '@/lib/metadata';
import { loadLegalDocument } from '@/lib/legal';
import { LegalBlocks } from '@/components/legal-document';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'legal', variant: 'terms' });
}

export default async function TermsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('legal');
  const doc = await loadLegalDocument('terms', locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-14">
      <header className="border-b border-line pb-6">
        <p className="eyebrow mb-2 flex items-center gap-2">
          <ScrollText aria-hidden size={14} strokeWidth={1.5} />
          {t('termsTitle')}
        </p>
        <h1>{t('termsTitle')}</h1>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-[0.9375rem]">
          <div className="flex items-baseline gap-2">
            <dt className="eyebrow">{t('termsVersion')}</dt>
            <dd className="mono">{doc.meta.version || '—'}</dd>
          </div>
          <div className="flex items-baseline gap-2">
            <dt className="eyebrow">{t('updated')}</dt>
            <dd>{doc.meta.updated || '—'}</dd>
          </div>
        </dl>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-labelledby="toc-heading" className="lg:sticky lg:top-24 lg:self-start">
          <h2 id="toc-heading" className="eyebrow mb-3">
            {t('tocTitle')}
          </h2>
          <ol className="space-y-2 border-l border-line pl-4 text-[0.9375rem]">
            {doc.headings.map((heading) => (
              <li key={heading.id}>
                <a href={`#${heading.id}`} className="text-stone hover:text-forest">
                  {heading.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <article className="prose-editorial text-[1rem] leading-relaxed">
          <LegalBlocks blocks={doc.blocks} />
        </article>
      </div>
    </div>
  );
}
