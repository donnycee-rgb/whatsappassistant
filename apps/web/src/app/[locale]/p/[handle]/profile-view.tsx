'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AtSign,
  BadgeCheck,
  Ban,
  Building2,
  Clock3,
  Flag,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import type { ContactType, LookupReportReason, VisibleContact, VisibleProfile, VisibleStatus } from '@george/shared';
import { LIMITS } from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { Link } from '@/i18n/navigation';
import { useSession, useToast } from '@/components/providers';

function contactHref(type: ContactType, value: string): string | null {
  const trimmed = value.trim();
  if (type === 'PHONE') return `tel:${trimmed.replace(/\s+/g, '')}`;
  if (type === 'WHATSAPP') {
    const digits = trimmed.replace(/[^\d]/g, '').replace(/^0/, '254');
    return digits.length >= 9 ? `https://wa.me/${digits}` : null;
  }
  if (type === 'EMAIL') return `mailto:${trimmed}`;
  if (type === 'WEBSITE' || type === 'SOCIAL') {
    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
  }
  return null;
}

function ContactIcon({ type }: { type: ContactType }) {
  const props = { size: 17, strokeWidth: 1.5, 'aria-hidden': true } as const;
  if (type === 'PHONE') return <Phone {...props} />;
  if (type === 'WHATSAPP') return <MessageCircle {...props} />;
  if (type === 'EMAIL') return <Mail {...props} />;
  if (type === 'WEBSITE') return <Globe {...props} />;
  return <AtSign {...props} />;
}

/**
 * Renders a profile from the server-provided anonymous view, then upgrades it
 * for signed-in viewers (owner or approved) by re-fetching through the same
 * visibility service. Fields the API omitted are never rendered.
 */
