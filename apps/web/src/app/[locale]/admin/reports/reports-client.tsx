'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Flag,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  ShieldOff,
  UserRound,
} from 'lucide-react';
import {
  adminReportResolveSchema,
  adminSuspendSchema,
  adminVerifyBusinessSchema,
  type Paginated,
  type ReportItem,
  type ReportStatus,
} from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { formatDateTime } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { useSession, useToast } from '@/components/providers';
import { EmptyState, Notice, PageHeading } from '@/components/ui';

type Filter = 'ALL' | ReportStatus;
type LoadState = 'waiting' | 'loading' | 'anonymous' | 'forbidden' | 'ready' | 'error';

const PAGE_LIMIT = 20;
const FILTERS: Filter[] = ['ALL', 'OPEN', 'RESOLVED', 'DISMISSED'];

export function ReportsClient() {
  const t = useTranslations('adminReports');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const { status, me } = useSession();
  const { message } = useErrorCopy();

  const [loadState, setLoadState] = useState<LoadState>('waiting');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadRef, setLoadRef] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [items, setItems] = useState<ReportItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    async (activeFilter: Filter, cursor?: string) => {
      const params = new URLSearchParams({ limit: String(PAGE_LIMIT) });
      if (activeFilter !== 'ALL') params.set('status', activeFilter);
      if (cursor) params.set('cursor', cursor);
      return apiFetch<Paginated<ReportItem>>(`/admin/reports?${params.toString()}`);
    },
    [],
  );

  const loadFirst = useCallback(
    async (activeFilter: Filter) => {
      setLoadState('loading');
      setLoadError(null);
      try {
        const page = await fetchPage(activeFilter);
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
    void loadFirst(filter);
    // Re-run only when the session identity or role changes, not on filter (handled below).
  }, [status, me?.user.id, me?.user.role]);

  function changeFilter(next: Filter) {
    setFilter(next);
    void loadFirst(next);
  }

  async function refresh() {
    try {
      const page = await fetchPage(filter);
      setItems(page.items);
      setNextCursor(page.nextCursor);
    } catch {
      // Keep the current list; the next action will surface any error.
    }
  }

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await fetchPage(filter, nextCursor);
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
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6" role="status" aria-live="polite">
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
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void loadFirst(filter)}>
            {tCommon('retry')}
          </button>
        </Notice>
      </div>
    );
  }

  const isAdmin = me?.user.role === 'ADMIN';
  const filterLabel = (value: Filter): string =>
    value === 'ALL'
      ? t('filterAll')
      : value === 'OPEN'
        ? t('filterOpen')
        : value === 'RESOLVED'
          ? t('filterResolved')
          : t('filterDismissed');

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 md:py-14">
      <PageHeading
        title={t('title')}
        lead={t('lead')}
        actions={
          <Link href="/admin/audit" className="btn btn-secondary btn-sm">
            <ScrollText aria-hidden size={15} strokeWidth={1.5} />
            {t('auditLink')}
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label={t('filterLabel')}>
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            className={`btn btn-sm ${filter === value ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={filter === value}
            onClick={() => changeFilter(value)}
          >
            {filterLabel(value)}
          </button>
        ))}
      </div>

      {!isAdmin ? (
        <div className="mb-6">
          <Notice tone="info">{t('adminOnly')}</Notice>
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon={Flag} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="space-y-4">
          {items.map((report) => (
            <ReportCard key={report.id} report={report} isAdmin={isAdmin} locale={locale} onChanged={refresh} />
          ))}
        </ul>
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

/* -------------------------------------------------------------------------- */
/* Report card                                                                */
/* -------------------------------------------------------------------------- */

function ReportCard({
  report,
  isAdmin,
  locale,
  onChanged,
}: {
  report: ReportItem;
  isAdmin: boolean;
  locale: string;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations('adminReports');
  const tLabels = useTranslations('labels');
  const { notify } = useToast();
  const { message, validationKey } = useErrorCopy();

  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const isOpen = report.status === 'OPEN';
  const profile = report.profile;

  async function run(key: string, action: () => Promise<string>): Promise<void> {
    setError(null);
    setBusy(key);
    try {
      const done = await action();
      notify(done, 'success');
      await onChanged();
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        window.location.reload();
        return;
      }
      setError(message(err));
    } finally {
      setBusy(null);
    }
  }

  function decide(outcome: 'RESOLVED' | 'DISMISSED') {
    const candidate = { outcome, ...(note.trim().length > 0 ? { note: note.trim() } : {}) };
    const parsed = adminReportResolveSchema.safeParse(candidate);
    if (!parsed.success) {
      setError(validationKey(parsed.error.issues[0]?.message));
      return;
    }
    void run(outcome === 'RESOLVED' ? 'resolve' : 'dismiss', async () => {
      await apiFetch(`/admin/reports/${report.id}/resolve`, { method: 'POST', body: parsed.data });
      setNote('');
      return outcome === 'RESOLVED' ? t('resolvedDone') : t('dismissedDone');
    });
  }

  function suspend() {
    const parsed = adminSuspendSchema.safeParse({ reason: reason.trim() });
    if (!parsed.success) {
      setError(validationKey(parsed.error.issues[0]?.message));
      return;
    }
    void run('suspend', async () => {
      await apiFetch(`/admin/profiles/${profile.id}/suspend`, { method: 'POST', body: parsed.data });
      setReason('');
      return t('suspendedDone');
    });
  }

  function restore() {
    void run('restore', async () => {
      await apiFetch(`/admin/profiles/${profile.id}/restore`, { method: 'POST' });
      return t('restoredDone');
    });
  }

  function verify(verified: boolean) {
    const parsed = adminVerifyBusinessSchema.safeParse({ verified });
    if (!parsed.success) {
      setError(validationKey(parsed.error.issues[0]?.message));
      return;
    }
    void run('verify', async () => {
      await apiFetch(`/admin/profiles/${profile.id}/verify-business`, { method: 'POST', body: parsed.data });
      return t('verifiedDone');
    });
  }

  return (
    <li className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow mb-1">{t('reportedProfile')}</p>
          <p className="text-[1.125rem] font-semibold">
            <Link href={`/p/${profile.handle}`} className="link">
              {profile.displayName}
            </Link>
            <span className="mono ml-2 text-xs font-normal text-stone">@{profile.handle}</span>
          </p>
          <p className="t-small mt-2 flex flex-wrap items-center gap-2 text-stone">
            <span className="badge">{tLabels(`profileType.${profile.type}`)}</span>
            <span
              className={`badge ${
                profile.status === 'SUSPENDED'
                  ? 'badge-danger'
                  : profile.status === 'PUBLISHED'
                    ? 'badge-success'
                    : 'badge'
              }`}
            >
              {tLabels(`profileStatus.${profile.status}`)}
            </span>
            {profile.verifiedBusiness ? (
              <span className="badge badge-forest">
                <BadgeCheck aria-hidden size={12} strokeWidth={1.5} />
                {tLabels('verifiedBusiness')}
              </span>
            ) : null}
          </p>
        </div>
        <span
          className={`badge ${
            report.status === 'OPEN' ? 'badge-ochre' : report.status === 'RESOLVED' ? 'badge-success' : 'badge'
          }`}
        >
          {tLabels(`reportStatus.${report.status}`)}
        </span>
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-2 text-[0.9375rem] sm:grid-cols-2">
        <div>
          <dt className="eyebrow">{t('reportedBy')}</dt>
          <dd>{report.reporter.label || t('anonymous')}</dd>
        </div>
        <div>
          <dt className="eyebrow">{t('reason')}</dt>
          <dd>{report.reason}</dd>
        </div>
        <div>
          <dt className="eyebrow">{t('reportedOn')}</dt>
          <dd>{formatDateTime(report.createdAt, locale)}</dd>
        </div>
        {report.resolvedAt ? (
          <div>
            <dt className="eyebrow">{t('reviewedOn')}</dt>
            <dd>{formatDateTime(report.resolvedAt, locale)}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-3 rounded-field border border-line bg-paper/60 px-3 py-2">
        <p className="eyebrow mb-1">{t('details')}</p>
        <p className="t-small">{report.details ?? t('noDetails')}</p>
      </div>

      {report.resolutionNote ? (
        <div className="mt-3 rounded-field border border-line bg-paper/60 px-3 py-2">
          <p className="eyebrow mb-1">{t('resolutionNote')}</p>
          <p className="t-small">{report.resolutionNote}</p>
        </div>
      ) : null}

      {error ? (
        <div className="mt-3">
          <Notice tone="danger">{error}</Notice>
        </div>
      ) : null}

      {isOpen ? (
        <div className="mt-4 rounded-field border border-line p-4">
          <h3 className="text-[1.05rem]">{t('resolveTitle')}</h3>
          <label htmlFor={`note-${report.id}`} className="label mt-3">
            {t('noteLabel')}
          </label>
          <textarea
            id={`note-${report.id}`}
            className="textarea"
            rows={2}
            maxLength={300}
            placeholder={t('notePlaceholder')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => decide('RESOLVED')}>
              {t('resolve')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => decide('DISMISSED')}>
              {t('dismiss')}
            </button>
          </div>
        </div>
      ) : null}

      {isAdmin ? (
        <div className="mt-4 space-y-4 rounded-field border border-line p-4">
          {profile.status === 'PUBLISHED' ? (
            <div>
              <h3 className="flex items-center gap-1.5 text-[1.05rem]">
                <ShieldAlert aria-hidden size={16} strokeWidth={1.5} className="text-danger" />
                {t('suspendTitle')}
              </h3>
              <p className="t-small mt-1 text-stone">{t('suspendBody')}</p>
              <label htmlFor={`suspend-${report.id}`} className="label mt-3">
                {t('suspendReasonLabel')}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id={`suspend-${report.id}`}
                  type="text"
                  className="input"
                  maxLength={200}
                  placeholder={t('suspendReasonPlaceholder')}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <button type="button" className="btn btn-danger btn-sm shrink-0" disabled={busy !== null} onClick={suspend}>
                  {t('suspend')}
                </button>
              </div>
            </div>
          ) : null}

          {profile.status === 'SUSPENDED' ? (
            <div>
              <h3 className="flex items-center gap-1.5 text-[1.05rem]">
                <RotateCcw aria-hidden size={16} strokeWidth={1.5} />
                {t('restoreTitle')}
              </h3>
              <p className="t-small mt-1 text-stone">{t('restoreBody')}</p>
              <button type="button" className="btn btn-secondary btn-sm mt-2" disabled={busy !== null} onClick={restore}>
                {t('restore')}
              </button>
            </div>
          ) : null}

          {profile.type === 'BUSINESS' ? (
            <div>
              <h3 className="text-[1.05rem]">{t('verifyTitle')}</h3>
              <p className="t-small mt-1 text-stone">{t('verifyBody')}</p>
              <button
                type="button"
                className="btn btn-secondary btn-sm mt-2"
                disabled={busy !== null}
                onClick={() => verify(!profile.verifiedBusiness)}
              >
                <BadgeCheck aria-hidden size={15} strokeWidth={1.5} />
                {profile.verifiedBusiness ? t('unverify') : t('verify')}
              </button>
            </div>
          ) : (
            <p className="t-small text-stone">{t('notBusiness')}</p>
          )}
        </div>
      ) : null}
    </li>
  );
}
