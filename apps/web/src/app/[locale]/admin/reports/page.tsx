import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { ReportsClient } from './reports-client';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'adminReports' });
}

export default async function AdminReportsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ReportsClient />;
}
