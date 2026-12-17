import { getLocale, getTranslations } from 'next-intl/server';
import { Compass, Search } from 'lucide-react';
import { Link } from '@/i18n/navigation';

export default async function NotFound() {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: 'common' });

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center sm:px-6">
      <p className="mono text-[5rem] font-medium leading-none tracking-tight text-forest/80" aria-hidden>
        404
      </p>
      <h1 className="mt-4">{t('notFoundTitle')}</h1>
      <p className="t-lead mt-3 text-stone">{t('notFoundBody')}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className="btn btn-primary">
          <Compass aria-hidden size={18} strokeWidth={1.5} />
          {t('goHome')}
        </Link>
        <Link href="/search" className="btn btn-secondary">
          <Search aria-hidden size={18} strokeWidth={1.5} />
          {t('notFoundSearch')}
        </Link>
      </div>
    </div>
  );
}
