'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, KeyRound, Phone } from 'lucide-react';
import {
  requestOtpSchema,
  verifyOtpSchema,
  type AuthSessionResponse,
  type RequestOtpInput,
  type VerifyOtpInput,
} from '@george/shared';
import { apiFetch } from '@/lib/api';
import { useErrorCopy } from '@/lib/use-error-copy';
import { Link, useRouter } from '@/i18n/navigation';
import { useSession, useToast } from '@/components/providers';

export function SignInForm() {
  const t = useTranslations('signin');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const { refresh } = useSession();
  const { notify } = useToast();
  const { message, validationKey, reference } = useErrorCopy();

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverRef, setServerRef] = useState<string | null>(null);
  const timeouts = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of timeouts.current) window.clearTimeout(id);
    };
  }, []);

  const phoneForm = useForm<RequestOtpInput>({
    resolver: zodResolver(requestOtpSchema) as Resolver<RequestOtpInput>,
    defaultValues: { phone: '' },
    mode: 'onSubmit',
  });

  const codeForm = useForm<VerifyOtpInput>({
    resolver: zodResolver(verifyOtpSchema) as Resolver<VerifyOtpInput>,
    defaultValues: { phone: '', code: '' },
    mode: 'onSubmit',
  });

  const onRequestOtp = phoneForm.handleSubmit(async (values) => {
    setServerError(null);
    setServerRef(null);
    try {
      await apiFetch('/auth/request-otp', { method: 'POST', body: { phone: values.phone } });
      codeForm.setValue('phone', values.phone);
      codeForm.setValue('code', '');
      codeForm.clearErrors();
      setStep('code');
    } catch (error) {
      setServerError(message(error));
      setServerRef(reference(error));
    }
  });

  const onVerifyOtp = codeForm.handleSubmit(async (values) => {
    setServerError(null);
    setServerRef(null);
    try {
      const result = await apiFetch<AuthSessionResponse>('/auth/verify-otp', {
        method: 'POST',
        body: { phone: values.phone, code: values.code },
      });
      await refresh();
      if (result.restoredFromDeletion) {
        notify(t('restoredNotice'), 'success');
      }
      router.replace(result.hasProfile ? '/me' : '/onboarding');
      router.refresh();
    } catch (error) {
      setServerError(message(error));
      setServerRef(reference(error));
    }
  });

  function backToPhone() {
    setStep('phone');
    setServerError(null);
    setServerRef(null);
    codeForm.reset();
  }

  return (
    <div className="card mt-8 p-6 sm:p-7">
      {step === 'phone' ? (
        <form onSubmit={onRequestOtp} noValidate>
          <div className="flex items-center gap-2 text-forest">
            <Phone aria-hidden size={19} strokeWidth={1.5} />
            <h2 className="text-[1.25rem]">{t('phoneLabel')}</h2>
          </div>
          <div className="mt-4">
            <label htmlFor="phone" className="label">
              {t('phoneLabel')}
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              className="input"
              placeholder={t('phonePlaceholder')}
              aria-invalid={phoneForm.formState.errors.phone ? 'true' : undefined}
              aria-describedby="phone-hint"
              {...phoneForm.register('phone')}
            />
            <p id="phone-hint" className="hint">
              {t('phoneHint')}
            </p>
            {phoneForm.formState.errors.phone ? (
              <p role="alert" className="field-error">
                {validationKey(phoneForm.formState.errors.phone.message)}
              </p>
            ) : null}
          </div>
          {serverError ? (
            <div role="alert" className="alert alert-danger mt-4">
              <p>{serverError}</p>
              {serverRef ? (
                <p className="mono mt-1 text-xs">
                  {tCommon('errorReference')}: {serverRef}
                </p>
              ) : null}
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary mt-5 w-full" disabled={phoneForm.formState.isSubmitting}>
            {phoneForm.formState.isSubmitting ? t('sendingCode') : t('sendCode')}
            <ArrowRight aria-hidden size={17} strokeWidth={1.5} />
          </button>
        </form>
      ) : (
        <form onSubmit={onVerifyOtp} noValidate>
          <div className="flex items-center gap-2 text-forest">
            <KeyRound aria-hidden size={19} strokeWidth={1.5} />
            <h2 className="text-[1.25rem]">{t('codeLabel')}</h2>
          </div>
          <p role="status" className="alert alert-info mt-4">
            {t('codeSent')}
          </p>
          <input type="hidden" {...codeForm.register('phone')} />
          <div className="mt-4">
            <label htmlFor="code" className="label">
              {t('codeLabel')}
            </label>
            <input
              id="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              className="input mono text-center text-[1.5rem] tracking-[0.4em]"
              placeholder={t('codePlaceholder')}
              aria-invalid={codeForm.formState.errors.code ? 'true' : undefined}
              aria-describedby="code-hint"
              {...codeForm.register('code')}
            />
            <p id="code-hint" className="hint">
              {t('expiryHint')}
            </p>
            {codeForm.formState.errors.code ? (
              <p role="alert" className="field-error">
                {validationKey(codeForm.formState.errors.code.message)}
              </p>
            ) : null}
          </div>
          {serverError ? (
            <div role="alert" className="alert alert-danger mt-4">
              <p>{serverError}</p>
              {serverRef ? (
                <p className="mono mt-1 text-xs">
                  {tCommon('errorReference')}: {serverRef}
                </p>
              ) : null}
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary mt-5 w-full" disabled={codeForm.formState.isSubmitting}>
            {codeForm.formState.isSubmitting ? t('verifying') : t('verify')}
          </button>
          <button type="button" className="btn btn-ghost mt-2 w-full" onClick={backToPhone}>
            <ArrowLeft aria-hidden size={16} strokeWidth={1.5} />
            {t('changeNumber')}
          </button>
        </form>
      )}

      <p className="t-small mt-5 text-stone">
        {t('consentPrefix')} <Link href="/terms" className="link">{t('consentTerms')}</Link> {t('consentMiddle')}{' '}
        <Link href="/privacy" className="link">{t('consentPrivacy')}</Link>
        {t('consentSuffix')}
      </p>
    </div>
  );
}
