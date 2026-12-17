import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { seedLookups } from '../prisma/lookups';
import { loadConfig } from '../src/config/env';

/**
 * Prepares the integration-test database:
 *  1. Creates the database named in TEST_DATABASE_URL if it does not exist.
 *  2. Applies Prisma migrations to it.
 *  3. Loads the lookup tables (same seed as development).
 * Only databases whose name ends in `_test` are touched.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.testDatabaseUrl) throw new Error('TEST_DATABASE_URL is required outside production');

  const testUrl = new URL(config.testDatabaseUrl);
  const dbName = decodeURIComponent(testUrl.pathname.replace(/^\//, ''));
  if (!/^[A-Za-z0-9_]+$/.test(dbName) || !dbName.endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must point to a database whose name ends with "_test"');
  }

  const adminUrl = new URL(config.testDatabaseUrl);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  try {
    const rows = await admin.$queryRaw<{ present: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${dbName}) AS present
    `;
    if (!rows[0]?.present) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
      console.log(`Created test database "${dbName}"`);
    }
  } finally {
    await admin.$disconnect();
  }

  const apiRoot = path.resolve(__dirname, '..');
  const prismaCli = require.resolve('prisma/build/index.js');
  const migrate = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: config.testDatabaseUrl },
    stdio: 'inherit',
  });
  if (migrate.status !== 0) {
    throw new Error('prisma migrate deploy failed for the test database');
  }

  const prisma = new PrismaClient({ datasources: { db: { url: config.testDatabaseUrl } } });
  try {
    await seedLookups(prisma);
  } finally {
    await prisma.$disconnect();
  }
  console.log(`Test database "${dbName}" is ready.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
