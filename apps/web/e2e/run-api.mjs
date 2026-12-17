/**
 * Starts the built API for the Playwright run and copies its output to
 * `.e2e/api.log`. In development the API prints each sign-in code to its log
 * (SMS_PROVIDER=console), and the end-to-end test reads that file to complete
 * the OTP step exactly like a person reading a text message.
 *
 * Playwright starts this through `webServer` in playwright.config.ts.
 * Prerequisite: the API is built (`pnpm --filter @george/api build`).
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../api');
const logDir = path.resolve(here, '../.e2e');
const logFile = path.join(logDir, 'api.log');
const entry = path.join(apiDir, 'dist', 'main.js');

if (!existsSync(entry)) {
  console.error('The API is not built. Run: pnpm --filter @george/api build');
  process.exit(1);
}

mkdirSync(logDir, { recursive: true });
writeFileSync(logFile, '');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to start the e2e API with NODE_ENV=production.');
  process.exit(1);
}

const child = spawn(process.execPath, ['--enable-source-maps', entry], {
  cwd: apiDir,
  env: {
    ...process.env,
    NODE_ENV: 'development',
    // The console provider is what makes the OTP readable from the log.
    SMS_PROVIDER: 'console',
    LOG_LEVEL: 'info',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

function forward(stream, target) {
  stream.on('data', (chunk) => {
    target.write(chunk);
    appendFileSync(logFile, chunk);
  });
}
forward(child.stdout, process.stdout);
forward(child.stderr, process.stderr);

function stop() {
  if (!child.killed) child.kill('SIGTERM');
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('exit', stop);
child.on('exit', (code) => process.exit(code ?? 0));
