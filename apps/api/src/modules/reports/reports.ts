import { Controller, HttpCode, Post } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { handleParamSchema, reportCreateSchema, type ReportCreateInput } from '@george/shared';
import { AuthUser } from '../../common/context';
import { CurrentUser, RateLimitPolicy, ZParam } from '../../common/decorators';
import { AppError } from '../../common/errors';
import { ZBody } from '../../common/validation';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(
    reporter: { id: string; role: string },
    handle: string,
    input: ReportCreateInput,
  ): Promise<{ id: string; status: 'OPEN' }> {
    const profile = await this.prisma.profile.findUnique({
      where: { handle },
      select: { id: true, userId: true, status: true },
    });
    if (!profile || profile.status !== 'PUBLISHED') throw AppError.notFound('PROFILE_NOT_FOUND');
    if (profile.userId === reporter.id) throw AppError.badRequest('CANNOT_REPORT_SELF');

    const reason = await this.prisma.reportReason.findUnique({
      where: { id: input.reasonId },
      select: { id: true },
    });
    if (!reason) throw AppError.badRequest('VALIDATION_ERROR', { reasonId: 'validation.lookup' });

    const existing = await this.prisma.report.findFirst({
      where: { profileId: profile.id, reporterId: reporter.id, status: 'OPEN' },
      select: { id: true },
    });
    if (existing) throw AppError.conflict('REPORT_EXISTS');

    const report = await this.prisma.report.create({
      data: {
        profileId: profile.id,
        reporterId: reporter.id,
        reasonId: input.reasonId,
        details: input.details ? input.details : null,
      },
      select: { id: true, status: true },
    });
    await this.audit.log({
      action: 'REPORT_CREATED',
      actorId: reporter.id,
      actorRole: reporter.role,
      subjectType: 'profile',
      subjectId: profile.id,
      metadata: { reportId: report.id },
    });
    return { id: report.id, status: 'OPEN' };
  }
}

@ApiTags('reports')
@Controller('profiles/:handle/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @HttpCode(201)
  @RateLimitPolicy('reportCreate')
  @ApiOperation({
    summary: 'Report a profile',
    description:
      'Guard: session required + CSRF. Rate limits: RATE_LIMIT_REPORTS_PER_DAY per user. Reason ids come from the reportReasons lookup. One open report per reporter and profile.',
  })
  create(
    @CurrentUser() user: AuthUser,
    @ZParam(handleParamSchema) params: { handle: string },
    @ZBody(reportCreateSchema) body: ReportCreateInput,
  ) {
    return this.reports.create({ id: user.id, role: user.role }, params.handle, body);
  }
}
