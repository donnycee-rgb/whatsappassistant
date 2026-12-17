import type { Metadata, Viewport } from 'next';
import { getTranslations } from 'next-intl/server';
import { routing, type AppLocale } from '@/i18n/routing';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export const baseMetadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'George',
    template: '%s',
  },
  applicationName: 'George',
  icons: { icon: '/icon.svg' },
  formatDetection: { telephone: false },
};

export const baseViewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F1E7' },
    { media: '(prefers-color-scheme: dark)', color: '#121714' },
  ],
};

export function isAppLocale(value: string): value is AppLocale {
  return (routing.locales as readonly string[]).includes(value);
}

interface LocalizedMetaArgs {
  params: Promise<{ locale: string }>;
  namespace: 'home' | 'search' | 'signin' | 'onboarding' | 'me' | 'access' | 'myPrivacy' | 'business' | 'adminReports' | 'adminAudit' | 'legal';
  /** 'terms' reads alternate keys from the legal namespace. */
  variant?: 'privacy' | 'terms';
  values?: Record<string, string>;
}

/** Builds a page's title/description from the i18n catalogue. */
export async function localizedMetadata({ params, namespace, variant, values }: LocalizedMetaArgs): Promise<Metadata> {
  const { locale } = await params;
  const safeLocale: AppLocale = isAppLocale(locale) ? locale : 'en';
  const t = await getTranslations({ locale: safeLocale, namespace });
  if (namespace === 'legal' && variant === 'terms') {
    return {
      title: t('termsMetaTitle'),
      description: t('termsMetaDescription'),
    };
  }
  return {
    title: t('metaTitle', values),
    description: t('metaDescription', values),
  };
}
