import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowRight, Briefcase, Eye, EyeOff, KeyRound, PhoneCall, ShieldCheck, Stamp } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { HomeSearchForm } from '@/components/home-search-form';
import { localizedMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'home' });
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'home' });

  const visibilityTiers = [
    { number: '01', icon: Eye, title: t('howPublicTitle'), body: t('howPublicBody'), tone: 'text-forest' },
    { number: '02', icon: KeyRound, title: t('howApprovedTitle'), body: t('howApprovedBody'), tone: 'text-terracotta' },
    { number: '03', icon: EyeOff, title: t('howHiddenTitle'), body: t('howHiddenBody'), tone: 'text-stone' },
  ];

  const steps = [
    { number: 'I', icon: PhoneCall, title: t('step1Title'), body: t('step1Body') },
    { number: 'II', icon: Stamp, title: t('step2Title'), body: t('step2Body') },
    { number: 'III', icon: ShieldCheck, title: t('step3Title'), body: t('step3Body') },
  ];

  return (
    <div>
      {/* Hero */}
      <section className="border-b border-line">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 pb-14 pt-12 sm:px-6 md:grid-cols-[1.25fr_0.95fr] md:pb-20 md:pt-16">
          <div>
            <p className="eyebrow">{t('eyebrow')}</p>
            <h1 className="mt-3 max-w-xl text-[2.4rem] leading-[1.08] sm:text-[3rem]">{t('title')}</h1>
            <p className="t-lead mt-5 max-w-xl text-stone">{t('lead')}</p>
            <HomeSearchForm />
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[0.9375rem]">
              <Link href="/search" className="link inline-flex items-center gap-1">
                {t('browseAll')}
                <ArrowRight aria-hidden size={15} strokeWidth={1.5} />
              </Link>
              <Link href="/signin" className="link">
                {t('haveProfile')}
              </Link>
            </div>
          </div>

          {/* Editorial index card */}
          <aside className="card relative self-start overflow-hidden p-6 md:mt-10" aria-hidden>
            <div className="flex items-center justify-between border-b border-ink pb-3">
              <span className="eyebrow !text-ink">{t('cardTitle')}</span>
              <span className="mono text-xs text-stone">No. 001</span>
            </div>
            <dl className="mt-4 space-y-3 text-[0.9375rem]">
              <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-line pb-3">
                <dt className="eyebrow">{t('cardListedFor')}</dt>
                <dd className="text-right">{t('cardListedForValue')}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-line pb-3">
                <dt className="eyebrow">{t('cardFoundBy')}</dt>
                <dd className="text-right">{t('cardFoundByValue')}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-line pb-3">
                <dt className="eyebrow">{t('cardContacts')}</dt>
                <dd className="text-right">{t('cardContactsValue')}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="eyebrow">{t('cardHidden')}</dt>
                <dd className="text-right">{t('cardHiddenValue')}</dd>
              </div>
            </dl>
            <p className="mt-6 border-t border-ink pt-3 font-display text-[1.15rem] italic leading-snug text-ink [font-variation-settings:'opsz'_36,'SOFT'_100]">
              &ldquo;{t('cardQuote')}&rdquo;
            </p>
            <div className="mt-4 flex items-end gap-1">
              {Array.from({ length: 14 }).map((_, index) => (
                <span
                  key={index}
                  className={`bg-ink ${index % 4 === 0 ? 'h-6 w-1' : index % 4 === 1 ? 'h-5 w-0.5' : index % 4 === 2 ? 'h-6 w-1.5' : 'h-4 w-0.5'}`}
                />
              ))}
            </div>
          </aside>
        </div>
      </section>

      {/* How sharing works */}
      <section className="border-b border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <p className="eyebrow">01</p>
          <h2 className="mt-2 max-w-2xl">{t('howTitle')}</h2>
          <p className="t-lead mt-3 max-w-2xl text-stone">{t('howLead')}</p>
          <ol className="mt-10 grid gap-px overflow-hidden rounded-card border border-line bg-line md:grid-cols-3">
            {visibilityTiers.map((tier) => (
              <li key={tier.number} className="bg-surface p-6">
                <div className="flex items-center justify-between">
                  <span className="mono text-sm text-stone">{tier.number}</span>
                  <tier.icon aria-hidden size={22} strokeWidth={1.5} className={tier.tone} />
                </div>
                <h3 className="mt-5">{tier.title}</h3>
                <p className="mt-2 text-[0.9375rem] text-stone">{tier.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Steps */}
      <section className="border-b border-line">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <p className="eyebrow">02</p>
          <h2 className="mt-2 max-w-2xl">{t('stepsTitle')}</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {steps.map((step) => (
              <li key={step.number} className="border-t-2 border-ink pt-5">
                <div className="flex items-center justify-between">
                  <span className="font-display text-[1.6rem] font-semibold leading-none text-forest">{step.number}</span>
                  <step.icon aria-hidden size={22} strokeWidth={1.5} className="text-stone" />
                </div>
                <h3 className="mt-4">{step.title}</h3>
                <p className="mt-2 text-[0.9375rem] text-stone">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Business + privacy */}
      <section>
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-16 sm:px-6 md:grid-cols-2">
          <div className="card flex flex-col p-7">
            <div className="flex items-center gap-2 text-forest">
              <Briefcase aria-hidden size={20} strokeWidth={1.5} />
              <span className="eyebrow">03</span>
            </div>
            <h2 className="mt-4">{t('businessTitle')}</h2>
            <p className="mt-3 flex-1 text-stone">{t('businessBody')}</p>
            <div className="mt-6">
              <Link href="/business/customers" className="btn btn-secondary">
                {t('businessAction')}
                <ArrowRight aria-hidden size={16} strokeWidth={1.5} />
              </Link>
            </div>
          </div>
          <div className="card flex flex-col p-7">
            <div className="flex items-center gap-2 text-terracotta">
              <ShieldCheck aria-hidden size={20} strokeWidth={1.5} />
              <span className="eyebrow">04</span>
            </div>
            <h2 className="mt-4">{t('privacyTitle')}</h2>
            <p className="mt-3 flex-1 text-stone">{t('privacyBody')}</p>
            <div className="mt-6">
              <Link href="/privacy" className="btn btn-secondary">
                {t('privacyAction')}
                <ArrowRight aria-hidden size={16} strokeWidth={1.5} />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
