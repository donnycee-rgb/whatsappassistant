import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  adminAuditQuerySchema,
  adminReportsQuerySchema,
  adminReportResolveSchema,
  adminSuspendSchema,
  adminVerifyBusinessSchema,
  idParamSchema,
  type AdminReportResolveInput,
  type AdminSuspendInput,
  type AdminVerifyBusinessInput,
  type ReportStatus,
} from '@george/shared';
import type { AuthUser } from '../../common/context';
import { AdminOnly, CurrentUser, RateLimitPolicy, StaffOnly, ZParam } from '../../common/decorators';
import { ZBody, ZQuery } from '../../common/validation';
import { AdminService } from './admin.service';

@ApiTags('admin')
@Controller('admin')
@RateLimitPolicy('adminAction')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @StaffOnly()
  @Get('reports')
  @ApiOperation({
    summary: 'List abuse reports (trust & safety queue)',
    description:
      'Guard: @StaffOnly (STAFF or ADMIN) + session + CSRF not needed for GET. Optional filters: status (OPEN, RESOLVED, DISMISSED), cursor (opaque), limit (1-50, default 20). Rate limits: RATE_LIMIT_GLOBAL_PER_MINUTE plus admin per-user 120/min. Reporter labels never expose full phone numbers.',
  })
  listReports(@ZQuery(adminReportsQuerySchema) query: { status?: ReportStatus; cursor?: string; limit?: number }) {
    return this.admin.listReports(query);
  }

  @StaffOnly()
  @Post('reports/:id/resolve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Resolve or dismiss an open report',
    description:
      'Guard: @StaffOnly + session + CSRF. Body: { outcome: RESOLVED | DISMISSED, note? }. Only OPEN reports can be decided (otherwise 409 REPORT_NOT_OPEN). Audited as REPORT_RESOLVED or REPORT_DISMISSED.',
  })
  resolveReport(
    @CurrentUser() user: AuthUser,
    @ZParam(idParamSchema) params: { id: string },
    @ZBody(adminReportResolveSchema) body: AdminReportResolveInput,
  ) {
    return this.admin.resolveReport({ id: user.id, role: user.role }, params.id, body);
  }

  @AdminOnly()
  @Post('profiles/:id/suspend')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Suspend a published profile (takes it off public reads and search immediately)',
    description:
      'Guard: @AdminOnly + session + CSRF. Body: { reason } (3-200 chars). Only PUBLISHED profiles can be suspended. Suspended owners cannot publish or change status themselves. Audited as ADMIN_PROFILE_SUSPENDED.',
  })
  suspendProfile(
    @CurrentUser() user: AuthUser,
    @ZParam(idParamSchema) params: { id: string },
    @ZBody(adminSuspendSchema) body: AdminSuspendInput,
  ) {
    return this.admin.suspendProfile({ id: user.id, role: user.role }, params.id, body.reason);
  }

  @AdminOnly()
  @Post('profiles/:id/restore')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Restore a suspended profile to published',
    description: 'Guard: @AdminOnly + session + CSRF. Audited as ADMIN_PROFILE_RESTORED.',
  })
  restoreProfile(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.admin.restoreProfile({ id: user.id, role: user.role }, params.id);
  }

  @AdminOnly()
  @Post('profiles/:id/verify-business')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Mark a business profile as verified (or remove verification)',
    description:
      'Guard: @AdminOnly + session + CSRF. Body: { verified: boolean }. Only BUSINESS profiles can be verified. Audited as ADMIN_BUSINESS_VERIFIED / ADMIN_BUSINESS_UNVERIFIED.',
  })
  verifyBusiness(
    @CurrentUser() user: AuthUser,
    @ZParam(idParamSchema) params: { id: string },
    @ZBody(adminVerifyBusinessSchema) body: AdminVerifyBusinessInput,
  ) {
    return this.admin.verifyBusiness({ id: user.id, role: user.role }, params.id, body.verified);
  }

  @StaffOnly()
  @Get('audit')
  @ApiOperation({
    summary: 'Read the append-only audit log (newest first)',
    description:
      'Guard: @StaffOnly (STAFF or ADMIN) + session. Optional filters: action (one of the audited actions), cursor (opaque), limit (1-50, default 20). Rows can never be updated or deleted (database trigger). Audit metadata never contains phone numbers, OTPs or cookies.',
  })
  listAudit(@ZQuery(adminAuditQuerySchema) query: { action?: string; cursor?: string; limit?: number }) {
    return this.admin.listAudit(query);
  }
}
