import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { PrivacyClient } from './privacy-client';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'myPrivacy' });
}

export default async function PrivacyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <PrivacyClient />;
}
