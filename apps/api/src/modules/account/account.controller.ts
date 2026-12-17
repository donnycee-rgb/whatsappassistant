import { Controller, Delete, Get, Header, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { deleteAccountSchema, type DeleteAccountInput } from '@george/shared';
import type { AuthUser } from '../../common/context';
import { CurrentUser, RateLimitPolicy } from '../../common/decorators';
import { type AppResponse, clearCookie, cookieNames } from '../../common/http';
import { ZBody } from '../../common/validation';
import { APP_CONFIG } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { AccountDeletionService } from './account-deletion.service';
import { ExportService } from './export.service';

@ApiTags('account')
@Controller('me')
export class AccountController {
  constructor(
    private readonly exporter: ExportService,
    private readonly deletion: AccountDeletionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('export')
  @RateLimitPolicy('dataExport')
  @Header('Content-Disposition', 'attachment; filename="george-export.json"')
  @ApiOperation({
    summary: 'Export all data held about your account as JSON',
    description:
      'Guard: session required (own data only) + CSRF not needed for GET. Rate limits: RATE_LIMIT_EXPORTS_PER_DAY per user. Includes the owner’s hidden fields, consents, sessions, access requests, blocks, business customers (decrypted), invites and audit history. Audited as DATA_EXPORTED. No bulk export of other people’s data exists.',
  })
  exportAccount(@CurrentUser() user: AuthUser) {
    return this.exporter.exportAccount(user);
  }

  @Post('deletion')
  @HttpCode(202)
  @RateLimitPolicy('accountDelete')
  @ApiOperation({
    summary: 'Request account deletion (two-phase, with grace period)',
    description:
      'Guard: session required + CSRF. Body must be { "confirm": "DELETE" }. Rate limits: per-user daily cap. Immediately marks the account deleted, revokes every session, hides the profile from public reads and search, and schedules hard deletion after DELETION_GRACE_PERIOD_DAYS. Signing in again with OTP during the grace period cancels deletion. Audited as ACCOUNT_DELETION_REQUESTED, then ACCOUNT_HARD_DELETED by the worker.',
  })
  async requestDeletion(
    @CurrentUser() user: AuthUser,
    @ZBody(deleteAccountSchema) body: DeleteAccountInput,
    @Res({ passthrough: true }) res: AppResponse,
  ) {
    void body;
    const result = await this.deletion.requestDeletion(user);
    clearCookie(res, this.config, cookieNames(this.config).session);
    return result;
  }

  @Get('deletion')
  @ApiOperation({
    summary: 'Read the pending deletion schedule for your account',
    description: 'Guard: session required.',
  })
  async deletionStatus(@CurrentUser() user: AuthUser) {
    return this.deletion.status(user);
  }

  @Delete('deletion')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel a pending account deletion during the grace period',
    description: 'Guard: session required + CSRF. Audited as ACCOUNT_DELETION_CANCELLED.',
  })
  cancelDeletion(@CurrentUser() user: AuthUser) {
    return this.deletion.cancelDeletion(user);
  }
}
