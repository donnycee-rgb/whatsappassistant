/**
 * Application error with a stable machine code. The web app maps `code` (and
 * `fields` keys) to translated copy; the API never sends prose to clients.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly options: {
      fields?: Record<string, string>;
      retryAfterSeconds?: number;
    } = {},
  ) {
    super(code);
    this.name = 'AppError';
  }

  static badRequest(code: string, fields?: Record<string, string>): AppError {
    return new AppError(400, code, { fields });
  }

  static unauthorized(code = 'AUTH_REQUIRED'): AppError {
    return new AppError(401, code);
  }

  static forbidden(code = 'FORBIDDEN'): AppError {
    return new AppError(403, code);
  }

  static notFound(code = 'NOT_FOUND'): AppError {
    return new AppError(404, code);
  }

  static conflict(code: string): AppError {
    return new AppError(409, code);
  }

  static tooMany(retryAfterSeconds: number, code = 'RATE_LIMITED'): AppError {
    return new AppError(429, code, { retryAfterSeconds });
  }

  static serviceUnavailable(code = 'SERVICE_UNAVAILABLE'): AppError {
    return new AppError(503, code);
  }
}
