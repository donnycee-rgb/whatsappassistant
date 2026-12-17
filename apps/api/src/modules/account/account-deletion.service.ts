import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Worker, type Job } from 'bullmq';
import type { Logger } from 'pino';
import type { AuthUser } from '../../common/context';
import { APP_CONFIG, APP_LOGGER } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { QueueService } from '../../infra/queue.service';
import { RedisService } from '../../infra/redis.service';
import { StorageService } from '../../infra/storage.service';

export interface DeletionRequestResult {
  deletionScheduledAt: string;
  gracePeriodDays: number;
}

interface AccountDeletionJobData {
  userId: string;
  scheduledAt: string;
}

/**
 * Two-phase account deletion.
 *
 * Phase 1 (request): the account is marked deleted immediately, all sessions
 * are revoked, the profile disappears from public reads and search, and a
 * delayed BullMQ job is scheduled for the end of the grace period. Signing in
 * again with OTP during the grace period cancels deletion.
 *
 * Phase 2 (worker): when the job becomes due, stored photos are removed from
 * object storage and the user row is deleted; database cascades erase the
 * profile, sessions, consents, access requests, blocks, memberships, invites
 * and business customers. Audit log rows are intentionally retained (no FK).
 */
@Injectable()
export class AccountDeletionService implements OnModuleInit, OnModuleDestroy {
  private worker: Worker<AccountDeletionJobData> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly queues: QueueService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  onModuleInit(): void {
    this.worker = this.createWorker();
  }

  startWorker(): void {
    if (this.worker) return;
    this.worker = this.createWorker();
  }

  private createWorker(): Worker<AccountDeletionJobData> {
    const worker = new Worker<AccountDeletionJobData>(
      'account-deletion',
      async (job: Job<AccountDeletionJobData>) => {
        await this.processDue(job.data.userId, new Date(job.data.scheduledAt));
      },
      { connection: this.redis.bullConnection(), concurrency: 2 },
    );
    worker.on('error', () => {
      // Connection errors are retried by BullMQ; health checks surface outages.
    });
    worker.on('failed', (job, error) => {
      this.logger.error(
        { jobId: job?.id, err: error.name },
        'account deletion job failed (will retry)',
      );
    });
    return worker;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close().catch(() => undefined);
      this.worker = null;
    }
  }

  async requestDeletion(actor: AuthUser): Promise<DeletionRequestResult> {
    const now = new Date();
    const gracePeriodDays = this.config.deletion.gracePeriodDays;
    const scheduledAt = new Date(now.getTime() + gracePeriodDays * 24 * 60 * 60 * 1000);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: actor.id },
        data: { deletedAt: now, deletionScheduledAt: scheduledAt },
      }),
      this.prisma.session.updateMany({
        where: { userId: actor.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    await this.queues.add(
      'account-deletion',
      'purge-account',
      { userId: actor.id, scheduledAt: scheduledAt.toISOString() } satisfies AccountDeletionJobData,
      { delay: Math.max(0, scheduledAt.getTime() - now.getTime()), jobId: `delete-${actor.id}-${scheduledAt.getTime()}` },
    );

    await this.audit.log({
      action: 'ACCOUNT_DELETION_REQUESTED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'user',
      subjectId: actor.id,
      metadata: { scheduledAt: scheduledAt.toISOString(), gracePeriodDays },
    });
    return { deletionScheduledAt: scheduledAt.toISOString(), gracePeriodDays };
  }

  /** Read-only status of a pending deletion (the user may still be active if restored). */
  async status(actor: AuthUser): Promise<{ deletionScheduledAt: string | null; gracePeriodDays: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { deletionScheduledAt: true, deletedAt: true },
    });
    return {
      deletionScheduledAt:
        user && user.deletedAt !== null && user.deletionScheduledAt
          ? user.deletionScheduledAt.toISOString()
          : null,
      gracePeriodDays: this.config.deletion.gracePeriodDays,
    };
  }

  /** Cancels a pending deletion while the account is still in the grace period. */
  async cancelDeletion(actor: AuthUser): Promise<{ deletionScheduledAt: null }> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { deletedAt: true },
    });
    if (!user || user.deletedAt === null) {
      return { deletionScheduledAt: null };
    }
    await this.prisma.user.update({
      where: { id: actor.id },
      data: { deletedAt: null, deletionScheduledAt: null },
    });
    await this.audit.log({
      action: 'ACCOUNT_DELETION_CANCELLED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'user',
      subjectId: actor.id,
    });
    return { deletionScheduledAt: null };
  }

  /**
   * Phase 2. Safe to call directly in tests. Re-checks the database state so a
   * cancelled deletion or a reset deadline is never purged early.
   */
  async processDue(userId: string, scheduledAt: Date): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, deletedAt: true, deletionScheduledAt: true, profile: { select: { id: true, photoObjectKey: true } } },
    });
    if (!user || user.deletedAt === null || user.deletionScheduledAt === null) return false;
    const now = new Date();
    if (user.deletionScheduledAt > now) return false;
    if (user.deletionScheduledAt.getTime() !== scheduledAt.getTime()) return false;

    if (user.profile?.photoObjectKey) {
      await this.storage.deleteObject(user.profile.photoObjectKey);
    }

    // Audit rows have no foreign key on actor_id, so this entry survives the
    // cascade. Actor is recorded as a subject only.
    await this.audit.log({
      action: 'ACCOUNT_HARD_DELETED',
      actorId: null,
      actorRole: 'SYSTEM',
      subjectType: 'user',
      subjectId: user.id,
    });

    await this.prisma.user.delete({ where: { id: user.id } });
    return true;
  }
}
