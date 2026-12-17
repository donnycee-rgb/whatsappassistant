import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type AuditLog } from '@prisma/client';
import type { AuditAction } from '@george/shared';
import type { Logger } from 'pino';
import { APP_LOGGER } from '../config/config.tokens';
import { currentRequestId } from '../common/context';
import { PrismaService } from './prisma.service';

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  actorRole?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
}

/**
 * Writes to the append-only audit_logs table (UPDATE/DELETE are blocked by a
 * database trigger). Metadata must never contain phone numbers, OTPs, cookies
 * or other secrets.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          action: entry.action,
          actorId: entry.actorId ?? null,
          actorRole: entry.actorRole ?? null,
          subjectType: entry.subjectType ?? null,
          subjectId: entry.subjectId ?? null,
          metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          requestId: entry.requestId ?? currentRequestId(),
        },
      });
    } catch (error) {
      this.logger.error({ action: entry.action, err: String(error) }, 'failed to write audit log');
    }
  }

  async list(params: { action?: string; cursor?: bigint; limit: number }): Promise<{
    items: AuditLog[];
    nextCursor: bigint | null;
  }> {
    const rows = await this.prisma.auditLog.findMany({
      where: params.action ? { action: params.action } : {},
      orderBy: { id: 'desc' },
      take: params.limit + 1,
      ...(params.cursor !== undefined ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > params.limit;
    const items = hasMore ? rows.slice(0, params.limit) : rows;
    const last = items[items.length - 1];
    return { items, nextCursor: hasMore && last ? last.id : null };
  }
}
