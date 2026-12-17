import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { fontVariables } from '@/lib/fonts';
import { baseMetadata, baseViewport } from '@/lib/metadata';
import { Providers } from '@/components/providers';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import '../globals.css';

export const metadata: Metadata = baseMetadata;
export const viewport = baseViewport;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

/**
 * Applies the saved colour theme before first paint so there is no flash.
 * It is an inline script authorised by the per-request CSP nonce; no
 * 'unsafe-inline' is allowed for scripts.
 */
const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem('george-theme');var m=window.matchMedia('(prefers-color-scheme: dark)').matches;var d=s==='dark'||((!s||s==='system')&&m);if(d){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';}}catch(e){}})();`;

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const messages = await getMessages();
  const t = await getTranslations({ locale, namespace: 'common' });
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <html lang={locale} className={fontVariables} suppressHydrationWarning>
      <head>
        <script nonce={nonce}>{THEME_INIT_SCRIPT}</script>
      </head>
      <body className="flex min-h-dvh flex-col bg-paper text-ink antialiased">
        <Providers locale={locale} messages={messages as Record<string, unknown>}>
          <a href="#main" className="skip-link">
            {t('skipToContent')}
          </a>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
