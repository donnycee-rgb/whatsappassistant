'use client';

import { useTranslations } from 'next-intl';
import { isApiError } from '@/lib/api';
import { errorCopyKey } from '@/lib/error-copy';

/**
 * Returns a translator for API errors and field-level validation keys.
 * - `message(error)` turns a thrown value into human copy (never raw codes).
 * - `validationKey(key)` resolves a zod i18n key such as "validation.phone.invalid".
 * - `reference(error)` returns the request id for support when available.
 */
export function useErrorCopy() {
  const t = useTranslations();
  const tErrors = useTranslations('errors');

  function message(error: unknown): string {
    if (isApiError(error)) {
      const key = errorCopyKey(error.code);
      if (key === 'validation' && Object.keys(error.fields).length > 0) {
        return tErrors('validation');
      }
      return tErrors(errorCopyKey(error.code));
    }
    return tErrors('generic');
  }

  function validationKey(key: string | undefined, fallback = 'validation.required'): string {
    const candidate = key && key.length > 0 ? key : fallback;
    return t.has(candidate) ? t(candidate) : tErrors('generic');
  }

  function reference(error: unknown): string | null {
    if (isApiError(error) && error.requestId) return error.requestId;
    return null;
  }

  return { message, validationKey, reference };
}