export function ProfileView({
  initial,
  handle,
  reportReasons,
}: {
  initial: VisibleProfile;
  handle: string;
  reportReasons: LookupReportReason[];
}) {
  const t = useTranslations('profile');
  const tLabels = useTranslations('labels');
  const tFields = useTranslations('fieldLabels');
  const tCommon = useTranslations('common');
  const { validationKey, message, reference } = useErrorCopy();
  const { status, me } = useSession();
  const { notify } = useToast();

  const [profile, setProfile] = useState<VisibleProfile | null>(initial);
  const [unavailable, setUnavailable] = useState(false);
  const [requestMessage, setRequestMessage] = useState('');
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReasonId, setReportReasonId] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [blocking, setBlocking] = useState(false);

  // Upgrade the anonymous SSR view once we know who is signed in.
  const upgradedFor = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'authenticated' || !me) return;
    if (upgradedFor.current === me.user.id) return;
    upgradedFor.current = me.user.id;
    let cancelled = false;
    apiFetch<VisibleProfile>(`/profiles/${encodeURIComponent(handle)}`)
      .then((result) => {
        if (!cancelled) setProfile(result);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (isApiError(error) && error.status === 404) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [status, me, handle, upgradedFor]);

  const submitAccessRequest = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = requestMessage.trim();
      if (trimmed.length > LIMITS.accessMessageMax) {
        setRequestError(validationKey('validation.access.message'));
        return;
      }
      setRequestError(null);
      setRequesting(true);
      try {
        await apiFetch(`/profiles/${encodeURIComponent(handle)}/access-requests`, {
          method: 'POST',
          body: trimmed.length > 0 ? { message: trimmed } : {},
        });
        setProfile((current) =>
          current ? { ...current, accessRequestStatus: 'PENDING', canRequestAccess: false } : current,
        );
        setRequestMessage('');
        notify(t('requestPending'), 'success');
      } catch (error) {
        setRequestError(message(error));
      } finally {
        setRequesting(false);
      }
    },
    [handle, message, notify, requestMessage, t, validationKey],
  );

  async function submitReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportReasonId) {
      setReportError(validationKey('validation.required'));
      return;
    }
    setReportError(null);
    setReporting(true);
    try {
      await apiFetch(`/profiles/${encodeURIComponent(handle)}/reports`, {
        method: 'POST',
        body: { reasonId: reportReasonId, ...(reportDetails.trim() ? { details: reportDetails.trim() } : {}) },
      });
      setReportOpen(false);
      setReportReasonId('');
      setReportDetails('');
      notify(t('reportSent'), 'success');
    } catch (error) {
      setReportError(message(error));
    } finally {
      setReporting(false);
    }
  }

  async function blockThisPerson() {
    if (!profile) return;
    const name = profile.displayName ?? t('fallbackName', { handle: profile.handle });
    if (!window.confirm(t('blockConfirm', { name }))) return;
    setBlocking(true);
    try {
      await apiFetch('/me/blocks', { method: 'POST', body: { handle: profile.handle } });
      notify(t('blockDone'), 'success');
    } catch (error) {
      notify(message(error), 'error');
    } finally {
      setBlocking(false);
    }
  }

  if (unavailable || !profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center sm:px-6">
        <span aria-hidden className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-stone">
          <Lock size={22} strokeWidth={1.5} />
        </span>
        <p className="eyebrow mb-2">@{handle}</p>
        <h1>{t('suspendedOrMissingTitle')}</h1>
        <p className="t-lead mt-3 text-stone">{t('suspendedOrMissingBody')}</p>
        <div className="mt-8 flex justify-center">
          <Link href="/search" className="btn btn-primary">
            {t('backToSearch')}
          </Link>
        </div>
      </div>
    );
  }

  const name = profile.displayName ?? t('fallbackName', { handle: profile.handle });
  const isOwner = profile.viewer === 'self';
  const isSignedIn = status === 'authenticated' && me !== null;
  const showBlock = isSignedIn && !isOwner && me.user.role === 'USER';

  const hasAnyDetail =
    profile.about ||
    (profile.services && profile.services.length > 0) ||
    (profile.organisations && profile.organisations.length > 0) ||
    profile.occupation ||
    profile.organisationType ||
    profile.location ||
    (profile.contacts && profile.contacts.length > 0);

  return (
    <article className="mx-auto max-w-5xl px-4 py-10 sm:px-6 md:py-14">
      <header className="border-b border-line pb-8">
        <p className="eyebrow mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono normal-case tracking-normal">@{profile.handle}</span>
          <span aria-hidden>·</span>
          <span>{tLabels(`profileType.${profile.type}`)}</span>
          {isOwner ? (
            <>
              <span aria-hidden>·</span>
              <span className="badge badge-forest">{t('ownerNote')}</span>
            </>
          ) : null}
        </p>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          {profile.photoUrl ? (
            <img
              src={profile.photoUrl}
              alt={t('photoAlt', { name })}
              width={128}
              height={128}
              referrerPolicy="no-referrer"
              className="h-28 w-28 shrink-0 rounded-card border border-line object-cover sm:h-32 sm:w-32"
            />
          ) : (
            <span
              aria-hidden
              className="flex h-28 w-28 shrink-0 items-center justify-center rounded-card border border-line bg-surface font-display text-[3rem] font-semibold text-forest sm:h-32 sm:w-32"
            >
              {name.replace(/^@/, '').charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <h1 className="break-words text-[2.1rem] leading-[1.1] sm:text-[2.6rem]">{name}</h1>
            {profile.headline ? <p className="t-lead mt-2 text-ink">{profile.headline}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {profile.verifiedBusiness ? (
                <span className="badge badge-forest">
                  <BadgeCheck aria-hidden size={14} strokeWidth={1.5} />
                  {t('verifiedBusiness')}
                </span>
              ) : null}
              {profile.verifiedPhone ? (
                <span className="badge">
                  <ShieldCheck aria-hidden size={14} strokeWidth={1.5} />
                  {t('verifiedPhone')}
                </span>
              ) : null}
              <span className="badge">
                {profile.type === 'BUSINESS' ? (
                  <Building2 aria-hidden size={14} strokeWidth={1.5} />
                ) : (
                  <UserRound aria-hidden size={14} strokeWidth={1.5} />
                )}
                {tLabels(`profileType.${profile.type}`)}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="mt-8 grid gap-10 md:grid-cols-[1.55fr_1fr]">
        <div className="space-y-8">
          {profile.activeStatus ? <StatusBlock status={profile.activeStatus} label={t('activeStatus')} /> : null}

          {profile.about ? (
            <section aria-labelledby="about-heading">
              <h2 id="about-heading" className="text-[1.375rem]">
                {t('about')}
              </h2>
              <p className="mt-3 whitespace-pre-line text-[1.0625rem] leading-relaxed">{profile.about}</p>
            </section>
          ) : null}

          {profile.services && profile.services.length > 0 ? (
            <section aria-labelledby="services-heading">
              <h2 id="services-heading" className="text-[1.375rem]">
                {t('services')}
              </h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {profile.services.map((service) => (
                  <li key={service} className="rounded-field border border-line bg-surface px-2.5 py-1 text-[0.9375rem]">
                    {service}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {profile.organisations && profile.organisations.length > 0 ? (
            <section aria-labelledby="orgs-heading">
              <h2 id="orgs-heading" className="text-[1.375rem]">
                {t('organisations')}
              </h2>
              <ul className="mt-3 space-y-2">
                {profile.organisations.map((org, index) => (
                  <li key={`${org.name}-${index}`} className="flex flex-wrap items-center gap-2">
                    <span>{org.name}</span>
                    {org.linkedHandle ? (
                      <Link href={`/p/${org.linkedHandle}`} className="link mono text-sm">
                        @{org.linkedHandle}
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {profile.contacts ? (
            <section aria-labelledby="contacts-heading">
              <h2 id="contacts-heading" className="text-[1.375rem]">
                {t('contacts')}
              </h2>
              {profile.contacts.length === 0 ? (
                <p className="mt-2 text-stone">{t('noContacts')}</p>
              ) : (
                <ul className="card mt-3 divide-y divide-line">
                  {profile.contacts.map((contact, index) => (
                    <ContactRow key={`${contact.type}-${index}`} contact={contact} typeLabel={tLabels(`contactType.${contact.type}`)} />
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {!hasAnyDetail ? <p className="text-stone">{t('whyHiddenBody')}</p> : null}

          {/* Access requests */}
          {profile.viewer !== 'self' ? (
            <section aria-labelledby="access-heading" className="card p-5 sm:p-6">
              <div className="flex items-center gap-2 text-forest">
                <KeyRound aria-hidden size={19} strokeWidth={1.5} />
                <h2 id="access-heading" className="text-[1.25rem]">
                  {t('requestAccessTitle')}
                </h2>
              </div>
              {profile.viewer === 'approved' ? (
                <p className="mt-3 alert alert-success">{t('requestApproved')}</p>
              ) : profile.accessRequestStatus === 'PENDING' ? (
                <p className="mt-3 alert alert-warn">{t('requestPending')}</p>
              ) : profile.accessRequestStatus === 'DENIED' ? (
                <p className="mt-3 alert alert-danger">{t('requestDenied')}</p>
              ) : profile.accessRequestStatus === 'REVOKED' ? (
                <p className="mt-3 alert alert-warn">{t('requestRevoked')}</p>
              ) : null}

              {profile.canRequestAccess ? (
                <form onSubmit={submitAccessRequest} className="mt-4" noValidate>
                  <p className="t-small text-stone">{t('requestAccessBody')}</p>
                  <div className="mt-4">
                    <label htmlFor="access-message" className="label">
                      {t('messageLabel')} <span className="font-normal text-stone">({tCommon('optional')})</span>
                    </label>
                    <textarea
                      id="access-message"
                      className="textarea"
                      value={requestMessage}
                      onChange={(event) => setRequestMessage(event.target.value)}
                      placeholder={t('messagePlaceholder')}
                      maxLength={LIMITS.accessMessageMax}
                      aria-invalid={requestError ? 'true' : undefined}
                      aria-describedby="access-message-hint"
                    />
                    <p id="access-message-hint" className="hint">
                      {t('messageHint')}
                    </p>
                    {requestError ? (
                      <p role="alert" className="field-error">
                        {requestError}
                      </p>
                    ) : null}
                  </div>
                  <button type="submit" className="btn btn-primary mt-3" disabled={requesting}>
                    {requesting ? tCommon('saving') : t('requestSubmit')}
                  </button>
                </form>
              ) : (profile.viewer === 'anonymous' || profile.viewer === 'other') && profile.accessRequestStatus !== 'PENDING' ? (
                profile.viewer === 'anonymous' ? (
                  <p className="t-small mt-3 text-stone">
                    <Link href="/signin" className="link">
                      {t('signInToRequest')}
                    </Link>
                  </p>
                ) : (
                  <p className="t-small mt-3 text-stone">{t('whyHiddenBody')}</p>
                )
              ) : null}
            </section>
          ) : null}
        </div>

        {/* Sidebar */}
        <aside className="space-y-6">
          <div className="card p-5">
            <p className="eyebrow mb-3">{t('entryLabel')}</p>
            <dl className="space-y-3 text-[0.9375rem]">
              {profile.occupation ? (
                <div>
                  <dt className="eyebrow">{tFields('occupation')}</dt>
                  <dd className="mt-0.5">{profile.occupation.name}</dd>
                </div>
              ) : null}
              {profile.organisationType ? (
                <div>
                  <dt className="eyebrow">{tFields('organisationType')}</dt>
                  <dd className="mt-0.5">{profile.organisationType.name}</dd>
                </div>
              ) : null}
              {profile.location?.county ? (
                <div>
                  <dt className="eyebrow">{tFields('location')}</dt>
                  <dd className="mt-0.5 flex items-start gap-1.5">
                    <MapPin aria-hidden size={15} strokeWidth={1.5} className="mt-1 shrink-0 text-stone" />
                    <span>
                      {profile.location.county.name}
                      {profile.location.area ? `, ${profile.location.area}` : ''}
                    </span>
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="mt-4 flex items-start gap-2 border-t border-line pt-4 text-xs text-stone">
              <Lock aria-hidden size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              {t('whyHiddenBody')}
            </p>
          </div>

          {!isOwner ? (
            <div className="space-y-2">
              <button type="button" className="btn btn-ghost btn-sm w-full justify-start text-stone" onClick={() => setReportOpen((v) => !v)}>
                <Flag aria-hidden size={16} strokeWidth={1.5} />
                {t('reportLink')}
              </button>
              {reportOpen ? (
                <form onSubmit={submitReport} className="card p-4" noValidate>
                  <div className="flex items-center justify-between">
                    <h2 className="text-[1.15rem]">{t('reportTitle')}</h2>
                    <button type="button" className="btn btn-ghost btn-sm px-2" onClick={() => setReportOpen(false)} aria-label={tCommon('close')}>
                      <X aria-hidden size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                  <label htmlFor="report-reason" className="label mt-3">
                    {t('reportReason')}
                  </label>
                  <select
                    id="report-reason"
                    className="select"
                    value={reportReasonId}
                    onChange={(event) => setReportReasonId(event.target.value)}
                  >
                    <option value="">—</option>
                    {reportReasons.map((reason) => (
                      <option key={reason.id} value={reason.id}>
                        {reason.name}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="report-details" className="label mt-3">
                    {t('reportDetails')} <span className="font-normal text-stone">({tCommon('optional')})</span>
                  </label>
                  <textarea
                    id="report-details"
                    className="textarea"
                    value={reportDetails}
                    onChange={(event) => setReportDetails(event.target.value)}
                    placeholder={t('reportDetailsPlaceholder')}
                    maxLength={LIMITS.reportDetailsMax}
                  />
                  {reportError ? (
                    <p role="alert" className="field-error">
                      {reportError}
                      {reference(null)}
                    </p>
                  ) : null}
                  <div className="mt-3 flex gap-2">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={reporting}>
                      {reporting ? tCommon('saving') : t('reportSubmit')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReportOpen(false)}>
                      {t('reportCancel')}
                    </button>
                  </div>
                </form>
              ) : null}

              {showBlock ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm w-full justify-start text-stone"
                  onClick={() => void blockThisPerson()}
                  disabled={blocking}
                >
                  <Ban aria-hidden size={16} strokeWidth={1.5} />
                  {t('blockLink')}
                </button>
              ) : null}
            </div>
          ) : null}

          <Link href="/search" className="link t-small inline-block">
            ← {t('backToSearch')}
          </Link>
        </aside>
      </div>
    </article>
  );
}

function ContactRow({ contact, typeLabel }: { contact: VisibleContact; typeLabel: string }) {
  const href = contactHref(contact.type, contact.value);
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span aria-hidden className="mt-0.5 text-forest">
        <ContactIcon type={contact.type} />
      </span>
      <div className="min-w-0">
        <p className="eyebrow !tracking-normal !normal-case">{contact.label ?? typeLabel}</p>
        {href ? (
          <a href={href} className="link break-words" rel="noopener noreferrer nofollow" target="_blank">
            {contact.value}
          </a>
        ) : (
          <p className="break-words">{contact.value}</p>
        )}
      </div>
    </li>
  );
}

export function StatusBlock({ status, label }: { status: VisibleStatus; label: string }) {
  const until = new Date(status.expiresAt);
  const formatted = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }).format(until);
  return (
    <div className="rounded-card border border-ochre/70 bg-ochre/10 px-4 py-3">
      <p className="eyebrow flex items-center gap-1.5 !text-ink">
        <Clock3 aria-hidden size={14} strokeWidth={1.5} />
        {label}
      </p>
      <p className="mt-1 font-medium">{status.text}</p>
      {status.note ? <p className="mt-0.5 text-[0.9375rem] text-stone">{status.note}</p> : null}
      <p className="mono mt-1.5 text-xs text-stone">{formatted}</p>
    </div>
  );
}
