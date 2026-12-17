import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Lock, Search } from 'lucide-react';
import type { LookupsResponse, VisibleProfile } from '@george/shared';
import { Link } from '@/i18n/navigation';
import { serverGetOptional } from '@/lib/server-api';
import { ProfileView } from './profile-view';

type Props = { params: Promise<{ locale: string; handle: string }> };

interface Loaded {
  ok: boolean;
  profile: VisibleProfile | null;
}

async function loadProfile(handle: string): Promise<Loaded> {
  if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(handle)) {
    return { ok: true, profile: null };
  }
  try {
    const profile = await serverGetOptional<VisibleProfile>(`/profiles/${encodeURIComponent(handle)}`);
    return { ok: true, profile };
  } catch {
    return { ok: false, profile: null };
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, handle } = await params;
  const t = await getTranslations({ locale, namespace: 'profile' });
  const normalized = decodeURIComponent(handle).toLowerCase();
  const loaded = await loadProfile(normalized);
  const name = loaded.profile?.displayName ?? t('fallbackName', { handle: normalized });
  return {
    title: t('metaTitle', { name }),
    description: t('metaDescription', { name }),
    robots: loaded.profile ? undefined : { index: false },
  };
}

/**
 * Public profile page. Rendered on the server with the anonymous view of the
 * visibility service so links and crawlers get complete HTML; the client
 * upgrades the view when a signed-in viewer (owner or approved person) loads it.
 */
export default async function PublicProfilePage({ params }: Props) {
  const { locale, handle } = await params;
  setRequestLocale(locale);
  const normalized = decodeURIComponent(handle).toLowerCase();

  const t = await getTranslations({ locale, namespace: 'profile' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });

  const loaded = await loadProfile(normalized);

  if (!loaded.ok) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center sm:px-6" role="alert">
        <p className="eyebrow mb-2">@{normalized}</p>
        <h1>{tCommon('errorTitle')}</h1>
        <p className="t-lead mt-3 text-stone">{tCommon('errorBody')}</p>
        <div className="mt-8 flex justify-center">
          <Link href="/search" className="btn btn-primary">
            {t('backToSearch')}
          </Link>
        </div>
      </div>
    );
  }

  if (!loaded.profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center sm:px-6">
        <span
          aria-hidden
          className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-stone"
        >
          <Lock size={22} strokeWidth={1.5} />
        </span>
        <p className="eyebrow mb-2">@{normalized}</p>
        <h1>{t('suspendedOrMissingTitle')}</h1>
        <p className="t-lead mt-3 text-stone">{t('suspendedOrMissingBody')}</p>
        <div className="mt-8 flex justify-center">
          <Link href="/search" className="btn btn-primary">
            <Search aria-hidden size={17} strokeWidth={1.5} />
            {tCommon('notFoundSearch')}
          </Link>
        </div>
      </div>
    );
  }

  const lookups = await serverGetOptional<LookupsResponse>('/lookups').catch(() => null);

  return (
    <ProfileView
      initial={loaded.profile}
      handle={normalized}
      reportReasons={lookups?.reportReasons ?? []}
    />
  );
}
