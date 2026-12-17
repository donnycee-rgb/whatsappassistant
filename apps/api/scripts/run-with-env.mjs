/**
 * Runs a CLI command with the repository-root .env loaded into the child
 * environment (without overriding variables already set by the caller).
 * Prisma CLI commands need this because they do not read our env loader.
 *
 * Usage: node scripts/run-with-env.mjs prisma migrate deploy
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

if (process.env.NODE_ENV !== 'production') {
  try {
    process.loadEnvFile(path.resolve(repoRoot, '.env'));
  } catch {
    // No .env file: rely on the ambient environment (CI provides variables).
  }
}

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: run-with-env.mjs <command> [...args]');
  process.exit(2);
}

const result = spawnSync(command, args, {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
