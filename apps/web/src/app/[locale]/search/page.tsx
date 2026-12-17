import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SearchX } from 'lucide-react';
import type { LookupsResponse } from '@george/shared';
import { serverGetOptional } from '@/lib/server-api';
import { localizedMetadata } from '@/lib/metadata';
import { EmptyState } from '@/components/ui';
import { SearchClient } from './search-client';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'search' });
}

export default async function SearchPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'search' });
  const lookups = await serverGetOptional<LookupsResponse>('/lookups').catch(() => null);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 md:py-14">
      <header className="mb-8 border-b border-line pb-6">
        <p className="eyebrow mb-2">{t('eyebrow')}</p>
        <h1>{t('title')}</h1>
        <p className="t-lead mt-3 max-w-2xl text-stone">{t('lead')}</p>
      </header>
      {lookups ? (
        <Suspense fallback={<p className="text-stone">{t('loadingMore')}</p>}>
          <SearchClient lookups={lookups} />
        </Suspense>
      ) : (
        <EmptyState icon={SearchX} title={t('errorTitle')} body={t('emptyBody')} />
      )}
    </div>
  );
}
