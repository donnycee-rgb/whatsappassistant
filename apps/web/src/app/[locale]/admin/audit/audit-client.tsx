'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ScrollText, ShieldOff, UserRound } from 'lucide-react';
import { AUDIT_ACTIONS, type AuditLogItem, type Paginated } from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { formatDateTime } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { useSession } from '@/components/providers';
import { EmptyState, Notice, PageHeading } from '@/components/ui';

type LoadState = 'waiting' | 'loading' | 'anonymous' | 'forbidden' | 'ready' | 'error';

const PAGE_LIMIT = 25;

export function AuditClient() {
  const t = useTranslations('adminAudit');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const { status, me } = useSession();
  const { message } = useErrorCopy();

  const [loadState, setLoadState] = useState<LoadState>('waiting');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadRef, setLoadRef] = useState<string | null>(null);
  const [actionDraft, setActionDraft] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(async (action: string, cursor?: string) => {
    const params = new URLSearchParams({ limit: String(PAGE_LIMIT) });
    if (action) params.set('action', action);
    if (cursor) params.set('cursor', cursor);
    return apiFetch<Paginated<AuditLogItem>>(`/admin/audit?${params.toString()}`);
  }, []);

  const loadFirst = useCallback(
    async (action: string) => {
      setLoadState('loading');
      setLoadError(null);
      try {
        const page = await fetchPage(action);
        setItems(page.items);
        setNextCursor(page.nextCursor);
        setLoadState('ready');
      } catch (error) {
        if (isApiError(error) && error.status === 401) {
          setLoadState('anonymous');
          return;
        }
        if (isApiError(error) && error.status === 403) {
          setLoadState('forbidden');
          return;
        }
        setLoadError(message(error));
        if (isApiError(error) && error.requestId) setLoadRef(error.requestId);
        setLoadState('error');
      }
    },
    [fetchPage],
  );

  useEffect(() => {
    if (status === 'loading') {
      setLoadState('waiting');
      return;
    }
    if (status === 'anonymous' || !me) {
      setLoadState('anonymous');
      return;
    }
    if (me.user.role !== 'STAFF' && me.user.role !== 'ADMIN') {
      setLoadState('forbidden');
      return;
    }
    void loadFirst('');
  }, [status, me?.user.id, me?.user.role]);

  function applyFilter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionFilter(actionDraft);
    void loadFirst(actionDraft);
  }

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await fetchPage(actionFilter, nextCursor);
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setLoadError(message(error));
    } finally {
      setLoadingMore(false);
    }
  }

  if (loadState === 'waiting' || loadState === 'loading') {
    return (
      <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6" role="status" aria-live="polite">
        <p className="text-stone">{tCommon('loading')}</p>
      </div>
    );
  }

  if (loadState === 'anonymous') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <EmptyState
          icon={UserRound}
          title={t('title')}
          body={tErrors('sessionExpired')}
          action={
            <Link href="/signin" className="btn btn-primary">
              {tCommon('signIn')}
            </Link>
          }
        />
      </div>
    );
  }

  if (loadState === 'forbidden') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <EmptyState
          icon={ShieldOff}
          title={tCommon('forbiddenTitle')}
          body={tCommon('forbiddenBody')}
          action={
            <Link href="/" className="btn btn-primary">
              {tCommon('goHome')}
            </Link>
          }
        />
      </div>
    );
  }

  if (loadState === 'error') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <Notice tone="danger" title={t('loadError')}>
          <p>{loadError ?? tErrors('generic')}</p>
          {loadRef ? (
            <p className="mono mt-2 text-xs">
              {tCommon('errorReference')}: {loadRef}
            </p>
          ) : null}
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void loadFirst(actionFilter)}>
            {tCommon('retry')}
          </button>
        </Notice>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 md:py-14">
      <PageHeading
        title={t('title')}
        lead={t('lead')}
        actions={
          <Link href="/admin/reports" className="btn btn-secondary btn-sm">
            <ArrowLeft aria-hidden size={15} strokeWidth={1.5} />
            {t('reportsLink')}
          </Link>
        }
      />

      <form onSubmit={applyFilter} className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="w-full sm:max-w-sm">
          <label htmlFor="audit-action" className="label">
            {t('filterLabel')}
          </label>
          <select
            id="audit-action"
            className="select"
            value={actionDraft}
            onChange={(event) => setActionDraft(event.target.value)}
          >
            <option value="">{t('filterAll')}</option>
            {AUDIT_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary sm:mb-[1px]">
          {t('filterApply')}
        </button>
      </form>

      {items.length === 0 ? (
        <EmptyState icon={ScrollText} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full border-collapse text-left text-[0.875rem]">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  {t('when')}
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  {t('action')}
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  {t('actor')}
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  {t('subject')}
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  {t('metadata')}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b border-line align-top last:border-b-0">
                  <td className="whitespace-nowrap px-3 py-2.5 text-stone">
                    {formatDateTime(item.createdAt, locale)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="mono text-xs font-semibold">{item.action}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="mono block text-xs">{item.actorId ? item.actorId.slice(0, 8) : t('actorSystem')}</span>
                    {item.actorRole ? <span className="badge mt-1">{item.actorRole}</span> : null}
                  </td>
                  <td className="px-3 py-2.5">
                    {item.subjectType || item.subjectId ? (
                      <>
                        <span className="block text-xs font-semibold">{item.subjectType ?? '—'}</span>
                        <span className="mono block text-xs text-stone">
                          {item.subjectId ? item.subjectId.slice(0, 8) : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-stone">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {item.metadata ? (
                      <code className="mono block max-w-[22rem] break-words text-xs text-stone">
                        {JSON.stringify(item.metadata)}
                      </code>
                    ) : (
                      <span className="text-stone">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextCursor ? (
        <div className="mt-6 flex justify-center">
          <button type="button" className="btn btn-secondary" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? tCommon('loading') : t('loadMore')}
          </button>
        </div>
      ) : null}

      {loadError && loadState === 'ready' ? (
        <div className="mt-4">
          <Notice tone="danger">{loadError}</Notice>
        </div>
      ) : null}
    </div>
  );
}
