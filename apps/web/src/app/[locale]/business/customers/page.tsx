import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { BusinessClient } from './business-client';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'business' });
}

export default async function BusinessPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <BusinessClient />;
}
