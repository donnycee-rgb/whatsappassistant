import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { Logger } from 'pino';
import { APP_CONFIG, APP_LOGGER } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { runWithRequestContext } from '../context';
import { type AppRequest, cookieNames, parseCookies, setCookie } from '../http';
import { CryptoService } from '../../infra/crypto.service';

/**
 * Assigns a request ID, establishes the async request context, ensures a CSRF
 * cookie exists for the double-submit check, and writes one structured access
 * log line per request. Query strings, bodies, cookies and phone numbers are
 * never logged; IPs are logged only as keyed hashes.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(APP_LOGGER) private readonly logger: Logger,
    private readonly crypto: CryptoService,
  ) {}

  use(req: AppRequest, res: Response, next: NextFunction): void {
    const requestId = randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'no-store');

    const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const ipHash = this.crypto.hashIp(ip);
    req.ipHash = ipHash;
    const userAgent =
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 200) : null;

    const names = cookieNames(this.config);
    const cookies = parseCookies(req.headers.cookie);
    if (!cookies[names.csrf]) {
      setCookie(res, this.config, names.csrf, this.crypto.generateCsrfToken(), {
        httpOnly: false,
        maxAgeSeconds: 7 * 24 * 60 * 60,
      });
    }

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Math.round((Number(process.hrtime.bigint() - startedAt) / 1e6) * 10) / 10;
      this.logger.info(
        {
          requestId,
          method: req.method,
          path: (req.originalUrl ?? '').split('?')[0],
          status: res.statusCode,
          durationMs,
          ipHash,
        },
        'request',
      );
    });

    runWithRequestContext({ requestId, ip, ipHash, userAgent }, () => next());
  }
}
