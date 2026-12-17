'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Building2, CheckCircle2, Loader2, UserRound, XCircle } from 'lucide-react';
import {
  handleSchema,
  onboardingSchema,
  type LookupsResponse,
  type OnboardingInput,
} from '@george/shared';
import { apiFetch } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { useRouter } from '@/i18n/navigation';
import { useSession, useToast } from '@/components/providers';

interface FormValues {
  type: 'PERSON' | 'BUSINESS';
  handle: string;
  displayName: string;
  headline: string;
  countyId: string;
  occupationId: string;
}

type HandleState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

export function OnboardingForm() {
  const t = useTranslations('onboarding');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const { status, me, refresh } = useSession();
  const { notify } = useToast();
  const { message, validationKey, reference } = useErrorCopy();

  const [lookups, setLookups] = useState<LookupsResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [handleState, setHandleState] = useState<HandleState>('idle');
  const [formError, setFormError] = useState<string | null>(null);
  const [formRef, setFormRef] = useState<string | null>(null);
  const checkSeq = useRef(0);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: { type: 'PERSON', handle: '', displayName: '', headline: '', countyId: '', occupationId: '' },
  });

  const profileType = watch('type');
  const handleValue = watch('handle');

  useEffect(() => {
    if (status === 'anonymous') router.replace('/signin');
  }, [status, router]);

  useEffect(() => {
    if (status === 'authenticated' && me?.profile) router.replace('/me');
  }, [status, me, router]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<LookupsResponse>('/lookups')
      .then((result) => {
        if (!cancelled) setLookups(result);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced handle availability check. Uses the shared schema first so an
  // invalid handle is never sent to the API.
  useEffect(() => {
    const raw = handleValue ?? '';
    if (raw.trim().length === 0) {
      setHandleState('idle');
      return;
    }
    const parsed = handleSchema.safeParse(raw);
    if (!parsed.success) {
      setHandleState('invalid');
      return;
    }
    const seq = ++checkSeq.current;
    setHandleState('checking');
    const timer = window.setTimeout(() => {
      apiFetch<{ available: boolean }>(`/profiles/handle-available?handle=${encodeURIComponent(parsed.data)}`)
        .then((result) => {
          if (seq !== checkSeq.current) return;
          setHandleState(result.available ? 'available' : 'taken');
          if (result.available) setValue('handle', parsed.data, { shouldValidate: false });
        })
        .catch(() => {
          if (seq === checkSeq.current) setHandleState('idle');
        });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [handleValue, setValue]);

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

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setFormRef(null);
    clearErrors();
    if (handleState === 'taken') {
      setError('handle', { type: 'manual', message: 'validation.handle.reserved' });
      return;
    }
    const candidate = {
      type: values.type,
      handle: values.handle,
      displayName: values.displayName,
      ...(values.headline.trim() ? { headline: values.headline } : {}),
      countyId: values.countyId || null,
      occupationId: values.occupationId || null,
    };
    const parsed = onboardingSchema.safeParse(candidate);
    if (!parsed.success) {
      let first = true;
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === 'string' && field in values) {
          setError(field as keyof FormValues, { type: 'manual', message: issue.message });
        } else if (first) {
          setFormError(validationKey(issue.message));
          first = false;
        }
      }
      return;
    }
    try {
      await apiFetch('/profiles', { method: 'POST', body: parsed.data satisfies OnboardingInput });
      await refresh();
      notify(t('success'), 'success');
      router.replace('/me');
      router.refresh();
    } catch (error) {
      setFormError(message(error));
      setFormRef(reference(error));
    }
  });

  const fieldError = (name: keyof FormValues) => {
    const err = errors[name];
    if (!err) return null;
    return (
      <p role="alert" className="field-error">
        {validationKey(err.message)}
      </p>
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      {/* Profile type */}
      <fieldset>
        <legend className="label">{t('typeLabel')}</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(
            [
              { value: 'PERSON', icon: UserRound, title: t('typePerson'), body: t('typePersonBody') },
              { value: 'BUSINESS', icon: Building2, title: t('typeBusiness'), body: t('typeBusinessBody') },
            ] as const
          ).map((option) => {
            const selected = profileType === option.value;
            return (
              <label
                key={option.value}
                className={`card flex cursor-pointer gap-3 p-4 transition-colors ${
                  selected ? 'border-forest ring-2 ring-forest' : 'hover:border-stone'
                }`}
              >
                <input type="radio" value={option.value} className="sr-only" {...register('type')} />
                <option.icon aria-hidden size={22} strokeWidth={1.5} className={selected ? 'mt-0.5 shrink-0 text-forest' : 'mt-0.5 shrink-0 text-stone'} />
                <span>
                  <span className="block font-semibold">{option.title}</span>
                  <span className="t-small mt-1 block text-stone">{option.body}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {/* Handle */}
      <div>
        <label htmlFor="handle" className="label">
          {t('handleLabel')}
        </label>
        <div className="flex items-stretch">
          <span className="mono flex items-center rounded-l-field border border-r-0 border-line bg-paper px-3 text-sm text-stone">
            {t('handlePrefix')}
          </span>
          <input
            id="handle"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={30}
            className="input rounded-l-none"
            aria-invalid={errors.handle || handleState === 'taken' || handleState === 'invalid' ? 'true' : undefined}
            aria-describedby="handle-hint handle-status"
            {...register('handle')}
          />
        </div>
        <p id="handle-hint" className="hint">
          {t('handleHint')}
        </p>
        <p id="handle-status" aria-live="polite" className="mt-1.5 text-[0.8125rem]">
          {handleState === 'checking' ? (
            <span className="inline-flex items-center gap-1.5 text-stone">
              <Loader2 aria-hidden size={14} strokeWidth={1.5} className="animate-spin" />
              {t('checking')}
            </span>
          ) : handleState === 'available' ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-success">
              <CheckCircle2 aria-hidden size={14} strokeWidth={1.5} />
              {t('handleAvailable')}
            </span>
          ) : handleState === 'taken' ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-danger">
              <XCircle aria-hidden size={14} strokeWidth={1.5} />
              {t('handleTaken')}
            </span>
          ) : handleState === 'invalid' ? (
            <span className="text-stone">{t('handleInvalid')}</span>
          ) : null}
        </p>
        {fieldError('handle')}
      </div>

      {/* Display name & headline */}
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="displayName" className="label">
            {t('displayNameLabel')}
          </label>
          <input
            id="displayName"
            type="text"
            autoComplete="name"
            maxLength={80}
            placeholder={t('displayNamePlaceholder')}
            className="input"
            aria-invalid={errors.displayName ? 'true' : undefined}
            {...register('displayName')}
          />
          {fieldError('displayName')}
        </div>
        <div>
          <label htmlFor="headline" className="label">
            {t('headlineLabel')} <span className="font-normal text-stone">({tCommon('optional')})</span>
          </label>
          <input
            id="headline"
            type="text"
            maxLength={120}
            placeholder={t('headlinePlaceholder')}
            className="input"
            aria-invalid={errors.headline ? 'true' : undefined}
            {...register('headline')}
          />
          {fieldError('headline')}
        </div>
      </div>

      {/* County & occupation */}
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="countyId" className="label">
            {t('countyLabel')}
          </label>
          <select id="countyId" className="select" disabled={!lookups} {...register('countyId')}>
            <option value="">{t('countyPlaceholder')}</option>
            {lookups?.counties.map((county) => (
              <option key={county.id} value={county.id}>
                {county.name}
              </option>
            ))}
          </select>
          {loadFailed ? (
            <p role="alert" className="field-error">
              {tCommon('errorBody')}
            </p>
          ) : null}
          {fieldError('countyId')}
        </div>
        <div>
          <label htmlFor="occupationId" className="label">
            {t('occupationLabel')}
          </label>
          <select id="occupationId" className="select" disabled={!lookups} {...register('occupationId')}>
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
          {fieldError('occupationId')}
        </div>
      </div>

      {formError ? (
        <div role="alert" className="alert alert-danger">
          <p>{formError}</p>
          {formRef ? (
            <p className="mono mt-1 text-xs">
              {tCommon('errorReference')}: {formRef}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-4 border-t border-line pt-6">
        <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
          {isSubmitting ? t('submitting') : t('submit')}
        </button>
      </div>
    </form>
  );
}
