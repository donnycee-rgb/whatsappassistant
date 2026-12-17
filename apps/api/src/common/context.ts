import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@george/shared';

export interface RequestContextData {
  requestId: string;
  ip: string;
  ipHash: string;
  userAgent: string | null;
}

export interface AuthUser {
  id: string;
  role: Role;
  phone: string;
  sessionId: string;
}

const storage = new AsyncLocalStorage<RequestContextData>();

export function runWithRequestContext<T>(data: RequestContextData, fn: () => T): T {
  return storage.run(data, fn);
}

export function currentRequestContext(): RequestContextData | undefined {
  return storage.getStore();
}

export function currentRequestId(): string | null {
  return storage.getStore()?.requestId ?? null;
}
