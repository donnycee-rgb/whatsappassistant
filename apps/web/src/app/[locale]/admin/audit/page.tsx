import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { localizedMetadata } from '@/lib/metadata';
import { AuditClient } from './audit-client';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return localizedMetadata({ params, namespace: 'adminAudit' });
}

export default async function AdminAuditPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <AuditClient />;
}
