import { ArgumentsHost, Catch, type ExceptionFilter, HttpException, Inject } from '@nestjs/common';
import type { Logger } from 'pino';
import { APP_LOGGER } from '../../config/config.tokens';
import { AppError } from '../errors';
import type { AppRequest, AppResponse } from '../http';

interface BodyParserLikeError {
  status?: number;
  statusCode?: number;
  type?: string;
  name?: string;
  code?: string;
  message?: string;
}

/**
 * Converts every thrown value into the stable error envelope:
 *   { "error": { "code": "...", "requestId": "...", "fields": { ... } } }
 * Stack traces, internal messages and database details are never sent to
 * clients; unexpected errors are logged server-side with the request ID.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(@Inject(APP_LOGGER) private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<AppResponse>();
    const req = ctx.getRequest<AppRequest>();
    const requestId = req.requestId ?? 'unknown';

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let fields: Record<string, string> | undefined;
    let retryAfterSeconds: number | undefined;

    if (exception instanceof AppError) {
      status = exception.status;
      code = exception.code;
      fields = exception.options.fields;
      retryAfterSeconds = exception.options.retryAfterSeconds;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = this.mapStatus(status);
      if (status >= 500) {
        this.logger.error(
          { requestId, status, err: describeError(exception) },
          'http exception',
        );
      }
    } else if (isErrorLike(exception)) {
      const statusFromError = exception.status ?? exception.statusCode;
      if (exception.name === 'MulterError') {
        status = exception.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        code = exception.code === 'LIMIT_FILE_SIZE' ? 'UPLOAD_TOO_LARGE' : 'UPLOAD_INVALID';
      } else if (typeof statusFromError === 'number' && statusFromError >= 400 && statusFromError < 500) {
        status = statusFromError;
        code = this.mapStatus(status);
      } else if (exception.name === 'PrismaClientKnownRequestError' || exception.name === 'PrismaClientValidationError') {
        status = 500;
        code = 'INTERNAL_ERROR';
        this.logger.error({ requestId, err: describeError(exception) }, 'database error');
      } else {
        this.logger.error({ requestId, err: describeError(exception) }, 'unhandled error');
      }
    } else {
      this.logger.error({ requestId, err: { message: String(exception) } }, 'unhandled non-error');
    }

    if (res.headersSent) return;
    if (retryAfterSeconds !== undefined) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
    }
    res.status(status).json({
      error: {
        code,
        requestId,
        ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
      },
    });
  }

  private mapStatus(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'AUTH_REQUIRED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 405:
        return 'METHOD_NOT_ALLOWED';
      case 409:
        return 'CONFLICT';
      case 413:
        return 'PAYLOAD_TOO_LARGE';
      case 415:
        return 'UNSUPPORTED_MEDIA_TYPE';
      case 429:
        return 'RATE_LIMITED';
      case 503:
        return 'SERVICE_UNAVAILABLE';
      default:
        return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
    }
  }
}

function isErrorLike(value: unknown): value is BodyParserLikeError & Error {
  return value instanceof Error;
}

function describeError(error: Error): { name: string; message: string; stack?: string } {
  return {
    name: error.name,
    // Prisma client validation messages can echo query details; keep them in
    // server logs only, truncated.
    message: error.message.slice(0, 500),
    ...(process.env.NODE_ENV !== 'production' ? { stack: error.stack?.slice(0, 2000) } : {}),
  };
}
