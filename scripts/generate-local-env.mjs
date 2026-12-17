#!/usr/bin/env node
/**
 * Generates a local `.env` from `.env.example` with fresh random secrets for
 * the Docker Compose services and the API. Development convenience only.
 * Refuses to overwrite an existing `.env` unless `--force` is passed.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const examplePath = resolve(root, '.env.example');
const envPath = resolve(root, '.env');

if (existsSync(envPath) && !process.argv.includes('--force')) {
  console.error('.env already exists. Pass --force to regenerate it.');
  process.exit(1);
}

const hex = (bytes) => randomBytes(bytes).toString('hex');
const b64 = (bytes) => randomBytes(bytes).toString('base64');

const pgPassword = hex(18);
const redisPassword = hex(18);
const minioPassword = hex(18);
const otpSecret = b64(48);
const dataKey = b64(32);

const values = new Map([
  ['POSTGRES_PASSWORD', pgPassword],
  ['REDIS_PASSWORD', redisPassword],
  ['MINIO_ROOT_PASSWORD', minioPassword],
  ['OTP_HMAC_SECRET', otpSecret],
  ['DATA_ENCRYPTION_KEYS', `k1:${dataKey}`],
  ['S3_SECRET_KEY', minioPassword],
]);

const lines = readFileSync(examplePath, 'utf8').split(/\r?\n/);
const out = lines.map((line) => {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (!match) return line;
  const key = match[1];
  if (values.has(key)) return `${key}=${values.get(key)}`;
  if (key === 'DATABASE_URL') {
    return `${key}=postgresql://george:${pgPassword}@localhost:5432/george?schema=public`;
  }
  if (key === 'TEST_DATABASE_URL') {
    return `${key}=postgresql://george:${pgPassword}@localhost:5432/george_test?schema=public`;
  }
  if (key === 'REDIS_URL') {
    return `${key}=redis://:${redisPassword}@localhost:6379`;
  }
  return line;
});

writeFileSync(envPath, out.join('\n'), { encoding: 'utf8', mode: 0o600 });
console.log('Wrote .env with freshly generated local secrets.');
