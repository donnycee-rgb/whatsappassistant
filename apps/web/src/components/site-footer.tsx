import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export async function SiteFooter() {
  const t = await getTranslations();
  const year = new Date().getFullYear();

  return (
    <footer className="mt-20 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <p className="flex items-baseline gap-1.5">
            <span className="font-display text-[1.5rem] font-semibold leading-none">George</span>
            <span aria-hidden className="mb-[3px] inline-block h-1.5 w-1.5 bg-terracotta" />
          </p>
          <p className="t-small mt-3 max-w-sm text-stone">{t('footer.tagline')}</p>
          <p className="t-small mt-3 max-w-sm text-stone">{t('footer.builtFor')}</p>
        </div>
        <div>
          <p className="eyebrow mb-3">{t('footer.product')}</p>
          <ul className="space-y-2 text-[0.9375rem]">
            <li>
              <Link href="/search" className="hover:text-forest">
                {t('nav.search')}
              </Link>
            </li>
            <li>
              <Link href="/me" className="hover:text-forest">
                {t('nav.myProfile')}
              </Link>
            </li>
            <li>
              <Link href="/business/customers" className="hover:text-forest">
                {t('nav.business')}
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-3">{t('footer.account')}</p>
          <ul className="space-y-2 text-[0.9375rem]">
            <li>
              <Link href="/signin" className="hover:text-forest">
                {t('nav.signIn')}
              </Link>
            </li>
            <li>
              <Link href="/me/access" className="hover:text-forest">
                {t('nav.access')}
              </Link>
            </li>
            <li>
              <Link href="/me/privacy" className="hover:text-forest">
                {t('nav.privacy')}
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-3">{t('footer.legal')}</p>
          <ul className="space-y-2 text-[0.9375rem]">
            <li>
              <Link href="/privacy" className="hover:text-forest">
                {t('footer.privacy')}
              </Link>
            </li>
            <li>
              <Link href="/terms" className="hover:text-forest">
                {t('footer.terms')}
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-5 text-stone sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="t-small">
            © {year} George. {t('footer.rights')}
          </p>
          <p className="mono text-xs tracking-wide">Nairobi · Kenya</p>
        </div>
      </div>
    </footer>
  );
}
