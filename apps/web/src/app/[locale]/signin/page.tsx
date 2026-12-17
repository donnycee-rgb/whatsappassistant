import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { SignInForm } from './signin-form';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'signin' });
}

export default async function SignInPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'signin' });

  return (
    <div className="mx-auto grid max-w-5xl gap-10 px-4 py-10 sm:px-6 md:grid-cols-[1fr_0.85fr] md:py-16">
      <div>
        <p className="eyebrow mb-2">George</p>
        <h1>{t('title')}</h1>
        <p className="t-lead mt-3 max-w-lg text-stone">{t('lead')}</p>
        <SignInForm />
      </div>
      <aside className="card h-fit p-6 md:mt-14">
        <p className="eyebrow mb-2">{t('whyPhoneTitle')}</p>
        <p className="text-[0.9375rem] text-stone">{t('whyPhoneBody')}</p>
        <hr className="rule my-5" />
        <p className="t-small text-stone">{t('expiryHint')}</p>
      </aside>
    </div>
  );
}
