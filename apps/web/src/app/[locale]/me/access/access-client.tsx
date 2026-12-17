'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Inbox,
  Send,
  ShieldOff,
  UserRound,
  X,
} from 'lucide-react';
import { handleSchema, type AccessOverview, type BlockedUser } from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { formatDateTime } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { useToast } from '@/components/providers';
import { EmptyState, Notice, PageHeading } from '@/components/ui';

type LoadState = 'loading' | 'anonymous' | 'ready' | 'error';

export function AccessClient() {
  const t = useTranslations('access');
  const tCommon = useTranslations('common');
  const tLabels = useTranslations('labels');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const { notify } = useToast();
  const { message, validationKey } = useErrorCopy();

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadRef, setLoadRef] = useState<string | null>(null);
  const [overview, setOverview] = useState<AccessOverview | null>(null);
  const [blocks, setBlocks] = useState<BlockedUser[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [blockHandle, setBlockHandle] = useState('');
  const [blockError, setBlockError] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);

  const load = useCallback(async () => {
    try {
      const [access, blocked] = await Promise.all([
        apiFetch<AccessOverview>('/me/access'),
        apiFetch<{ items: BlockedUser[] }>('/me/blocks'),
      ]);
      setOverview(access);
      setBlocks(blocked.items);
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

  async function decide(id: string, action: 'approve' | 'deny' | 'revoke') {
    setActionError(null);
    setBusyId(id);
    try {
      await apiFetch(`/access-requests/${id}/${action}`, { method: 'POST' });
      notify(action === 'approve' ? t('approvedDone') : action === 'deny' ? t('deniedDone') : t('revokedDone'), 'success');
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusyId(null);
    }
  }

  async function blockUser(payload: { userId?: string; handle?: string }, id: string) {
    setActionError(null);
    setBusyId(id);
    try {
      await apiFetch('/me/blocks', { method: 'POST', body: payload });
      notify(t('blockedDone'), 'success');
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusyId(null);
    }
  }

  async function unblock(userId: string) {
    setActionError(null);
    setBusyId(userId);
    try {
      await apiFetch(`/me/blocks/${userId}`, { method: 'DELETE' });
      notify(t('unblockedDone'), 'success');
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusyId(null);
    }
  }

  async function onBlockSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBlockError(null);
    const parsed = handleSchema.safeParse(blockHandle.trim().toLowerCase());
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setBlockError(validationKey(issue?.message));
      return;
    }
    setBlocking(true);
    try {
      await apiFetch('/me/blocks', { method: 'POST', body: { handle: parsed.data } });
      setBlockHandle('');
      notify(t('blockedDone'), 'success');
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setBlockError(message(error));
    } finally {
      setBlocking(false);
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

  if (loadState === 'error' || !overview) {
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

  const incoming = overview.incoming;
  const outgoing = overview.outgoing;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 md:py-14">
      <PageHeading title={t('title')} lead={t('lead')} />

      {actionError ? (
        <div className="mb-6">
          <Notice tone="danger">{actionError}</Notice>
        </div>
      ) : null}

      <div className="space-y-8">
        {/* Incoming */}
        <section aria-labelledby="incoming-heading">
          <h2 id="incoming-heading" className="mb-4 text-[1.375rem]">
            {t('incomingTitle')}
          </h2>
          {incoming.length === 0 ? (
            <EmptyState icon={Inbox} title={t('incomingTitle')} body={t('incomingEmpty')} />
          ) : (
            <ul className="space-y-3">
              {incoming.map((req) => (
                <li key={req.id} className="card p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="eyebrow mb-1">{t('from')}</p>
                      <p className="font-semibold">
                        {req.requester.handle ? (
                          <Link href={`/p/${req.requester.handle}`} className="link">
                            {req.requester.label}
                          </Link>
                        ) : (
                          req.requester.label
                        )}
                        {req.requester.handle ? (
                          <span className="mono ml-2 text-xs text-stone">@{req.requester.handle}</span>
                        ) : null}
                      </p>
                      <p className="t-small mt-1 text-stone">
                        {req.status === 'PENDING' ? t('statusPending') : null}
                        {t('sentOn')}: {formatDateTime(req.createdAt, locale)}
                        {req.decidedAt ? (
                          <>
                            {' · '}
                            {t('decidedOn')}: {formatDateTime(req.decidedAt, locale)}
                          </>
                        ) : null}
                      </p>
                    </div>
                    <span
                      className={`badge ${
                        req.status === 'APPROVED'
                          ? 'badge-success'
                          : req.status === 'PENDING'
                            ? 'badge-ochre'
                            : 'badge'
                      }`}
                    >
                      {tLabels(`accessStatus.${req.status}`)}
                    </span>
                  </div>

                  <div className="mt-3 rounded-field border border-line bg-paper/60 px-3 py-2">
                    <p className="eyebrow mb-1">{t('message')}</p>
                    <p className="t-small">{req.message ?? t('noMessage')}</p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {req.status === 'PENDING' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === req.id}
                          onClick={() => void decide(req.id, 'approve')}
                        >
                          <Check aria-hidden size={15} strokeWidth={1.5} />
                          {t('approve')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busyId === req.id}
                          onClick={() => void decide(req.id, 'deny')}
                        >
                          <X aria-hidden size={15} strokeWidth={1.5} />
                          {t('deny')}
                        </button>
                      </>
                    ) : null}
                    {req.status === 'APPROVED' ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyId === req.id}
                        onClick={() => void decide(req.id, 'revoke')}
                      >
                        <ShieldOff aria-hidden size={15} strokeWidth={1.5} />
                        {t('revoke')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-stone hover:text-danger"
                      disabled={busyId === req.id}
                      onClick={() => void blockUser({ userId: req.requester.userId }, req.id)}
                    >
                      <Ban aria-hidden size={15} strokeWidth={1.5} />
                      {t('block')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Outgoing */}
        <section aria-labelledby="outgoing-heading">
          <h2 id="outgoing-heading" className="mb-4 text-[1.375rem]">
            {t('outgoingTitle')}
          </h2>
          {outgoing.length === 0 ? (
            <EmptyState icon={Send} title={t('outgoingTitle')} body={t('outgoingEmpty')} />
          ) : (
            <ul className="space-y-3">
              {outgoing.map((req) => (
                <li key={req.id} className="card p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="eyebrow mb-1">{t('to')}</p>
                      <p className="font-semibold">
                        <Link href={`/p/${req.profile.handle}`} className="link">
                          {req.profile.displayName ?? `@${req.profile.handle}`}
                        </Link>
                        <span className="mono ml-2 text-xs text-stone">@{req.profile.handle}</span>
                      </p>
                      <p className="t-small mt-1 text-stone">
                        {req.status === 'PENDING' ? t('statusPending') : null}
                        {t('sentOn')}: {formatDateTime(req.createdAt, locale)}
                        {req.decidedAt ? (
                          <>
                            {' · '}
                            {t('decidedOn')}: {formatDateTime(req.decidedAt, locale)}
                          </>
                        ) : null}
                      </p>
                    </div>
                    <span
                      className={`badge ${
                        req.status === 'APPROVED'
                          ? 'badge-success'
                          : req.status === 'PENDING'
                            ? 'badge-ochre'
                            : 'badge'
                      }`}
                    >
                      {tLabels(`accessStatus.${req.status}`)}
                    </span>
                  </div>
                  {req.message ? (
                    <div className="mt-3 rounded-field border border-line bg-paper/60 px-3 py-2">
                      <p className="eyebrow mb-1">{t('message')}</p>
                      <p className="t-small">{req.message}</p>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Blocks */}
        <section aria-labelledby="block-heading" className="card p-5 sm:p-6">
          <h2 id="block-heading" className="text-[1.375rem]">
            {t('blockTitle')}
          </h2>
          <p className="t-small mt-1 max-w-2xl text-stone">{t('blockHelp')}</p>

          <form onSubmit={onBlockSubmit} noValidate className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="flex-1">
              <label htmlFor="block-handle" className="label">
                {t('blockHandleLabel')}
              </label>
              <input
                id="block-handle"
                type="text"
                className="input mono"
                placeholder={t('blockHandlePlaceholder')}
                autoCapitalize="none"
                spellCheck={false}
                maxLength={30}
                value={blockHandle}
                onChange={(event) => {
                  setBlockHandle(event.target.value.toLowerCase());
                  setBlockError(null);
                }}
                aria-invalid={blockError ? true : undefined}
              />
              {blockError ? (
                <p role="alert" className="field-error">
                  {blockError}
                </p>
              ) : null}
            </div>
            <button type="submit" className="btn btn-secondary sm:mt-[1.55rem]" disabled={blocking}>
              <Ban aria-hidden size={15} strokeWidth={1.5} />
              {t('blockSubmit')}
            </button>
          </form>

          <hr className="rule my-5" />

          <h3 className="text-[1.125rem]">{t('blockedTitle')}</h3>
          {blocks.length === 0 ? (
            <p className="t-small mt-2 text-stone">{t('blockedEmpty')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {blocks.map((block) => (
                <li key={block.userId} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {block.handle ? (
                        <Link href={`/p/${block.handle}`} className="link">
                          {block.label}
                        </Link>
                      ) : (
                        block.label
                      )}
                      {block.handle ? <span className="mono ml-2 text-xs text-stone">@{block.handle}</span> : null}
                    </p>
                    <p className="t-small text-stone">
                      {t('blockedOn')}: {formatDateTime(block.blockedAt, locale)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === block.userId}
                    onClick={() => void unblock(block.userId)}
                  >
                    {t('unblock')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
