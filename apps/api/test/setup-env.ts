import path from 'node:path';
import { config as loadDotenv } from 'dotenv';

/**
 * Integration/unit test environment. Runs before any module is imported:
 *  - NODE_ENV=test
 *  - loads the repository-root .env (if present) WITHOUT overriding real env vars
 *  - points DATABASE_URL at TEST_DATABASE_URL (a separate `_test` database)
 *  - defaults rate-limit counters to bypass mode so unrelated tests never
 *    exhaust shared buckets; rate-limit-specific tests delete
 *    RATE_LIMIT_TEST_BYPASS themselves before booting the app.
 */
process.env.NODE_ENV = 'test';
if (!process.env.LOG_LEVEL) process.env.LOG_LEVEL = 'silent';

const rootEnv = path.resolve(__dirname, '../../../.env');
loadDotenv({ path: rootEnv, override: false, quiet: true });

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must be set (see .env.example) before running the API test suite');
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!process.env.SMS_PROVIDER) process.env.SMS_PROVIDER = 'console';
if (!process.env.RATE_LIMIT_TEST_BYPASS) process.env.RATE_LIMIT_TEST_BYPASS = 'true';
