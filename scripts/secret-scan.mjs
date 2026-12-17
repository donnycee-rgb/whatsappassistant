#!/usr/bin/env node
/**
 * Dependency-free secret scan for tracked files. Fails (exit code 1) when a
 * file that git tracks looks like it contains a real credential, or when an
 * environment file other than `.env.example` is tracked.
 *
 * Usage: node scripts/secret-scan.mjs
 *
 * This is a safety net, not a replacement for a dedicated scanner. CI also runs
 * gitleaks (see .github/workflows/ci.yml).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BYTES = 1_000_000;

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

const findings = [];

// 1. Environment files must never be tracked, except the documented template.
for (const file of tracked) {
  const name = basename(file);
  if (/^\.env(\..+)?$/.test(name) && name !== '.env.example') {
    findings.push(`${file}: environment file is tracked (only .env.example may be committed)`);
  }
}

// 2. Content patterns for well-known credential formats.
const patterns = [
  { name: 'private key block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'AWS access key id', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { name: 'Slack token', regex: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'Anthropic or OpenAI style key', regex: /\bsk-(?:ant-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  {
    name: 'credentials inside a connection string',
    // user:password@host where the password is not an obvious placeholder.
    regex: /\b(?:postgres(?:ql)?|redis|rediss|mongodb|mysql):\/\/[^\s:@/]+:(?!replace-with|password|changeme|\$\{|<)[^\s@/]{8,}@/i,
  },
];

const skipExtensions = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip|gz|lock)$/i;

for (const file of tracked) {
  if (skipExtensions.test(file) || file.endsWith('pnpm-lock.yaml')) continue;
  const full = resolve(root, file);
  let size;
  try {
    size = statSync(full).size;
  } catch {
    continue; // deleted in the working tree
  }
  if (size > MAX_BYTES) continue;
  const text = readFileSync(full, 'utf8');
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const { name, regex } of patterns) {
      if (regex.test(line)) {
        findings.push(`${file}:${index + 1}: possible ${name}`);
      }
    }
  });
}

if (findings.length > 0) {
  console.error('Secret scan failed. Review these locations (values are not printed):');
  for (const finding of findings) console.error(`  - ${finding}`);
  console.error('If a real secret was committed, revoke it and create a new one; deleting it is not enough.');
  process.exit(1);
}

console.log(`Secret scan passed (${tracked.length} tracked files checked).`);
