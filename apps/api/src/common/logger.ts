import pino, { type Logger } from 'pino';
import type { LogLevel } from '../config/env';

let rootLogger: Logger | null = null;

export function initLogger(level: LogLevel): Logger {
  rootLogger = pino({
    level,
    base: { service: 'george-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    // Never serialise cookies, auth headers or request bodies.
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        'cookie',
        'authorization',
        'phone',
        'code',
      ],
      censor: '[redacted]',
    },
  });
  return rootLogger;
}

export function getLogger(): Logger {
  if (!rootLogger) {
    rootLogger = pino({ level: 'info', base: { service: 'george-api' } });
  }
  return rootLogger;
}


export function createNestLogger(logger: Logger): {
  log: (message: unknown, context?: string) => void;
  error: (message: unknown, stack?: string, context?: string) => void;
  warn: (message: unknown, context?: string) => void;
  debug: (message: unknown, context?: string) => void;
  verbose: (message: unknown, context?: string) => void;
} {
  return {
    log: (message, context) => logger.info({ context }, String(message)),
    error: (message, stack, context) => logger.error({ context, stack }, String(message)),
    warn: (message, context) => logger.warn({ context }, String(message)),
    debug: (message, context) => logger.debug({ context }, String(message)),
    verbose: (message, context) => logger.trace({ context }, String(message)),
  };
}
