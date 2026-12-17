import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../src/config/env';
import { seedLookups } from './lookups';

/**
 * Development/test seed: loads the reference lookup tables only (no users, no
 * profiles, no sample content). Refuses to run against production.
 * Usage: pnpm --filter @george/api db:seed   (optionally DATABASE_URL=... )
 */
async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed lookup data when NODE_ENV=production');
  }
  const config = loadConfig();
  const prisma = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  try {
    await seedLookups(prisma);
    const [counties, industries, occupations, orgTypes, reasons, presets] = await Promise.all([
      prisma.county.count(),
      prisma.industry.count(),
      prisma.occupation.count(),
      prisma.organisationType.count(),
      prisma.reportReason.count(),
      prisma.statusPreset.count(),
    ]);
    console.log(
      `Lookups seeded: ${counties} counties, ${industries} industries, ${occupations} occupations, ${orgTypes} organisation types, ${reasons} report reasons, ${presets} status presets.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
