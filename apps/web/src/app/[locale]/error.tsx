'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Link } from '@/i18n/navigation';

/**
 * Route-level error boundary (unexpected failures render the 500 page).
 * Shows a translated message and a reference; never a stack trace.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('common');

  useEffect(() => {
    // The server logs the failure; the browser only keeps a non-sensitive digest.
    console.error('page error digest', error.digest ?? 'none');
  }, [error.digest]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center sm:px-6" role="alert">
      <span aria-hidden className="mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-danger">
        <AlertTriangle size={22} strokeWidth={1.5} />
      </span>
      <p className="eyebrow mb-2">500</p>
      <h1>{t('errorTitle')}</h1>
      <p className="t-lead mt-3 text-stone">{t('errorBody')}</p>
      {error.digest ? (
        <p className="mono mt-4 text-xs text-stone">
          {t('errorReference')}: {error.digest}
        </p>
      ) : null}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-primary" onClick={reset}>
          <RotateCcw aria-hidden size={18} strokeWidth={1.5} />
          {t('retry')}
        </button>
        <Link href="/" className="btn btn-secondary">
          {t('goHome')}
        </Link>
      </div>
    </div>
  );
}
