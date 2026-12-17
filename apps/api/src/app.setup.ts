import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config/env';

/**
 * Shared HTTP hardening for main.ts and the integration tests:
 *  - security headers via helmet: strict CSP (no inline scripts), nosniff,
 *    frame denial, strict-origin-when-cross-origin referrer policy, HSTS in
 *    production, and a Permissions-Policy that disables location/camera/mic.
 *  - CORS restricted to the configured web origins, with credentials.
 *  - strict body size limits and a global /api/v1 prefix.
 *  - OpenAPI documentation (generated from the controllers) only outside production.
 */
export function configureApp(app: INestApplication, config: AppConfig): void {
  const expressApp = app.getHttpAdapter().getInstance() as {
    set: (setting: string, value: unknown) => void;
    disable: (setting: string) => void;
  };
  expressApp.disable('x-powered-by');
  if (config.trustProxyHops > 0) {
    expressApp.set('trust proxy', config.trustProxyHops);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
      noSniff: true,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'same-site' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      hsts: config.isProduction ? { maxAge: 15552000, includeSubDomains: true } : false,
    }),
  );

  app.use((_req: unknown, res: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    res.setHeader(
      'Permissions-Policy',
      'geolocation=(), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()',
    );
    next();
  });

  app.use(json({ limit: '64kb' }));
  app.use(urlencoded({ extended: false, limit: '64kb' }));

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      // Same-origin/non-browser requests have no Origin header. Browsers with
      // a foreign origin are simply not granted CORS headers.
      if (!origin || config.webOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-csrf-token'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Content-Disposition'],
    maxAge: 600,
  });

  app.setGlobalPrefix('api/v1');

  if (!config.isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('George API')
      .setDescription(
        [
          'Consent-based profile directory for Kenya. Every endpoint description states its guards, ownership checks and rate limits.',
          '',
          'Authentication uses an opaque HttpOnly session cookie (`sid` / `__Host-sid` in production).',
          'All state-changing requests (POST/PUT/PATCH/DELETE) require an allowed `Origin` header and the `x-csrf-token` header matching the `csrf` cookie.',
          'Errors use the envelope `{ "error": { "code", "requestId", "fields?" } }`. Codes such as `RATE_LIMITED`, `DAILY_LIMIT_REACHED`, `AUTH_REQUIRED`, `FORBIDDEN`, `VALIDATION_ERROR` are mapped to copy by the web app.',
          'CORS: only configured web origins receive CORS headers.',
        ].join('\n'),
      )
      .setVersion('1.0')
      .addCookieAuth('sid', { type: 'apiKey', in: 'cookie', name: 'sid' }, 'session')
      .addCookieAuth('csrf', { type: 'apiKey', in: 'cookie', name: 'csrf' }, 'csrf')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      customSiteTitle: 'George API docs',
      swaggerOptions: { withCredentials: true },
    });
  }
}
