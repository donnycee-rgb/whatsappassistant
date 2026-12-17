'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileSearch,
  FolderLock,
  ImageOff,
  Plus,
  Send,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import {
  LIMITS,
  profileUpdateSchema,
  statusSetSchema,
  type ContactType,
  type LookupsResponse,
  type OwnerProfile,
  type ProfileField,
  type ProfileType,
  type ProfileUpdateInput,
  type Visibility,
} from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { Link, useRouter } from '@/i18n/navigation';
import { useSession, useToast } from '@/components/providers';
import { EmptyState, Notice, PageHeading } from '@/components/ui';

/* -------------------------------------------------------------------------- */
/* Draft model                                                                */
/* -------------------------------------------------------------------------- */

interface ContactDraft {
  key: string;
  type: ContactType;
  label: string;
  value: string;
  visibility: Visibility;
}

interface OrgDraft {
  key: string;
  name: string;
  linkedHandle: string;
}

interface Draft {
  handle: string;
  displayName: string;
  headline: string;
  occupationId: string;
  organisationTypeId: string;
  organisations: OrgDraft[];
  services: string[];
  about: string;
  countyId: string;
  area: string;
  contacts: ContactDraft[];
  vis: Record<ProfileField, Visibility>;
}

const VISIBILITIES: readonly Visibility[] = ['PUBLIC', 'APPROVED', 'HIDDEN'];
const CONTACT_TYPES: readonly ContactType[] = ['PHONE', 'WHATSAPP', 'EMAIL', 'WEBSITE', 'SOCIAL'];
const STATUS_DURATIONS = [1, 2, 3, 4, 6, 8, 12, 24] as const;

let keyCounter = 0;
function nextKey(prefix: string): string {
  keyCounter += 1;
  return `${prefix}-${keyCounter}`;
}

function draftFromProfile(profile: OwnerProfile): Draft {
  return {
    handle: profile.handle,
    displayName: profile.displayName,
    headline: profile.headline ?? '',
    occupationId: profile.occupationId ?? '',
    organisationTypeId: profile.organisationTypeId ?? '',
    organisations: profile.organisations.map((org) => ({
      key: nextKey('org'),
      name: org.name,
      linkedHandle: org.linkedHandle ?? '',
    })),
    services: [...profile.services],
    about: profile.about ?? '',
    countyId: profile.countyId ?? '',
    area: profile.area ?? '',
    contacts: profile.contacts.map((contact) => ({
      key: nextKey('contact'),
      type: contact.type,
      label: contact.label ?? '',
      value: contact.value,
      visibility: contact.visibility,
    })),
    vis: { ...profile.visibilities },
  };
}

/** Converts the draft into the strict API payload (only known fields). */
function toPayload(draft: Draft, type: ProfileType): ProfileUpdateInput {
  const payload: ProfileUpdateInput = {
    handle: draft.handle.trim(),
    displayName: draft.displayName.trim(),
    headline: draft.headline.trim(),
    occupationId: draft.occupationId || null,
    organisations: draft.organisations.map((org) => {
      const linked = org.linkedHandle.trim();
      return { name: org.name.trim(), ...(linked.length > 0 ? { linkedHandle: linked } : {}) };
    }),
    services: draft.services,
    about: draft.about.trim(),
    countyId: draft.countyId || null,
    area: draft.area.trim(),
    contacts: draft.contacts.map((contact) => {
      const label = contact.label.trim();
      return {
        type: contact.type,
        ...(label.length > 0 ? { label } : {}),
        value: contact.value.trim(),
        visibility: contact.visibility,
      };
    }),
    visibilities: { ...draft.vis },
  };
  if (type === 'BUSINESS') {
    payload.organisationTypeId = draft.organisationTypeId || null;
  }
  return payload;
}

/* -------------------------------------------------------------------------- */
/* Small pieces                                                               */
/* -------------------------------------------------------------------------- */

function VisSelect({
  value,
  onChange,
  label,
  id,
}: {
  value: Visibility;
  onChange: (value: Visibility) => void;
  label: string;
  id?: string;
}) {
  const tLabels = useTranslations('labels');
  return (
    <select
      id={id}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as Visibility)}
      className="select h-8 min-h-0 w-auto shrink-0 py-1 pl-2 pr-7 text-xs font-semibold"
    >
      {VISIBILITIES.map((option) => (
        <option key={option} value={option}>
          {tLabels(`visibility.${option}`)}
        </option>
      ))}
    </select>
  );
}

