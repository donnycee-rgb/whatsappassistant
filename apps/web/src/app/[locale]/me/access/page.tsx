import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { AccessClient } from './access-client';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'access' });
}

export default async function AccessPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <AccessClient />;
}
