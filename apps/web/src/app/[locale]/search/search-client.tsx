'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, MapPin, Search, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { LIMITS, type LookupsResponse, type SearchResponse, type SearchResultItem } from '@george/shared';
import { apiFetch } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { Link, useRouter } from '@/i18n/navigation';
import { useSession } from '@/components/providers';
import { EmptyState } from '@/components/ui';

interface Filters {
  q: string;
  countyId: string;
  occupationId: string;
}

function isComplete(filters: Filters): boolean {
  return filters.q.trim().length >= LIMITS.searchQueryMin;
}

export function SearchClient({ lookups }: { lookups: LookupsResponse }) {
  const t = useTranslations('search');
  const tProfile = useTranslations('profile');
  const { validationKey, message } = useErrorCopy();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status } = useSession();

  const initial: Filters = {
    q: (searchParams.get('q') ?? '').slice(0, LIMITS.searchQueryMax),
    countyId: searchParams.get('countyId') ?? '',
    occupationId: searchParams.get('occupationId') ?? '',
  };

  const [form, setForm] = useState<Filters>(initial);
  const [applied, setApplied] = useState<Filters>(initial);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const occupationsByIndustry = useMemo(() => {
    const byIndustry = new Map<string, { id: string; name: string }[]>();
    for (const occupation of lookups.occupations) {
      const list = byIndustry.get(occupation.industryId) ?? [];
      list.push({ id: occupation.id, name: occupation.name });
      byIndustry.set(occupation.industryId, list);
    }
    return lookups.industries
      .map((industry) => ({
        industry,
        occupations: (byIndustry.get(industry.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .filter((group) => group.occupations.length > 0);
  }, [lookups]);

  const runSearch = useCallback(
    async (filters: Filters, cursor: string | null, append: boolean) => {
      if (!isComplete(filters)) return;
      const seq = ++requestSeq.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('q', filters.q.trim());
        if (filters.countyId) params.set('countyId', filters.countyId);
        if (filters.occupationId) params.set('occupationId', filters.occupationId);
        if (cursor) params.set('cursor', cursor);
        const result = await apiFetch<SearchResponse>(`/search?${params.toString()}`);
        if (seq !== requestSeq.current) return;
        setItems((previous) => (append ? [...previous, ...result.items] : result.items));
        setNextCursor(result.nextCursor);
        setSearched(true);
      } catch (caught) {
        if (seq !== requestSeq.current) return;
        setError(message(caught));
        if (!append) {
          setItems([]);
          setNextCursor(null);
          setSearched(true);
        }
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [message],
  );

  // Run the initial search when arriving with ?q=...
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (isComplete(initial)) {
      void runSearch(initial, null, false);
    }
  }, []);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = form.q.trim();
    if (trimmed.length < LIMITS.searchQueryMin) {
      setFieldError(validationKey('validation.search.query'));
      return;
    }
    setFieldError(null);
    const next: Filters = { q: trimmed, countyId: form.countyId, occupationId: form.occupationId };
    setApplied(next);
    const params = new URLSearchParams();
    params.set('q', trimmed);
    if (next.countyId) params.set('countyId', next.countyId);
    if (next.occupationId) params.set('occupationId', next.occupationId);
    router.replace(`/search?${params.toString()}`, { scroll: false });
    void runSearch(next, null, false);
  }

  function clearFilters() {
    const cleared: Filters = { q: form.q, countyId: '', occupationId: '' };
    setForm(cleared);
    setApplied(cleared);
    if (isComplete(cleared)) void runSearch(cleared, null, false);
  }

  const hasExtraFilters = applied.countyId !== '' || applied.occupationId !== '';
  const countyName = (id: string | undefined) => lookups.counties.find((county) => county.id === id)?.name ?? null;

  return (
    <div>
      <form onSubmit={onSubmit} role="search" className="card p-5 sm:p-6" noValidate>
        <div className="grid gap-4 md:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <label htmlFor="search-q" className="label">
              {t('queryLabel')}
            </label>
            <input
              id="search-q"
              type="search"
              name="q"
              value={form.q}
              onChange={(event) => {
                setForm({ ...form, q: event.target.value });
                if (fieldError) setFieldError(null);
              }}
              placeholder={t('queryPlaceholder')}
              className="input"
              maxLength={LIMITS.searchQueryMax}
              autoComplete="off"
              aria-invalid={fieldError ? 'true' : undefined}
              aria-describedby={fieldError ? 'search-q-error' : undefined}
            />
            {fieldError ? (
              <p id="search-q-error" role="alert" className="field-error">
                {fieldError}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="search-county" className="label">
              {t('countyLabel')}
            </label>
            <select
              id="search-county"
              className="select"
              value={form.countyId}
              onChange={(event) => setForm({ ...form, countyId: event.target.value })}
            >
              <option value="">{t('countyAny')}</option>
              {lookups.counties.map((county) => (
                <option key={county.id} value={county.id}>
                  {county.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="search-occupation" className="label">
              {t('occupationLabel')}
            </label>
            <select
              id="search-occupation"
              className="select"
              value={form.occupationId}
              onChange={(event) => setForm({ ...form, occupationId: event.target.value })}
            >
              <option value="">{t('occupationAny')}</option>
              {occupationsByIndustry.map((group) => (
                <optgroup key={group.industry.id} label={group.industry.name}>
                  {group.occupations.map((occupation) => (
                    <option key={occupation.id} value={occupation.id}>
                      {occupation.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={loading}>
            <Search aria-hidden size={17} strokeWidth={1.5} />
            {t('submit')}
          </button>
          {hasExtraFilters ? (
            <button type="button" className="btn btn-ghost" onClick={clearFilters}>
              <X aria-hidden size={16} strokeWidth={1.5} />
              {t('clear')}
            </button>
          ) : null}
        </div>
      </form>

      {status === 'authenticated' ? (
        <p className="t-small mt-4 flex items-start gap-2 text-stone">
          <SlidersHorizontal aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
          {t('signedInHint')}
        </p>
      ) : null}

      <div className="mt-8" aria-live="polite">
        {loading ? (
          <p className="py-10 text-center text-stone">{t('loadingMore')}</p>
        ) : error ? (
          <div role="alert" className="alert alert-danger">
            <p className="font-semibold">{t('errorTitle')}</p>
            <p className="mt-1">{error}</p>
          </div>
        ) : !searched ? (
          <EmptyState icon={Search} title={t('promptTitle')} body={t('promptBody')} />
        ) : items.length === 0 ? (
          <EmptyState icon={SearchX} title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          <>
            <p className="eyebrow mb-3">
              {t('resultsCount')} · {items.length}
            </p>
            <ul className="card divide-y divide-line overflow-hidden">
              {items.map((item) => {
                const name = item.displayName ?? tProfile('fallbackName', { handle: item.handle });
                return (
                  <li key={item.handle} className="p-5 sm:p-6">
                    <div className="flex gap-4">
                      {item.photoUrl ? (
                        <img
                          src={item.photoUrl}
                          alt={tProfile('photoAlt', { name })}
                          width={64}
                          height={64}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-16 w-16 shrink-0 rounded-card border border-line object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden
                          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-card border border-line bg-paper font-display text-[1.6rem] font-semibold text-forest"
                        >
                          {name.replace(/^@/, '').charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link href={`/p/${item.handle}`} className="font-display text-[1.3rem] font-semibold leading-tight hover:text-forest">
                            {name}
                          </Link>
                          <span className="mono text-xs text-stone">@{item.handle}</span>
                          {item.verifiedBusiness ? (
                            <span className="badge badge-forest">
                              <BadgeCheck aria-hidden size={13} strokeWidth={1.5} />
                              {tProfile('verifiedBusiness')}
                            </span>
                          ) : item.verifiedPhone ? (
                            <span className="badge">
                              <BadgeCheck aria-hidden size={13} strokeWidth={1.5} />
                              {tProfile('verifiedPhone')}
                            </span>
                          ) : null}
                        </div>
                        {item.headline ? <p className="mt-1 text-[0.9375rem] text-ink">{item.headline}</p> : null}
                        <div className="t-small mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-stone">
                          {item.occupationName ? <span>{item.occupationName}</span> : null}
                          {item.countyName ? (
                            <span className="inline-flex items-center gap-1">
                              <MapPin aria-hidden size={14} strokeWidth={1.5} />
                              {item.countyName}
                            </span>
                          ) : null}
                        </div>
                        {item.services && item.services.length > 0 ? (
                          <ul className="mt-2 flex flex-wrap gap-1.5">
                            {item.services.slice(0, 4).map((service) => (
                              <li key={service} className="badge">
                                {service}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex justify-center">
              {nextCursor ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loadingMore}
                  onClick={() => void runSearch(applied, nextCursor, true)}
                >
                  {loadingMore ? t('loadingMore') : t('loadMore')}
                </button>
              ) : (applied.countyId || applied.occupationId) && countyName(applied.countyId) ? (
                <p className="t-small text-stone">{countyName(applied.countyId)}</p>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
