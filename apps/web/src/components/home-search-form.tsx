'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';

/** Large search entry on the home page; hands off to /search?q=... */
export function HomeSearchForm() {
  const t = useTranslations('home');
  const router = useRouter();
  const [query, setQuery] = useState('');

  return (
    <form
      role="search"
      className="mt-8"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = query.trim();
        router.push(trimmed.length >= 2 ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
      }}
    >
      <label htmlFor="home-search" className="label">
        {t('searchLabel')}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search
            aria-hidden
            size={18}
            strokeWidth={1.5}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone"
          />
          <input
            id="home-search"
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('searchPlaceholder')}
            className="input h-12 pl-10 text-[1.0625rem]"
            autoComplete="off"
            maxLength={80}
          />
        </div>
        <button type="submit" className="btn btn-primary h-12 px-5">
          {t('searchAction')}
          <ArrowRight aria-hidden size={18} strokeWidth={1.5} />
        </button>
      </div>
    </form>
  );
}
