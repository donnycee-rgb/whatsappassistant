import { type OnModuleDestroy, Injectable } from '@nestjs/common';
import { Queue, type JobsOptions } from 'bullmq';
import { RedisService } from './redis.service';

export type JobName = 'account-deletion';

export interface AccountDeletionJobData {
  userId: string;
}

/**
 * Thin BullMQ queue registry. Workers are registered by the feature modules
 * that own the job handlers (e.g. AccountJobsService).
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly queues = new Map<JobName, Queue>();

  constructor(private readonly redis: RedisService) {}

  queue(name: JobName): Queue {
    const existing = this.queues.get(name);
    if (existing) return existing;
    const created = new Queue(name, {
      connection: this.redis.bullConnection(),
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        attempts: 5,
        backoff: { type: 'exponential', delay: 30_000 },
      },
    });
    created.on('error', () => {
      // Errors are handled by job-level retries and logged by workers.
    });
    this.queues.set(name, created);
    return created;
  }

  async add(name: JobName, jobName: string, data: unknown, options?: JobsOptions): Promise<void> {
    await this.queue(name).add(jobName, data, options);
  }

  async onModuleDestroy(): Promise<void> {
    for (const queue of this.queues.values()) {
      await queue.close().catch(() => undefined);
    }
  }
}
