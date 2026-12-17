'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  FileSearch,
  FolderLock,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { useSession, useTheme, useToast } from '@/components/providers';

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { status, me, signOut } = useSession();
  const { preference, setPreference } = useTheme();
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const authenticated = status === 'authenticated' && me !== null;
  const isStaff = authenticated && (me.user.role === 'STAFF' || me.user.role === 'ADMIN');
  const isAdmin = authenticated && me.user.role === 'ADMIN';

  const primaryLinks: { href: string; label: string; icon: typeof Search }[] = [
    { href: '/search', label: t('nav.search'), icon: Search },
  ];
  const accountLinks: { href: string; label: string; icon: typeof Search; show: boolean }[] = [
    { href: '/me', label: t('nav.myProfile'), icon: UserRound, show: true },
    { href: '/me/access', label: t('nav.access'), icon: FileSearch, show: true },
    { href: '/me/privacy', label: t('nav.privacy'), icon: FolderLock, show: true },
    { href: '/business/customers', label: t('nav.business'), icon: Briefcase, show: true },
    { href: '/admin/reports', label: t('nav.adminReports'), icon: ShieldCheck, show: isStaff },
    { href: '/admin/audit', label: t('nav.adminAudit'), icon: ShieldCheck, show: isStaff },
  ];

  const nextLocale = locale === 'en' ? 'sw' : 'en';
  const switchLabel = locale === 'en' ? t('common.otherLanguageName') : t('common.otherLanguageName');
  const shortLocale = nextLocale.toUpperCase();

  const themeIcon =
    preference === 'light' ? (
      <Sun aria-hidden size={18} strokeWidth={1.5} />
    ) : preference === 'dark' ? (
      <Moon aria-hidden size={18} strokeWidth={1.5} />
    ) : (
      <Monitor aria-hidden size={18} strokeWidth={1.5} />
    );
  const themeLabel =
    preference === 'light'
      ? t('common.themeLight')
      : preference === 'dark'
        ? t('common.themeDark')
        : t('common.themeSystem');

  function cycleTheme() {
    const order = ['light', 'dark', 'system'] as const;
    const next = order[(order.indexOf(preference) + 1) % order.length] ?? 'system';
    setPreference(next);
  }

  async function handleSignOut() {
    await signOut();
    notify(t('common.signOut'));
    router.push('/');
    router.refresh();
  }

  return (
    <header className="masthead-rule sticky top-0 z-40 bg-paper">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="group flex items-baseline gap-1.5" aria-label={t('common.appName')}>
          <span className="font-display text-[1.7rem] font-semibold leading-none tracking-tight [font-variation-settings:'opsz'_120,'SOFT'_80]">
            George
          </span>
          <span aria-hidden className="mb-[3px] inline-block h-2 w-2 bg-terracotta" />
        </Link>

        <nav aria-label={t('common.primaryNav')} className="hidden items-center gap-1 lg:flex">
          {primaryLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(pathname, item.href) ? 'page' : undefined}
              className={`rounded-field px-3 py-1.5 text-[0.9375rem] font-medium transition-colors hover:bg-line/40 ${
                isActive(pathname, item.href) ? 'text-forest' : 'text-ink'
              }`}
            >
              {item.label}
            </Link>
          ))}
          {authenticated
            ? accountLinks
                .filter((item) => item.show)
                .map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive(pathname, item.href) ? 'page' : undefined}
                    className={`rounded-field px-3 py-1.5 text-[0.9375rem] font-medium transition-colors hover:bg-line/40 ${
                      isActive(pathname, item.href) ? 'text-forest' : 'text-ink'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))
            : null}
        </nav>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={cycleTheme}
            className="btn btn-ghost btn-sm px-2"
            aria-label={`${t('common.theme')}: ${themeLabel}`}
            title={`${t('common.theme')}: ${themeLabel}`}
          >
            {themeIcon}
          </button>
          <Link
            href={pathname}
            locale={nextLocale}
            className="btn btn-ghost btn-sm px-2 font-mono text-[0.8125rem]"
            aria-label={`${t('common.language')}: ${switchLabel}`}
            hrefLang={nextLocale}
            lang={nextLocale}
          >
            {shortLocale}
          </Link>

          {authenticated ? (
            <button type="button" onClick={handleSignOut} className="btn btn-secondary btn-sm hidden sm:inline-flex">
              <LogOut aria-hidden size={16} strokeWidth={1.5} />
              {t('common.signOut')}
            </button>
          ) : status === 'anonymous' ? (
            <Link href="/signin" className="btn btn-primary btn-sm hidden sm:inline-flex">
              <LogIn aria-hidden size={16} strokeWidth={1.5} />
              {t('common.signIn')}
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="btn btn-ghost btn-sm px-2 lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? t('common.closeMenu') : t('common.openMenu')}
          >
            {open ? <X aria-hidden size={20} strokeWidth={1.5} /> : <Menu aria-hidden size={20} strokeWidth={1.5} />}
          </button>
        </div>
      </div>

      {open ? (
        <div id="mobile-menu" ref={panelRef} className="border-t border-line bg-surface lg:hidden">
          <nav aria-label={t('common.primaryNav')} className="mx-auto flex max-w-6xl flex-col gap-0.5 px-4 py-3 sm:px-6">
            {primaryLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center gap-2.5 rounded-field px-2 py-2 text-ink hover:bg-line/40"
              >
                <item.icon aria-hidden size={18} strokeWidth={1.5} />
                {item.label}
              </Link>
            ))}
            {authenticated ? (
              <>
                <hr className="rule my-2" />
                <p className="eyebrow px-2 pb-1">{t('nav.account')}</p>
                {accountLinks
                  .filter((item) => item.show)
                  .map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="flex items-center gap-2.5 rounded-field px-2 py-2 text-ink hover:bg-line/40"
                    >
                      <item.icon aria-hidden size={18} strokeWidth={1.5} />
                      {item.label}
                    </Link>
                  ))}
                {isAdmin ? null : null}
                <hr className="rule my-2" />
                <button type="button" onClick={handleSignOut} className="btn btn-secondary w-full">
                  <LogOut aria-hidden size={16} strokeWidth={1.5} />
                  {t('common.signOut')}
                </button>
              </>
            ) : status === 'anonymous' ? (
              <Link href="/signin" className="btn btn-primary mt-2 w-full">
                <LogIn aria-hidden size={16} strokeWidth={1.5} />
                {t('common.signIn')}
              </Link>
            ) : null}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
