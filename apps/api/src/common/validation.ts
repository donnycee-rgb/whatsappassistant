import type { ExecutionContext } from '@nestjs/common';
import { createParamDecorator } from '@nestjs/common';
import type { ZodType } from 'zod';
import { AppError } from './errors';

const KEY_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9_]+)+$/;

/**
 * Validates a value with a zod schema. Every issue message is expected to be
 * an i18n key (e.g. "validation.phone.invalid"); anything else is normalised
 * to a generic key so that no untranslated prose ever reaches a client.
 */
export function parseOrThrow<T extends ZodType>(schema: T, value: unknown): T['_output'] {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : '_';
    const message = KEY_PATTERN.test(issue.message) ? issue.message : 'validation.invalid';
    if (!(path in fields)) fields[path] = message;
  }
  throw new AppError(400, 'VALIDATION_ERROR', { fields });
}

function readRequest(ctx: ExecutionContext, property: 'body' | 'query' | 'params'): unknown {
  const req = ctx.switchToHttp().getRequest<Record<string, unknown>>();
  const value = req[property];
  if (property === 'body') return value ?? {};
  return value ?? {};
}

/**
 * Parameter decorators that validate and narrow the value with zod.
 * Usage: `@ZBody(verifyOtpSchema) body: VerifyOtpInput`.
 */
export function ZBody<T extends ZodType>(schema: T) {
  return createParamDecorator((_data: unknown, ctx: ExecutionContext) =>
    parseOrThrow(schema, readRequest(ctx, 'body')),
  )();
}

export function ZQuery<T extends ZodType>(schema: T) {
  return createParamDecorator((_data: unknown, ctx: ExecutionContext) =>
    parseOrThrow(schema, readRequest(ctx, 'query')),
  )();
}

export function ZParam<T extends ZodType>(schema: T) {
  return createParamDecorator((_data: unknown, ctx: ExecutionContext) =>
    parseOrThrow(schema, readRequest(ctx, 'params')),
  )();
}
