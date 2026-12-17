import { Controller, Get, Inject, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Logger } from 'pino';
import { APP_LOGGER } from '../../config/config.tokens';
import { Public, SkipRateLimit } from '../../common/decorators';
import type { AppResponse } from '../../common/http';
import { PrismaService } from '../../infra/prisma.service';
import { RedisService } from '../../infra/redis.service';

/**
 * Minimal health endpoints. They expose only a status word - no versions,
 * dependency names, connection strings or error details.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  @Public()
  @SkipRateLimit()
  @Get()
  @ApiOperation({
    summary: 'Liveness probe',
    description: 'Guard: @Public, skips rate limiting. Returns { status: "ok" } when the process is serving requests.',
  })
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Public()
  @SkipRateLimit()
  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Guard: @Public, skips rate limiting. Checks PostgreSQL (SELECT 1) and Redis (PING); returns 200 { status: "ok" } or 503 { status: "unavailable" } with no internal detail.',
  })
  async ready(@Res({ passthrough: true }) res: AppResponse): Promise<{ status: 'ok' | 'unavailable' }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      const pong = await this.redis.client.ping();
      if (pong !== 'PONG') throw new Error('unexpected redis reply');
      return { status: 'ok' };
    } catch (error) {
      this.logger.warn({ err: error instanceof Error ? error.name : 'unknown' }, 'readiness check failed');
      res.status(503);
      return { status: 'unavailable' };
    }
  }
}