function Section({
  id,
  title,
  help,
  children,
  aside,
}: {
  id: string;
  title: string;
  help?: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={`${id}-heading`} className="text-[1.3rem]">
            {title}
          </h2>
          {help ? <p className="t-small mt-1 max-w-2xl text-stone">{help}</p> : null}
        </div>
        {aside}
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

function formatDateTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/* -------------------------------------------------------------------------- */
/* Editor                                                                     */
/* -------------------------------------------------------------------------- */

type LoadState = 'waiting' | 'loading' | 'ready' | 'needs-profile' | 'anonymous' | 'error';

export function ProfileEditor() {
  const t = useTranslations('me');
  const tCommon = useTranslations('common');
  const tFields = useTranslations('fieldLabels');
  const tLabels = useTranslations('labels');
  const tPresets = useTranslations('statusPresets');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();
  const { status, refresh } = useSession();
  const { notify } = useToast();
  const { message, validationKey, reference } = useErrorCopy();

  const [loadState, setLoadState] = useState<LoadState>('waiting');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lookups, setLookups] = useState<LookupsResponse | null>(null);
  const [profile, setProfile] = useState<OwnerProfile | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [savedJson, setSavedJson] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formRef, setFormRef] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serviceInput, setServiceInput] = useState('');
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Status form
  const [statusPresetId, setStatusPresetId] = useState('');
  const [statusCustom, setStatusCustom] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [statusDuration, setStatusDuration] = useState('4');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const applyProfile = useCallback((next: OwnerProfile) => {
    const nextDraft = draftFromProfile(next);
    setProfile(next);
    setDraft(nextDraft);
    setSavedJson(JSON.stringify(toPayload(nextDraft, next.type)));
  }, []);

  // Load lookups + own profile once we know the session state.
  useEffect(() => {
    if (status === 'loading') {
      setLoadState('waiting');
      return;
    }
    if (status === 'anonymous') {
      setLoadState('anonymous');
      return;
    }
    let cancelled = false;
    setLoadState((previous) => (previous === 'ready' ? previous : 'loading'));
    (async () => {
      try {
        const lk = await apiFetch<LookupsResponse>('/lookups');
        if (cancelled) return;
        setLookups(lk);
        try {
          const own = await apiFetch<OwnerProfile>('/me/profile');
          if (cancelled) return;
          applyProfile(own);
          setLoadState('ready');
        } catch (error) {
          if (cancelled) return;
          if (isApiError(error) && error.status === 404) {
            setLoadState('needs-profile');
          } else if (isApiError(error) && error.status === 401) {
            setLoadState('anonymous');
          } else {
            setLoadError(message(error));
            setLoadState('error');
          }
        }
      } catch (error) {
        if (cancelled) return;
        setLoadError(message(error));
        setLoadState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status]);

  const payloadPreview = useMemo(() => {
    if (!draft || !profile) return '';
    return JSON.stringify(toPayload(draft, profile.type));
  }, [draft, profile]);
  const dirty = loadState === 'ready' && payloadPreview !== savedJson;

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  /* ------------------------------ Draft edits ----------------------------- */

  const update = useCallback((patch: Partial<Draft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }, []);

  const setVis = useCallback((field: ProfileField, value: Visibility) => {
    setDraft((current) => (current ? { ...current, vis: { ...current.vis, [field]: value } } : current));
  }, []);

  const clearFieldError = useCallback((...prefixes: string[]) => {
    setFieldErrors((current) => {
      const keys = Object.keys(current);
      if (keys.length === 0) return current;
      const next = { ...current };
      let changed = false;
      for (const key of keys) {
        if (prefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}.`))) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, []);

  const occupationsByIndustry = useMemo(() => {
    if (!lookups) return [];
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

  /* ------------------------------ Services -------------------------------- */

  function addService() {
    if (!draft) return;
    const tag = serviceInput.trim().replace(/\s+/g, ' ');
    if (tag.length === 0) return;
    if (tag.length > LIMITS.serviceTagMax) {
      setServiceError(validationKey('validation.services.tag'));
      return;
    }
    if (draft.services.length >= LIMITS.servicesMax) {
      setServiceError(validationKey('validation.services.max'));
      return;
    }
    if (draft.services.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
      setServiceInput('');
      setServiceError(null);
      return;
    }
    update({ services: [...draft.services, tag] });
    setServiceInput('');
    setServiceError(null);
    clearFieldError('services');
  }

  function removeService(index: number) {
    if (!draft) return;
    update({ services: draft.services.filter((_, i) => i !== index) });
  }

  /* ------------------------------ Organisations --------------------------- */

  function addOrganisation() {
    if (!draft || draft.organisations.length >= LIMITS.organisationsMax) return;
    update({ organisations: [...draft.organisations, { key: nextKey('org'), name: '', linkedHandle: '' }] });
  }

  function updateOrganisation(index: number, patch: Partial<OrgDraft>) {
    if (!draft) return;
    update({ organisations: draft.organisations.map((org, i) => (i === index ? { ...org, ...patch } : org)) });
    clearFieldError(`organisations.${index}`);
  }

  function removeOrganisation(index: number) {
    if (!draft) return;
    update({ organisations: draft.organisations.filter((_, i) => i !== index) });
    clearFieldError('organisations');
  }

  /* ------------------------------ Contacts -------------------------------- */

  function addContact() {
    if (!draft || draft.contacts.length >= LIMITS.contactsMax) return;
    update({
      contacts: [
        ...draft.contacts,
        { key: nextKey('contact'), type: 'PHONE', label: '', value: '', visibility: 'APPROVED' },
      ],
    });
  }

  function updateContact(index: number, patch: Partial<ContactDraft>) {
    if (!draft) return;
    update({ contacts: draft.contacts.map((contact, i) => (i === index ? { ...contact, ...patch } : contact)) });
    clearFieldError(`contacts.${index}`);
  }

  function removeContact(index: number) {
    if (!draft) return;
    update({ contacts: draft.contacts.filter((_, i) => i !== index) });
    clearFieldError('contacts');
  }

  /* ------------------------------ Save / publish -------------------------- */

  async function persist(statusOverride?: 'DRAFT' | 'PUBLISHED'): Promise<boolean> {
    if (!draft || !profile) return false;
    setFormError(null);
    setFormRef(null);
    setFieldErrors({});

    const candidate = { ...toPayload(draft, profile.type), ...(statusOverride ? { status: statusOverride } : {}) };
    const parsed = profileUpdateSchema.safeParse(candidate);
    if (!parsed.success) {
      const map: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join('.');
        if (!(path in map)) map[path] = issue.message;
      }
      setFieldErrors(map);
      setFormError(tErrors('validation'));
      return false;
    }

    setSaving(true);
    try {
      const updated = await apiFetch<OwnerProfile>('/me/profile', { method: 'PUT', body: parsed.data });
      applyProfile(updated);
      void refresh();
      if (statusOverride === 'PUBLISHED') notify(t('published'), 'success');
      else if (statusOverride === 'DRAFT') notify(t('unpublished'), 'success');
      else notify(t('saved'), 'success');
      return true;
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        router.replace('/signin');
        return false;
      }
      if (isApiError(error) && (error.code === 'VALIDATION_ERROR' || error.code === 'PROFILE_INCOMPLETE')) {
        setFieldErrors(error.fields);
        setFormError(error.code === 'PROFILE_INCOMPLETE' ? tErrors('profileIncomplete') : tErrors('validation'));
      } else if (isApiError(error) && error.code === 'HANDLE_TAKEN') {
        setFieldErrors({ handle: 'validation.handle.takenCheck' });
        setFormError(message(error));
      } else {
        setFormError(message(error));
        setFormRef(reference(error));
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await persist();
  }

  async function publish() {
    await persist('PUBLISHED');
  }

  async function unpublish() {
    if (!window.confirm(t('unpublishConfirm'))) return;
    await persist('DRAFT');
  }

  /* ------------------------------ Photo ----------------------------------- */

  async function onPhotoChosen(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError(tErrors('uploadType'));
      return;
    }
    if (file.size > LIMITS.photoMaxBytes) {
      setPhotoError(tErrors('uploadSize'));
      return;
    }
    setPhotoBusy(true);
    try {
      const form = new FormData();
      form.append('photo', file);
      const updated = await apiFetch<OwnerProfile>('/me/profile/photo', { method: 'POST', formData: form });
      setProfile((current) => (current ? { ...current, ...updated } : updated));
      notify(t('saved'), 'success');
    } catch (error) {
      setPhotoError(message(error));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    if (!window.confirm(t('photoRemove'))) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const updated = await apiFetch<OwnerProfile>('/me/profile/photo', { method: 'DELETE' });
      setProfile((current) => (current ? { ...current, ...updated } : updated));
    } catch (error) {
      setPhotoError(message(error));
    } finally {
      setPhotoBusy(false);
    }
  }

  /* ------------------------------ Status ---------------------------------- */

  async function submitStatus(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setStatusError(null);
    const candidate = {
      ...(statusPresetId ? { presetId: statusPresetId } : { customText: statusCustom.trim() }),
      ...(statusNote.trim().length > 0 ? { note: statusNote.trim() } : {}),
      durationHours: Number(statusDuration),
    };
    const parsed = statusSetSchema.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setStatusError(validationKey(issue?.message));
      return;
    }
    setStatusBusy(true);
    try {
      const result = await apiFetch<{ activeStatus: NonNullable<OwnerProfile['activeStatus']> }>(
        '/me/profile/status',
        { method: 'PUT', body: parsed.data },
      );
      setProfile({ ...profile, activeStatus: result.activeStatus });
      setStatusPresetId('');
      setStatusCustom('');
      setStatusNote('');
      notify(t('statusSetDone'), 'success');
    } catch (error) {
      setStatusError(message(error));
    } finally {
      setStatusBusy(false);
    }
  }

  async function clearStatus() {
    if (!profile) return;
    setStatusError(null);
    setStatusBusy(true);
    try {
      await apiFetch('/me/profile/status', { method: 'DELETE' });
      setProfile({ ...profile, activeStatus: null });
      notify(t('statusCleared'), 'success');
    } catch (error) {
      setStatusError(message(error));
    } finally {
      setStatusBusy(false);
    }
  }

  /* ------------------------------ Render ---------------------------------- */

  if (loadState === 'waiting' || loadState === 'loading') {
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

  if (loadState === 'needs-profile') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <EmptyState
          icon={UserRound}
          title={t('onboardingRequired')}
          body={t('lead')}
          action={
            <Link href="/onboarding" className="btn btn-primary">
              {t('onboardingAction')}
            </Link>
          }
        />
      </div>
    );
  }

  if (loadState === 'error' || !profile || !draft || !lookups) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <Notice tone="danger" title={tCommon('errorTitle')}>
          <p>{loadError ?? tCommon('errorBody')}</p>
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => window.location.reload()}>
            {tCommon('retry')}
          </button>
        </Notice>
      </div>
    );
  }

  const isBusiness = profile.type === 'BUSINESS';
  const suspended = profile.status === 'SUSPENDED';

  const err = (path: string) => {
    const key = fieldErrors[path];
    if (!key) return null;
    return (
      <p role="alert" className="field-error">
        {validationKey(key)}
      </p>
    );
  };
  const invalid = (path: string) => (fieldErrors[path] ? true : undefined);

  const overviewFields: ProfileField[] = [
    'displayName',
    'headline',
    'occupation',
    ...(isBusiness ? (['organisationType'] as const) : []),
    'organisations',
    'services',
    'about',
    'location',
    'photo',
  ];

  const statusFieldError = (path: string) => fieldErrors[path];

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 md:py-14">
      <PageHeading
        eyebrow={`@${profile.handle}`}
        title={t('title')}
        lead={t('lead')}
        actions={
          <Link href={`/p/${profile.handle}`} className="btn btn-secondary btn-sm">
            <ExternalLink aria-hidden size={15} strokeWidth={1.5} />
            {t('preview')}
          </Link>
        }
      />

      {/* Quick account links */}
      <nav aria-label={t('title')} className="mb-6 flex flex-wrap gap-2">
        <Link href="/me/access" className="btn btn-secondary btn-sm">
          <FileSearch aria-hidden size={15} strokeWidth={1.5} />
          {t('linkAccess')}
          {profile.accessSummary.pending > 0 ? (
            <span className="badge badge-ochre">{profile.accessSummary.pending}</span>
          ) : null}
        </Link>
        <Link href="/me/privacy" className="btn btn-secondary btn-sm">
          <FolderLock aria-hidden size={15} strokeWidth={1.5} />
          {t('linkPrivacy')}
        </Link>
        <Link href="/business/customers" className="btn btn-secondary btn-sm">
          <Building2 aria-hidden size={15} strokeWidth={1.5} />
          {t('linkBusiness')}
        </Link>
      </nav>

      {/* Status banners */}
      <div className="mb-6 space-y-3">
        {profile.status === 'DRAFT' ? (
          <Notice tone="warn" title={t('draftBanner')}>
            <p>{t('draftBannerIncomplete')}</p>
          </Notice>
        ) : null}
        {profile.status === 'PUBLISHED' ? (
          <Notice tone="success" title={t('publishedBanner')}>
            <p className="t-small text-stone">
              {t('publishedAt')}: {formatDateTime(profile.updatedAt, locale)}
            </p>
          </Notice>
        ) : null}
        {suspended ? (
          <Notice tone="danger" title={t('suspendedBanner')}>
            {profile.suspendedReason ? (
              <p>
                <span className="font-semibold">{t('suspendedReason')}:</span> {profile.suspendedReason}
              </p>
            ) : null}
          </Notice>
        ) : null}
      </div>

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        {/* 1. Basics */}
        <Section id="basics" title={t('sectionBasics')} help={t('sectionBasicsHelp')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="label">{t('typeLabel')}</p>
              <p className="flex items-center gap-2 text-[0.9375rem] font-medium">
                {isBusiness ? (
                  <Building2 aria-hidden size={17} strokeWidth={1.5} className="text-forest" />
                ) : (
                  <UserRound aria-hidden size={17} strokeWidth={1.5} className="text-forest" />
                )}
                {tLabels(`profileType.${profile.type}`)}
                <span className="badge">{tLabels(`profileStatus.${profile.status}`)}</span>
              </p>
              <p className="hint">{t('typeChangeHint')}</p>
            </div>
            <div>
              <label htmlFor="me-displayName" className="label">
                {t('displayNameLabel')}
              </label>
              <div className="flex items-start gap-2">
                <input
                  id="me-displayName"
                  type="text"
                  maxLength={LIMITS.displayNameMax}
                  className="input"
                  value={draft.displayName}
                  onChange={(event) => {
                    update({ displayName: event.target.value });
                    clearFieldError('displayName');
                  }}
                  aria-invalid={invalid('displayName')}
                />
                <VisSelect
                  label={`${tFields('displayName')}: ${tLabels('visibility')}`}
                  value={draft.vis.displayName}
                  onChange={(value) => setVis('displayName', value)}
                />
              </div>
              {err('displayName')}
            </div>
            <div>
              <label htmlFor="me-handle" className="label">
                {t('handleLabel')}
              </label>
              <div className="flex items-stretch">
                <span className="mono flex items-center rounded-l-field border border-r-0 border-line bg-paper px-2.5 text-xs text-stone">
                  george.ke/p/
                </span>
                <input
                  id="me-handle"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={LIMITS.handleMax}
                  className="input mono rounded-l-none"
                  value={draft.handle}
                  onChange={(event) => {
                    update({ handle: event.target.value.toLowerCase() });
                    clearFieldError('handle');
                  }}
                  aria-invalid={invalid('handle')}
                  aria-describedby="me-handle-hint"
                />
              </div>
              <p id="me-handle-hint" className="hint">
                {t('handleHint')}
              </p>
              {err('handle')}
            </div>
            <div>
              <label htmlFor="me-headline" className="label">
                {t('headlineLabel')}
              </label>
              <div className="flex items-start gap-2">
                <input
                  id="me-headline"
                  type="text"
                  maxLength={LIMITS.headlineMax}
                  className="input"
                  value={draft.headline}
                  onChange={(event) => {
                    update({ headline: event.target.value });
                    clearFieldError('headline');
                  }}
                  aria-invalid={invalid('headline')}
                />
                <VisSelect
                  label={`${tFields('headline')}: ${tLabels('visibility')}`}
                  value={draft.vis.headline}
                  onChange={(value) => setVis('headline', value)}
                />
              </div>
              {err('headline')}
            </div>
          </div>
        </Section>

        {/* 2. Work and services */}
        <Section id="work" title={t('sectionWork')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="me-occupation" className="label">
                {t('occupationLabel')}
              </label>
              <div className="flex items-start gap-2">
                <select
                  id="me-occupation"
                  className="select"
                  value={draft.occupationId}
                  onChange={(event) => {
                    update({ occupationId: event.target.value });
                    clearFieldError('occupationId');
                  }}
                  aria-invalid={invalid('occupationId')}
                >
                  <option value="">{t('occupationPlaceholder')}</option>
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
                <VisSelect
                  label={`${t('occupationTrade')}: ${tLabels('visibility')}`}
                  value={draft.vis.occupation}
                  onChange={(value) => setVis('occupation', value)}
                />
              </div>
              {err('occupationId')}
            </div>

            {isBusiness ? (
              <div>
                <label htmlFor="me-orgType" className="label">
                  {t('organisationTypeLabel')}
                </label>
                <div className="flex items-start gap-2">
                  <select
                    id="me-orgType"
                    className="select"
                    value={draft.organisationTypeId}
                    onChange={(event) => {
                      update({ organisationTypeId: event.target.value });
                      clearFieldError('organisationTypeId');
                    }}
                    aria-invalid={invalid('organisationTypeId')}
                  >
                    <option value="">{t('organisationTypePlaceholder')}</option>
                    {lookups.organisationTypes.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                  <VisSelect
                    label={`${tFields('organisationType')}: ${tLabels('visibility')}`}
                    value={draft.vis.organisationType}
                    onChange={(value) => setVis('organisationType', value)}
                  />
                </div>
                {err('organisationTypeId')}
              </div>
            ) : null}
          </div>

          {/* Organisations */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="label mb-0">{t('organisationsLabel')}</p>
              <VisSelect
                label={`${tFields('organisations')}: ${tLabels('visibility')}`}
                value={draft.vis.organisations}
                onChange={(value) => setVis('organisations', value)}
              />
            </div>
            {draft.organisations.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {draft.organisations.map((org, index) => {
                  const orgBase = `org-${org.key}`;
                  return (
                    <li key={org.key} className="rounded-field border border-line bg-paper/60 p-3">
                      <div className="grid gap-2 sm:grid-cols-[1.2fr_1fr_auto]">
                        <div>
                          <label htmlFor={`${orgBase}-name`} className="sr-only">
                            {t('organisationNamePlaceholder')}
                          </label>
                          <input
                            id={`${orgBase}-name`}
                            type="text"
                            className="input"
                            placeholder={t('organisationNamePlaceholder')}
                            maxLength={LIMITS.organisationNameMax}
                            value={org.name}
                            onChange={(event) => updateOrganisation(index, { name: event.target.value })}
                            aria-invalid={invalid(`organisations.${index}.name`)}
                          />
                          {err(`organisations.${index}.name`)}
                        </div>
                        <div>
                          <label htmlFor={`${orgBase}-handle`} className="sr-only">
                            {t('organisationHandlePlaceholder')}
                          </label>
                          <input
                            id={`${orgBase}-handle`}
                            type="text"
                            className="input mono"
                            placeholder={t('organisationHandlePlaceholder')}
                            autoCapitalize="none"
                            spellCheck={false}
                            maxLength={LIMITS.handleMax}
                            value={org.linkedHandle}
                            onChange={(event) =>
                              updateOrganisation(index, { linkedHandle: event.target.value.toLowerCase() })
                            }
                            aria-invalid={invalid(`organisations.${index}.linkedHandle`)}
                          />
                          {err(`organisations.${index}.linkedHandle`)}
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost px-2 text-stone"
                          onClick={() => removeOrganisation(index)}
                          aria-label={tCommon('remove')}
                        >
                          <Trash2 aria-hidden size={17} strokeWidth={1.5} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {err('organisations')}
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-3"
              onClick={addOrganisation}
              disabled={draft.organisations.length >= LIMITS.organisationsMax}
            >
              <Plus aria-hidden size={15} strokeWidth={1.5} />
              {t('addOrganisation')}
            </button>
          </div>

          {/* Services */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="me-service-input" className="label mb-0">
                {t('servicesLabel')}
              </label>
              <VisSelect
                label={`${tFields('services')}: ${tLabels('visibility')}`}
                value={draft.vis.services}
                onChange={(value) => setVis('services', value)}
              />
            </div>
            {draft.services.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {draft.services.map((service, index) => (
                  <li
                    key={`${service}-${index}`}
                    className="inline-flex items-center gap-1 rounded-field border border-line bg-paper/70 py-1 pl-2.5 pr-1 text-[0.9375rem]"
                  >
                    {service}
                    <button
                      type="button"
                      className="rounded p-0.5 text-stone hover:text-danger"
                      onClick={() => removeService(index)}
                      aria-label={`${t('removeService')}: ${service}`}
                    >
                      <X aria-hidden size={14} strokeWidth={1.5} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {err('services') || serviceError ? (
              <p role="alert" className="field-error">
                {serviceError ?? validationKey(fieldErrors['services'])}
              </p>
            ) : null}
            <div className="mt-3 flex gap-2">
              <input
                id="me-service-input"
                type="text"
                className="input"
                placeholder={t('servicesPlaceholder')}
                maxLength={LIMITS.serviceTagMax}
                value={serviceInput}
                onChange={(event) => {
                  setServiceInput(event.target.value);
                  setServiceError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addService();
                  }
                }}
                aria-describedby="me-services-hint"
                disabled={draft.services.length >= LIMITS.servicesMax}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={addService}
                disabled={draft.services.length >= LIMITS.servicesMax || serviceInput.trim().length === 0}
              >
                <Plus aria-hidden size={16} strokeWidth={1.5} />
                {t('addService')}
              </button>
            </div>
            <p id="me-services-hint" className="hint">
              {t('servicesHint')}
            </p>
          </div>
        </Section>

        {/* 3. About and location */}
        <Section id="about" title={t('sectionAbout')}>
          <div>
            <label htmlFor="me-about" className="label">
              {t('aboutLabel')}
            </label>
            <div className="flex items-start gap-2">
              <textarea
                id="me-about"
                className="textarea"
                rows={5}
                placeholder={t('aboutPlaceholder')}
                maxLength={LIMITS.aboutMax}
                value={draft.about}
                onChange={(event) => {
                  update({ about: event.target.value });
                  clearFieldError('about');
                }}
                aria-invalid={invalid('about')}
              />
              <VisSelect
                label={`${tFields('about')}: ${tLabels('visibility')}`}
                value={draft.vis.about}
                onChange={(value) => setVis('about', value)}
              />
            </div>
            <div className="mt-1 flex items-center justify-between gap-3">
              {err('about') ?? <span />}
              <p className="mono text-xs text-stone">{t('aboutCount', { count: draft.about.length })}</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="me-county" className="label">
                {t('countyLabel')}
              </label>
              <div className="flex items-start gap-2">
                <select
                  id="me-county"
                  className="select"
                  value={draft.countyId}
                  onChange={(event) => {
                    update({ countyId: event.target.value });
                    clearFieldError('countyId');
                  }}
                  aria-invalid={invalid('countyId')}
                >
                  <option value="">{t('countyPlaceholder')}</option>
                  {lookups.counties.map((county) => (
                    <option key={county.id} value={county.id}>
                      {county.name}
                    </option>
                  ))}
                </select>
                <VisSelect
                  label={`${tFields('location')}: ${tLabels('visibility')}`}
                  value={draft.vis.location}
                  onChange={(value) => setVis('location', value)}
                />
              </div>
              {err('countyId')}
            </div>
            <div>
              <label htmlFor="me-area" className="label">
                {t('areaLabel')}
              </label>
              <input
                id="me-area"
                type="text"
                className="input"
                placeholder={t('areaPlaceholder')}
                maxLength={LIMITS.areaMax}
                value={draft.area}
                onChange={(event) => {
                  update({ area: event.target.value });
                  clearFieldError('area');
                }}
                aria-invalid={invalid('area')}
              />
              {err('area')}
            </div>
          </div>
        </Section>

        {/* 4. Contact options */}
        <Section id="contacts" title={t('sectionContacts')} help={t('sectionContactsHelp')}>
          {draft.contacts.length === 0 ? (
            <p className="t-small text-stone">{t('contactsEmpty')}</p>
          ) : (
            <ul className="space-y-4">
              {draft.contacts.map((contact, index) => {
                const base = `contact-${contact.key}`;
                return (
                  <li key={contact.key} className="rounded-field border border-line bg-paper/60 p-3 sm:p-4">
                    <div className="grid gap-3 sm:grid-cols-[0.9fr_1fr_1.3fr]">
                      <div>
                        <label htmlFor={`${base}-type`} className="label">
                          {t('contactType')}
                        </label>
                        <select
                          id={`${base}-type`}
                          className="select"
                          value={contact.type}
                          onChange={(event) =>
                            updateContact(index, { type: event.target.value as ContactType })
                          }
                          aria-invalid={invalid(`contacts.${index}.type`)}
                        >
                          {CONTACT_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {tLabels(`contactType.${type}`)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`${base}-label`} className="label">
                          {t('contactLabel')}{' '}
                          <span className="font-normal text-stone">({tCommon('optional')})</span>
                        </label>
                        <input
                          id={`${base}-label`}
                          type="text"
                          className="input"
                          placeholder={t('contactLabelPlaceholder')}
                          maxLength={LIMITS.contactLabelMax}
                          value={contact.label}
                          onChange={(event) => updateContact(index, { label: event.target.value })}
                          aria-invalid={invalid(`contacts.${index}.label`)}
                        />
                      </div>
                      <div>
                        <label htmlFor={`${base}-value`} className="label">
                          {t('contactValue')}
                        </label>
                        <input
                          id={`${base}-value`}
                          type={contact.type === 'EMAIL' ? 'email' : contact.type === 'PHONE' ? 'tel' : 'text'}
                          className="input"
                          placeholder={t('contactValuePlaceholder')}
                          maxLength={LIMITS.contactValueMax}
                          value={contact.value}
                          onChange={(event) => updateContact(index, { value: event.target.value })}
                          aria-invalid={invalid(`contacts.${index}.value`)}
                        />
                      </div>
                    </div>
                    {err(`contacts.${index}.label`) || err(`contacts.${index}.value`) || err(`contacts.${index}.type`) ? (
                      <div>
                        {err(`contacts.${index}.type`)}
                        {err(`contacts.${index}.label`)}
                        {err(`contacts.${index}.value`)}
                      </div>
                    ) : null}
                    <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <label htmlFor={`${base}-vis`} className="eyebrow mb-0">
                          {t('contactVisibility')}
                        </label>
                        <VisSelect
                          id={`${base}-vis`}
                          label={`${t('contactVisibility')} (${t('contactValue')})`}
                          value={contact.visibility}
                          onChange={(value) => updateContact(index, { visibility: value })}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm px-2 text-stone hover:text-danger"
                        onClick={() => removeContact(index)}
                        aria-label={t('removeContact')}
                      >
                        <Trash2 aria-hidden size={16} strokeWidth={1.5} />
                        {t('removeContact')}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {err('contacts')}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={addContact}
            disabled={draft.contacts.length >= LIMITS.contactsMax}
          >
            <Plus aria-hidden size={15} strokeWidth={1.5} />
            {t('addContact')}
          </button>
        </Section>

        {/* 5. Photo */}
        <Section id="photo" title={t('photoLabel')} help={t('photoHelp')}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            {profile.photoUrl ? (
              <img
                src={profile.photoUrl}
                alt={t('photoLabel')}
                width={112}
                height={112}
                referrerPolicy="no-referrer"
                className="h-28 w-28 rounded-card border border-line object-cover"
              />
            ) : (
              <span
                aria-hidden
                className="flex h-28 w-28 items-center justify-center rounded-card border border-dashed border-line bg-paper text-stone"
              >
                {photoBusy ? (
                  <Camera size={28} strokeWidth={1.5} />
                ) : (
                  <ImageOff size={28} strokeWidth={1.5} />
                )}
              </span>
            )}
            <div className="flex-1">
              {!profile.photoUrl ? <p className="t-small text-stone">{t('photoEmpty')}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => void onPhotoChosen(event)}
                  aria-label={t('photoChoose')}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={photoBusy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload aria-hidden size={15} strokeWidth={1.5} />
                  {photoBusy ? t('photoUploading') : profile.photoUrl ? t('photoUpload') : t('photoChoose')}
                </button>
                {profile.photoUrl ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-stone hover:text-danger"
                    disabled={photoBusy}
                    onClick={() => void removePhoto()}
                  >
                    <Trash2 aria-hidden size={15} strokeWidth={1.5} />
                    {t('photoRemove')}
                  </button>
                ) : null}
              </div>
              {photoError ? (
                <p role="alert" className="field-error">
                  {photoError}
                </p>
              ) : null}
            </div>
            <VisSelect
              label={`${tFields('photo')}: ${tLabels('visibility')}`}
              value={draft.vis.photo}
              onChange={(value) => setVis('photo', value)}
            />
          </div>
        </Section>

        {/* 6. Privacy overview */}
        <Section id="privacy" title={t('sectionPrivacy')} help={t('sectionPrivacyHelp')}>
          <ul className="divide-y divide-line">
            {overviewFields.map((field) => (
              <li key={field} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="font-semibold">{tFields(field)}</p>
                  <p className="t-small text-stone">{tLabels(`visibilityHelp.${draft.vis[field]}`)}</p>
                </div>
                <VisSelect
                  label={`${tFields(field)}: ${tLabels('visibility')}`}
                  value={draft.vis[field]}
                  onChange={(value) => setVis(field, value)}
                />
              </li>
            ))}
          </ul>
        </Section>

        {/* 7. Manual status */}
        <Section id="status" title={t('sectionStatus')} help={t('sectionStatusHelp')}>
          {profile.activeStatus ? (
            <div className="rounded-field border border-ochre bg-ochre/10 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow !text-ink">{t('statusActive')} {formatDateTime(profile.activeStatus.expiresAt, locale)}</p>
                  <p className="mt-1 font-semibold">{profile.activeStatus.text}</p>
                  {profile.activeStatus.note ? (
                    <p className="t-small text-stone">{profile.activeStatus.note}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void clearStatus()}
                  disabled={statusBusy}
                >
                  {t('statusClear')}
                </button>
              </div>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="status-preset" className="label">
                {t('statusPresetLabel')}
              </label>
              <select
                id="status-preset"
                className="select"
                value={statusPresetId}
                onChange={(event) => {
                  setStatusPresetId(event.target.value);
                  if (event.target.value) setStatusCustom('');
                  setStatusError(null);
                }}
              >
                <option value="">{t('statusPresetPlaceholder')}</option>
                {lookups.statusPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {tPresets.has(preset.code) ? tPresets(preset.code) : preset.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="status-custom" className="label">
                {t('statusCustomLabel')}
              </label>
              <input
                id="status-custom"
                type="text"
                className="input"
                placeholder={t('statusCustomPlaceholder')}
                maxLength={LIMITS.statusTextMax}
                value={statusCustom}
                onChange={(event) => {
                  setStatusCustom(event.target.value);
                  if (event.target.value.trim()) setStatusPresetId('');
                  setStatusError(null);
                }}
              />
            </div>
            <div>
              <label htmlFor="status-note" className="label">
                {t('statusNoteLabel')}
              </label>
              <input
                id="status-note"
                type="text"
                className="input"
                placeholder={t('statusNotePlaceholder')}
                maxLength={LIMITS.statusNoteMax}
                value={statusNote}
                onChange={(event) => setStatusNote(event.target.value)}
              />
              {statusFieldError('note') ? (
                <p role="alert" className="field-error">
                  {validationKey(statusFieldError('note'))}
                </p>
              ) : null}
            </div>
            <div>
              <label htmlFor="status-duration" className="label">
                {t('statusDurationLabel')}
              </label>
              <select
                id="status-duration"
                className="select"
                value={statusDuration}
                onChange={(event) => setStatusDuration(event.target.value)}
              >
                {STATUS_DURATIONS.map((hours) => (
                  <option key={hours} value={String(hours)}>
                    {t('statusHours', { hours })}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {statusError ? (
            <p role="alert" className="field-error">
              {statusError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={statusBusy || (!statusPresetId && statusCustom.trim().length === 0)}
              onClick={(event) => void submitStatus(event as unknown as React.FormEvent<HTMLFormElement>)}
            >
              <Send aria-hidden size={15} strokeWidth={1.5} />
              {t('statusSet')}
            </button>
            <p className="t-small text-stone">{t('statusExpiredHint')}</p>
          </div>
        </Section>

        {/* 8. Publish */}
        <Section id="publish" title={t('sectionPublish')} help={t('publishHelp')}>
          <div className="flex flex-wrap items-center gap-3">
            {profile.status === 'PUBLISHED' ? (
              <button type="button" className="btn btn-secondary" onClick={() => void unpublish()} disabled={saving}>
                {t('unpublish')}
              </button>
            ) : !suspended ? (
              <button type="button" className="btn btn-primary" onClick={() => void publish()} disabled={saving}>
                <CheckCircle2 aria-hidden size={17} strokeWidth={1.5} />
                {saving ? tCommon('saving') : t('publishNow')}
              </button>
            ) : (
              <p className="t-small text-stone">{t('suspendedBanner')}</p>
            )}
            <p className="t-small flex items-center gap-1.5 text-stone">
              <Eye aria-hidden size={15} strokeWidth={1.5} />
              {tLabels(`profileStatus.${profile.status}`)}
            </p>
          </div>
        </Section>

        {/* Error summary */}
        {formError ? (
          <div role="alert" className="alert alert-danger">
            <p className="font-semibold">{formError}</p>
            {formRef ? (
              <p className="mono mt-1 text-xs">
                {tCommon('errorReference')}: {formRef}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Sticky save bar */}
        <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t border-line bg-paper px-4 py-3 sm:mx-0 sm:rounded-card sm:border">
          <p className="t-small text-stone" aria-live="polite">
            {dirty ? t('unsavedChanges') : t('noFormChanges')}
          </p>
          <button type="submit" className="btn btn-primary" disabled={saving || !dirty}>
            {saving ? tCommon('saving') : tCommon('saveChanges')}
          </button>
        </div>
      </form>
    </div>
  );
}
