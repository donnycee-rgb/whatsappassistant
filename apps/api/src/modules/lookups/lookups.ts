import { Controller, Get, Injectable } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LookupsResponse } from '@george/shared';
import { Public } from '../../common/decorators';
import { PrismaService } from '../../infra/prisma.service';

/**
 * Read-only lookup lists. All values come from database tables managed by
 * migrations and the development seed script - nothing is hardcoded.
 */
@Injectable()
export class LookupsService {
  constructor(private readonly prisma: PrismaService) {}

  async all(): Promise<LookupsResponse> {
    const [counties, industries, occupations, organisationTypes, reportReasons, statusPresets] =
      await Promise.all([
        this.prisma.county.findMany({ orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } }),
        this.prisma.industry.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
        this.prisma.occupation.findMany({
          orderBy: { name: 'asc' },
          select: { id: true, name: true, industryId: true },
        }),
        this.prisma.organisationType.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
        this.prisma.reportReason.findMany({
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true },
        }),
        this.prisma.statusPreset.findMany({ orderBy: { name: 'asc' }, select: { id: true, code: true, name: true } }),
      ]);
    return { counties, industries, occupations, organisationTypes, reportReasons, statusPresets };
  }
}

@ApiTags('lookups')
@Controller('lookups')
export class LookupsController {
  constructor(private readonly lookups: LookupsService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'List lookup values (counties, industries, occupations, organisation types, report reasons, status presets)',
    description: 'Guard: @Public. Global rate limit. Values come from database lookup tables.',
  })
  all(): Promise<LookupsResponse> {
    return this.lookups.all();
  }
}
