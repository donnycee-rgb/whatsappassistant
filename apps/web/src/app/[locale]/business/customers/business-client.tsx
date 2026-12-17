'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Mail,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import {
  customerSchema,
  phoneSchema,
  type BusinessOverview,
  type CustomerItem,
  type CustomerInput,
} from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { formatDate } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { useToast } from '@/components/providers';
import { EmptyState, Notice, PageHeading } from '@/components/ui';

type LoadState = 'loading' | 'anonymous' | 'ready' | 'error';

interface CustomerDraft {
  id: string | null;
  name: string;
  phone: string;
  notes: string;
  consentGiven: boolean;
  consentSource: string;
}

const EMPTY_DRAFT: CustomerDraft = {
  id: null,
  name: '',
  phone: '',
  notes: '',
  consentGiven: false,
  consentSource: '',
};

export function BusinessClient() {
  const t = useTranslations('business');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const tLabels = useTranslations('labels');
  const locale = useLocale();
  const { notify } = useToast();
  const { message, validationKey } = useErrorCopy();

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadRef, setLoadRef] = useState<string | null>(null);
  const [overview, setOverview] = useState<BusinessOverview | null>(null);
  const [selectedBusiness, setSelectedBusiness] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [draft, setDraft] = useState<CustomerDraft>(EMPTY_DRAFT);
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [invitePhone, setInvitePhone] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);

  const load = useCallback(async (business?: string) => {
    try {
      const query = business ? `?business=${encodeURIComponent(business)}` : '';
      const data = await apiFetch<BusinessOverview>(`/business/customers${query}`);
      setOverview(data);
      setSelectedBusiness(data.membership?.handle);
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

  function queryFor(handle: string | undefined): string {
    return handle ? `?business=${encodeURIComponent(handle)}` : '';
  }

  function clearDraft() {
    setDraft(EMPTY_DRAFT);
    setDraftErrors({});
    setFormError(null);
    setFormOpen(false);
  }

  function startEdit(customer: CustomerItem) {
    setDraft({
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      notes: customer.notes ?? '',
      consentGiven: customer.consentGiven,
      consentSource: customer.consentSource ?? '',
    });
    setDraftErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function serverFieldErrors(fields: Record<string, string>): Record<string, string> {
    const mapped: Record<string, string> = {};
    for (const [path, key] of Object.entries(fields)) {
      mapped[path] = validationKey(key);
    }
    return mapped;
  }

  async function saveCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setDraftErrors({});

    const candidate: CustomerInput = {
      name: draft.name.trim(),
      phone: draft.phone.trim(),
      ...(draft.notes.trim().length > 0 ? { notes: draft.notes.trim() } : {}),
      consentGiven: draft.consentGiven,
      ...(draft.consentSource.trim().length > 0 ? { consentSource: draft.consentSource.trim() } : {}),
    };
    const parsed = customerSchema.safeParse(candidate);
    if (!parsed.success) {
      const mapped: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join('.') || 'name';
        if (!(path in mapped)) mapped[path] = validationKey(issue.message);
      }
      setDraftErrors(mapped);
      return;
    }

    const editingId = draft.id;
    setBusy(editingId ?? 'new');
    try {
      if (editingId) {
        await apiFetch(`/business/customers/${editingId}${queryFor(selectedBusiness)}`, {
          method: 'PUT',
          body: parsed.data,
        });
        notify(t('customerUpdated'), 'success');
      } else {
        await apiFetch(`/business/customers${queryFor(selectedBusiness)}`, {
          method: 'POST',
          body: parsed.data,
        });
        notify(t('customerAdded'), 'success');
      }
      clearDraft();
      await load(selectedBusiness);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      if (isApiError(error) && error.code === 'VALIDATION_ERROR') {
        setDraftErrors(serverFieldErrors(error.fields));
        setFormError(tErrors('validation'));
      } else {
        setFormError(message(error));
      }
    } finally {
      setBusy(null);
    }
  }

  async function removeCustomer(customer: CustomerItem) {
    if (!window.confirm(t('deleteCustomerConfirm', { name: customer.name }))) return;
    setActionError(null);
    setBusy(customer.id);
    try {
      await apiFetch(`/business/customers/${customer.id}${queryFor(selectedBusiness)}`, { method: 'DELETE' });
      notify(t('customerDeleted'), 'success');
      if (draft.id === customer.id) clearDraft();
      await load(selectedBusiness);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function inviteStaff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError(null);
    const parsed = phoneSchema.safeParse(invitePhone.trim());
    if (!parsed.success) {
      setInviteError(validationKey(parsed.error.issues[0]?.message));
      return;
    }
    setBusy('invite');
    try {
      await apiFetch(`/business/invites${queryFor(selectedBusiness)}`, {
        method: 'POST',
        body: { phone: parsed.data },
      });
      setInvitePhone('');
      notify(t('teamInviteSent'), 'success');
      await load(selectedBusiness);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setInviteError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function revokeInvite(id: string) {
    setActionError(null);
    setBusy(id);
    try {
      await apiFetch(`/business/invites/${id}`, { method: 'DELETE' });
      notify(t('teamInviteRevoked'), 'success');
      await load(selectedBusiness);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function respondInvite(id: string, decision: 'accept' | 'decline') {
    setActionError(null);
    setBusy(`invite-${id}`);
    try {
      await apiFetch(`/business/invites/${id}/${decision}`, { method: 'POST' });
      notify(decision === 'accept' ? t('invitationAccepted') : t('invitationDeclined'), 'success');
      await load(selectedBusiness);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function removeStaff(memberUserId: string, label: string) {
    if (!window.confirm(t('teamRemoveConfirm', { name: label }))) return;
    setActionError(null);
    setBusy(memberUserId);
    try {
      await apiFetch(`/business/members/${memberUserId}${queryFor(selectedBusiness)}`, { method: 'DELETE' });
      notify(t('teamRemoved'), 'success');
      await load(selectedBusiness);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setLoadState('anonymous');
        return;
      }
      setActionError(message(error));
    } finally {
      setBusy(null);
    }
  }

  if (loadState === 'loading') {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6" role="status" aria-live="polite">
        <p className="text-stone">{t('loading')}</p>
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
        <Notice tone="danger" title={t('loadError')}>
          <p>{loadError ?? tErrors('generic')}</p>
          {loadRef ? (
            <p className="mono mt-2 text-xs">
              {tCommon('errorReference')}: {loadRef}
            </p>
          ) : null}
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void load(selectedBusiness)}>
            {tCommon('retry')}
          </button>
        </Notice>
      </div>
    );
  }

  const hasBusiness = overview.hasBusinessProfile || overview.memberships.length > 0;
  const canManage = overview.membership?.canManage === true;
  const membership = overview.membership;

  const invitationsSection =
    overview.myInvitations.length > 0 ? (
      <section className="card p-5 sm:p-6" aria-labelledby="invitations-heading">
        <h2 id="invitations-heading" className="flex items-center gap-2 text-[1.3rem]">
          <Mail aria-hidden size={19} strokeWidth={1.5} className="text-forest" />
          {t('invitationsTitle')}
        </h2>
        <ul className="mt-4 divide-y divide-line">
          {overview.myInvitations.map((invite) => (
            <li
              key={invite.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <p className="font-semibold">
                  {t('invitationFrom')}:{' '}
                  <Link href={`/p/${invite.business.handle}`} className="link">
                    {invite.business.displayName ?? `@${invite.business.handle}`}
                  </Link>
                </p>
                <p className="t-small text-stone">
                  @{invite.business.handle} · {formatDate(invite.createdAt, locale)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy === `invite-${invite.id}`}
                  onClick={() => void respondInvite(invite.id, 'accept')}
                >
                  {t('invitationAccept')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy === `invite-${invite.id}`}
                  onClick={() => void respondInvite(invite.id, 'decline')}
                >
                  {t('invitationDecline')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 md:py-14">
      <PageHeading title={t('title')} lead={t('lead')} />

      {actionError ? (
        <div className="mb-6">
          <Notice tone="danger">{actionError}</Notice>
        </div>
      ) : null}

      <div className="space-y-6">
        {invitationsSection}

        {!hasBusiness ? (
          <EmptyState
            icon={Briefcase}
            title={t('noBusinessTitle')}
            body={t('noBusinessBody')}
            action={
              <Link href="/me" className="btn btn-primary">
                {t('noBusinessPersonalAction')}
              </Link>
            }
          />
        ) : (
          <>
            {overview.memberships.length > 1 ? (
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[14rem]">
                  <label htmlFor="business-select" className="label">
                    {t('selectBusiness')}
                  </label>
                  <select
                    id="business-select"
                    className="select"
                    value={selectedBusiness ?? ''}
                    onChange={(event) => {
                      const handle = event.target.value;
                      setSelectedBusiness(handle);
                      void load(handle);
                    }}
                  >
                    {overview.memberships.map((item) => (
                      <option key={item.handle} value={item.handle}>
                        {item.displayName ?? `@${item.handle}`} ({tLabels(`membershipRole.${item.role}`)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}

            {membership && !canManage ? (
              <Notice tone="warn" title={tLabels('membershipRole.STAFF')}>
                <p>{t('ownerNote')}</p>
              </Notice>
            ) : null}

            {/* Customers */}
            <section aria-labelledby="customers-heading">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="customers-heading" className="text-[1.375rem]">
                    {t('customersTitle')}
                    {membership ? (
                      <span className="mono ml-2 align-middle text-xs font-normal text-stone">
                        @{membership.handle}
                      </span>
                    ) : null}
                  </h2>
                  <p className="t-small mt-1 text-stone">{t('customersCount', { count: overview.customers.length })}</p>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      if (formOpen) {
                        clearDraft();
                      } else {
                        setDraft(EMPTY_DRAFT);
                        setDraftErrors({});
                        setFormError(null);
                        setFormOpen(true);
                      }
                    }}
                  >
                    {formOpen ? <X aria-hidden size={15} strokeWidth={1.5} /> : <Plus aria-hidden size={15} strokeWidth={1.5} />}
                    {formOpen ? t('cancelEdit') : t('addCustomer')}
                  </button>
                ) : null}
              </div>

              <Notice tone="info" title={t('consentNoticeTitle')}>
                <p>{t('consentNoticeBody')}</p>
              </Notice>

              {canManage && formOpen ? (
                <form onSubmit={saveCustomer} noValidate className="card mt-4 space-y-4 p-5 sm:p-6">
                  <h3 className="text-[1.125rem]">{draft.id ? t('editCustomer') : t('addCustomer')}</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="customer-name" className="label">
                        {t('customerName')}
                      </label>
                      <input
                        id="customer-name"
                        type="text"
                        className="input"
                        placeholder={t('customerNamePlaceholder')}
                        maxLength={80}
                        value={draft.name}
                        onChange={(event) => {
                          setDraft({ ...draft, name: event.target.value });
                          setDraftErrors((current) => ({ ...current, name: '' }));
                        }}
                        aria-invalid={draftErrors.name ? true : undefined}
                      />
                      {draftErrors.name ? (
                        <p role="alert" className="field-error">
                          {draftErrors.name}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <label htmlFor="customer-phone" className="label">
                        {t('customerPhone')}
                      </label>
                      <input
                        id="customer-phone"
                        type="tel"
                        className="input"
                        placeholder={t('customerPhonePlaceholder')}
                        maxLength={20}
                        value={draft.phone}
                        onChange={(event) => {
                          setDraft({ ...draft, phone: event.target.value });
                          setDraftErrors((current) => ({ ...current, phone: '' }));
                        }}
                        aria-invalid={draftErrors.phone ? true : undefined}
                      />
                      {draftErrors.phone ? (
                        <p role="alert" className="field-error">
                          {draftErrors.phone}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="customer-notes" className="label">
                      {t('customerNotes')} <span className="font-normal text-stone">({tCommon('optional')})</span>
                    </label>
                    <textarea
                      id="customer-notes"
                      className="textarea"
                      rows={3}
                      placeholder={t('customerNotesPlaceholder')}
                      maxLength={1000}
                      value={draft.notes}
                      onChange={(event) => {
                        setDraft({ ...draft, notes: event.target.value });
                        setDraftErrors((current) => ({ ...current, notes: '' }));
                      }}
                      aria-invalid={draftErrors.notes ? true : undefined}
                    />
                    {draftErrors.notes ? (
                      <p role="alert" className="field-error">
                        {draftErrors.notes}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label className="flex items-start gap-2 text-[0.9375rem]">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 accent-[var(--c-forest)]"
                        checked={draft.consentGiven}
                        onChange={(event) => {
                          setDraft({ ...draft, consentGiven: event.target.checked });
                          setDraftErrors((current) => ({ ...current, consentGiven: '', consentSource: '' }));
                        }}
                        aria-invalid={draftErrors.consentGiven ? true : undefined}
                      />
                      <span>{t('consentGiven')}</span>
                    </label>
                    {draftErrors.consentGiven ? (
                      <p role="alert" className="field-error">
                        {draftErrors.consentGiven}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor="customer-source" className="label">
                      {t('consentSourceLabel')}
                    </label>
                    <input
                      id="customer-source"
                      type="text"
                      className="input"
                      placeholder={t('consentSourcePlaceholder')}
                      maxLength={80}
                      value={draft.consentSource}
                      onChange={(event) => {
                        setDraft({ ...draft, consentSource: event.target.value });
                        setDraftErrors((current) => ({ ...current, consentSource: '' }));
                      }}
                      aria-invalid={draftErrors.consentSource ? true : undefined}
                    />
                    {draftErrors.consentSource ? (
                      <p role="alert" className="field-error">
                        {draftErrors.consentSource}
                      </p>
                    ) : null}
                  </div>
                  {formError ? (
                    <Notice tone="danger">{formError}</Notice>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                      {t('saveCustomer')}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={clearDraft}>
                      {t('cancelEdit')}
                    </button>
                  </div>
                </form>
              ) : null}

              {overview.customers.length === 0 ? (
                <div className="mt-4">
                  <EmptyState icon={UserRound} title={t('customersTitle')} body={t('customersEmpty')} />
                </div>
              ) : (
                <ul className="mt-4 space-y-3">
                  {overview.customers.map((customer) => (
                    <li key={customer.id} className="card p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold">{customer.name}</p>
                          <p className="mono text-sm text-stone">{customer.phone}</p>
                          {customer.notes ? <p className="t-small mt-2">{customer.notes}</p> : null}
                          <p className="t-small mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-stone">
                            {customer.consentGiven ? (
                              <span className="inline-flex items-center gap-1 text-success">
                                <CheckCircle2 aria-hidden size={14} strokeWidth={1.5} />
                                {t('consentRecorded')}
                                {customer.consentRecordedAt
                                  ? ` · ${formatDate(customer.consentRecordedAt, locale)}`
                                  : ''}
                              </span>
                            ) : (
                              <span>{t('consentNotRecorded')}</span>
                            )}
                            {customer.consentSource ? <span>{customer.consentSource}</span> : null}
                          </p>
                        </div>
                        {canManage ? (
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm px-2"
                              onClick={() => startEdit(customer)}
                              aria-label={`${t('editCustomer')}: ${customer.name}`}
                            >
                              <Pencil aria-hidden size={15} strokeWidth={1.5} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm px-2 text-stone hover:text-danger"
                              disabled={busy === customer.id}
                              onClick={() => void removeCustomer(customer)}
                              aria-label={`${t('deleteCustomer')}: ${customer.name}`}
                            >
                              <Trash2 aria-hidden size={15} strokeWidth={1.5} />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Team */}
            <section className="card p-5 sm:p-6" aria-labelledby="team-heading">
              <h2 id="team-heading" className="flex items-center gap-2 text-[1.3rem]">
                <ShieldCheck aria-hidden size={19} strokeWidth={1.5} className="text-forest" />
                {t('teamTitle')}
              </h2>
              <p className="t-small mt-1 max-w-2xl text-stone">{t('teamBody')}</p>

              {canManage ? (
                <form onSubmit={inviteStaff} noValidate className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-start">
                  <div className="flex-1">
                    <label htmlFor="invite-phone" className="label">
                      {t('teamInvitePhoneLabel')}
                    </label>
                    <input
                      id="invite-phone"
                      type="tel"
                      className="input"
                      placeholder={t('teamInvitePhonePlaceholder')}
                      maxLength={20}
                      value={invitePhone}
                      onChange={(event) => {
                        setInvitePhone(event.target.value);
                        setInviteError(null);
                      }}
                      aria-invalid={inviteError ? true : undefined}
                    />
                    {inviteError ? (
                      <p role="alert" className="field-error">
                        {inviteError}
                      </p>
                    ) : null}
                  </div>
                  <button type="submit" className="btn btn-secondary sm:mt-[1.55rem]" disabled={busy !== null}>
                    <UserPlus aria-hidden size={15} strokeWidth={1.5} />
                    {t('teamInvite')}
                  </button>
                </form>
              ) : null}

              <h3 className="eyebrow mt-6">{t('teamMembers')}</h3>
              {overview.members.length === 0 ? (
                <p className="t-small mt-2 text-stone">{t('teamEmpty')}</p>
              ) : (
                <ul className="mt-2 divide-y divide-line">
                  {overview.members.map((member) => (
                    <li
                      key={member.userId}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {member.handle ? (
                            <Link href={`/p/${member.handle}`} className="link">
                              {member.label}
                            </Link>
                          ) : (
                            member.label
                          )}
                          <span
                            className={`badge ml-2 ${member.role === 'OWNER' ? 'badge-forest' : 'badge'}`}
                          >
                            {member.role === 'OWNER' ? t('teamOwner') : t('teamStaff')}
                          </span>
                        </p>
                        <p className="t-small text-stone">
                          {member.joinedAt ? `${t('joinedOn')}: ${formatDate(member.joinedAt, locale)}` : null}
                        </p>
                      </div>
                      {canManage && member.role === 'STAFF' ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-stone hover:text-danger"
                          disabled={busy === member.userId}
                          onClick={() => void removeStaff(member.userId, member.label)}
                        >
                          {t('teamRemove')}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {canManage ? (
                <>
                  <h3 className="eyebrow mt-6">{t('teamInvites')}</h3>
                  {overview.invites.length === 0 ? (
                    <p className="t-small mt-2 text-stone">{t('teamInviteNone')}</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-line">
                      {overview.invites.map((invite) => (
                        <li
                          key={invite.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold">
                              {invite.invitee.label}
                              {invite.invitee.handle ? (
                                <span className="mono ml-2 text-xs font-normal text-stone">
                                  @{invite.invitee.handle}
                                </span>
                              ) : null}
                            </p>
                            <p className="t-small text-stone">
                              {formatDate(invite.createdAt, locale)} · {tLabels(`inviteStatus.${invite.status}`)}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy === invite.id}
                            onClick={() => void revokeInvite(invite.id)}
                          >
                            {t('teamInviteRevoke')}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : null}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
