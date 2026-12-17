'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Download,
  FileText,
  LogOut,
  MonitorSmartphone,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import {
  deleteAccountSchema,
  type ExportPayload,
  type SessionItem,
} from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { formatDateTime } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { useSession, useToast } from '@/components/providers';
import { EmptyState, Notice, PageHeading } from '@/components/ui';

type LoadState = 'loading' | 'anonymous' | 'ready' | 'error';

interface DeletionStatus {
  deletionScheduledAt: string | null;
  gracePeriodDays: number;
}

export function PrivacyClient() {
  const t = useTranslations('myPrivacy');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const { notify } = useToast();
  const { setMe } = useSession();
  const { message, validationKey } = useErrorCopy();

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadRef, setLoadRef] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [deletion, setDeletion] = useState<DeletionStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [sessionList, deletionStatus] = await Promise.all([
        apiFetch<{ items: SessionItem[] }>('/auth/sessions'),
        apiFetch<DeletionStatus>('/me/deletion'),
      ]);
      setSessions(sessionList.items);
      setDeletion(deletionStatus);
      setLoadState('ready');
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setLoadError(message(error));
      if (isApiError(error) && error.requestId) setLoadRef(error.requestId);
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function signedOut() {
    setMe(null);
    setLoadState('anonymous');
  }

  async function downloadExport() {
    setExportError(null);
    setExporting(true);
    try {
      const data = await apiFetch<ExportPayload>('/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'george-export.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(t('exportDone'), 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        signedOut();
        return;
      }
      setExportError(message(error));
    } finally {
      setExporting(false);
    }
  }

  async function revokeSession(session: SessionItem) {
    setActionError(null);
    setBusy(session.id);
    try {
      await apiFetch(`/auth/sessions/${session.id}`, { method: 'DELETE' });
      if (session.current) {
        signedOut();
        return;
      }
      notify(t('sessionRevoked'), 'success');
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        signedOut();
        return;
      }
      setActionError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function signOutEverywhere() {
    if (!window.confirm(t('signOutEverywhereConfirm'))) return;
    setActionError(null);
    setBusy('all');
    try {
      await apiFetch('/auth/logout-all', { method: 'POST' });
      notify(t('signOutEverywhereDone'), 'success');
      signedOut();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        signedOut();
        return;
      }
      setActionError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function requestDeletion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeleteError(null);
    const parsed = deleteAccountSchema.safeParse({ confirm: confirmText });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setDeleteError(validationKey(issue?.message));
      return;
    }
    setBusy('delete');
    try {
      await apiFetch('/me/deletion', { method: 'POST', body: parsed.data });
      notify(t('deletionRequested'), 'success');
      signedOut();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        signedOut();
        return;
      }
      setDeleteError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function cancelDeletion() {
    setDeleteError(null);
    setBusy('cancel');
    try {
      await apiFetch('/me/deletion', { method: 'DELETE' });
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        signedOut();
        return;
      }
      setDeleteError(message(error));
    } finally {
      setBusy(null);
    }
  }

  if (loadState === 'loading') {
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
          body={t('signInRequired')}
          action={
            <Link href="/signin" className="btn btn-primary">
              {tCommon('signIn')}
            </Link>
          }
        />
      </div>
    );
  }

  if (loadState === 'error' || !deletion) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <Notice tone="danger" title={t('errorLoad')}>
          <p>{loadError ?? tErrors('generic')}</p>
          {loadRef ? (
            <p className="mono mt-2 text-xs">
              {tCommon('errorReference')}: {loadRef}
            </p>
          ) : null}
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void load()}>
            {tCommon('retry')}
          </button>
        </Notice>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 md:py-14">
      <PageHeading title={t('title')} lead={t('lead')} />

      {actionError ? (
        <div className="mb-6">
          <Notice tone="danger">{actionError}</Notice>
        </div>
      ) : null}

      {deletion.deletionScheduledAt ? (
        <div className="mb-6">
          <Notice tone="warn" title={t('deletionPendingTitle')}>
            <p>
              {t('deletionScheduled', {
                date: formatDateTime(deletion.deletionScheduledAt, locale),
              })}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-3"
              disabled={busy !== null}
              onClick={() => void cancelDeletion()}
            >
              {t('deletionCancel')}
            </button>
            {deleteError ? (
              <p role="alert" className="field-error">
                {deleteError}
              </p>
            ) : null}
          </Notice>
        </div>
      ) : null}

      <div className="space-y-6">
        {/* Notice */}
        <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-field border border-line bg-paper text-forest"
          >
            <FileText size={20} strokeWidth={1.5} />
          </span>
          <div>
            <h2 className="text-[1.3rem]">{t('noticeTitle')}</h2>
            <p className="t-small mt-1 text-stone">{t('noticeBody')}</p>
            <Link href="/privacy" className="link mt-2 inline-block text-[0.9375rem]">
              {t('noticeLink')}
            </Link>
          </div>
        </section>

        {/* Export */}
        <section className="card p-5 sm:p-6" aria-labelledby="export-heading">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-2xl">
              <h2 id="export-heading" className="text-[1.3rem]">
                {t('exportTitle')}
              </h2>
              <p className="t-small mt-1 text-stone">{t('exportBody')}</p>
              <p className="hint">{t('exportNote')}</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary shrink-0"
              disabled={exporting}
              onClick={() => void downloadExport()}
            >
              <Download aria-hidden size={16} strokeWidth={1.5} />
              {exporting ? t('exporting') : t('exportButton')}
            </button>
          </div>
          {exportError ? (
            <p role="alert" className="field-error mt-3">
              {exportError}
            </p>
          ) : null}
        </section>

        {/* Sessions */}
        <section className="card p-5 sm:p-6" aria-labelledby="sessions-heading">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-2xl">
              <h2 id="sessions-heading" className="text-[1.3rem]">
                {t('sessionsTitle')}
              </h2>
              <p className="t-small mt-1 text-stone">{t('sessionsBody')}</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm shrink-0"
              disabled={busy !== null || sessions.length === 0}
              onClick={() => void signOutEverywhere()}
            >
              <LogOut aria-hidden size={15} strokeWidth={1.5} />
              {t('signOutEverywhere')}
            </button>
          </div>

          {sessions.length === 0 ? (
            <p className="t-small mt-4 text-stone">{tCommon('loading')}</p>
          ) : (
            <ul className="mt-5 divide-y divide-line">
              {sessions.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      <MonitorSmartphone aria-hidden size={16} strokeWidth={1.5} className="text-forest" />
                      {session.current ? (
                        <span>{t('sessionCurrent')}</span>
                      ) : (
                        <span className="mono text-sm">#{session.id.slice(0, 8)}</span>
                      )}
                      {session.current ? <span className="badge badge-forest">{t('sessionCurrent')}</span> : null}
                    </p>
                    <p className="t-small mt-1 text-stone">
                      {t('sessionCreated')}: {formatDateTime(session.createdAt, locale)}
                      {' · '}
                      {t('sessionLastSeen')}: {formatDateTime(session.lastSeenAt, locale)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-stone hover:text-danger"
                    disabled={busy !== null}
                    onClick={() => void revokeSession(session)}
                  >
                    {t('sessionRevoke')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Deletion */}
        <section className="card border-danger/50 p-5 sm:p-6" aria-labelledby="deletion-heading">
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-field border border-danger/50 bg-paper text-danger"
            >
              <ShieldAlert size={20} strokeWidth={1.5} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="deletion-heading" className="text-[1.3rem]">
                {t('deletionTitle')}
              </h2>
              <p className="t-small mt-1 text-stone">{t('deletionBody')}</p>
              <p className="t-small mt-2 flex items-start gap-1.5 text-stone">
                <CalendarClock aria-hidden size={15} strokeWidth={1.5} className="mt-0.5 shrink-0" />
                <span>{t('deletionGrace', { days: deletion.gracePeriodDays })}</span>
              </p>

              <form onSubmit={requestDeletion} noValidate className="mt-4 max-w-sm space-y-2">
                <label htmlFor="delete-confirm" className="label">
                  {t('deletionConfirmLabel')}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <input
                    id="delete-confirm"
                    type="text"
                    className="input mono"
                    placeholder={t('deletionConfirmPlaceholder')}
                    autoComplete="off"
                    spellCheck={false}
                    value={confirmText}
                    onChange={(event) => {
                      setConfirmText(event.target.value);
                      setDeleteError(null);
                    }}
                    aria-invalid={deleteError ? true : undefined}
                  />
                  <button type="submit" className="btn btn-danger shrink-0" disabled={busy !== null}>
                    {busy === 'delete' ? t('deletionRequesting') : t('deletionRequest')}
                  </button>
                </div>
                {deleteError ? (
                  <p role="alert" className="field-error">
                    {deleteError}
                  </p>
                ) : null}
              </form>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
