import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { OnboardingForm } from './onboarding-form';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'onboarding' });
}

export default async function OnboardingPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'onboarding' });

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 md:py-14">
      <header className="mb-8 border-b border-line pb-6">
        <p className="eyebrow mb-2">George</p>
        <h1>{t('title')}</h1>
        <p className="t-lead mt-3 max-w-2xl text-stone">{t('lead')}</p>
      </header>
      <OnboardingForm />
    </div>
  );
}
