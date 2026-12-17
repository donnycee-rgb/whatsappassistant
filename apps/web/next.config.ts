import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

// Load the repository-root .env for local development (Next only auto-loads
// env files inside apps/web). Real environment variables always win and
// production must inject values through the platform, not a file.
loadEnv({ path: path.resolve(process.cwd(), '../../.env'), override: false, quiet: true });

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
};

export default withNextIntl(nextConfig);
