import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { ProfileEditor } from './profile-editor';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'me' });
}

export default async function MePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProfileEditor />;
}
