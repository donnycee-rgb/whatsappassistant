import { Controller, Delete, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  idParamSchema,
  requestOtpSchema,
  verifyOtpSchema,
  type RequestOtpInput,
  type VerifyOtpInput,
} from '@george/shared';
import type { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../config/config.tokens';
import {
  ClientIpHash,
  CurrentUser,
  Public,
  RateLimitPolicy,
  ZParam,
} from '../../common/decorators';
import type { AuthUser } from '../../common/context';
import {
  type AppRequest,
  type AppResponse,
  clearCookie,
  cookieNames,
  parseCookies,
  setCookie,
} from '../../common/http';
import { ZBody } from '../../common/validation';
import { CryptoService } from '../../infra/crypto.service';
import { AuthService } from './auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly crypto: CryptoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @RateLimitPolicy('otpRequest')
  @Post('request-otp')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Request a one-time code by SMS',
    description:
      'Guard: @Public + CSRF (Origin + double-submit). Rate limits: RATE_LIMIT_OTP_REQUEST_PER_PHONE_PER_HOUR and RATE_LIMIT_OTP_REQUEST_PER_IP_PER_HOUR. The response is identical whether or not the number is registered.',
  })
  async requestOtp(
    @ZBody(requestOtpSchema) body: RequestOtpInput,
    @ClientIpHash() ipHash: string,
    @Req() req: AppRequest,
  ): Promise<{ ok: true }> {
    await this.auth.requestOtp(body.phone, {
      ipHash,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { ok: true };
  }

  @Public()
  @RateLimitPolicy('otpVerify')
  @Post('verify-otp')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Verify a one-time code and start a session',
    description:
      'Guard: @Public + CSRF. Rate limits: RATE_LIMIT_OTP_VERIFY_PER_PHONE_PER_15_MIN and RATE_LIMIT_OTP_VERIFY_PER_IP_PER_15_MIN, plus OTP_MAX_ATTEMPTS per code. Rotates the session and CSRF tokens.',
  })
  async verifyOtp(
    @ZBody(verifyOtpSchema) body: VerifyOtpInput,
    @ClientIpHash() ipHash: string,
    @Req() req: AppRequest,
    @Res({ passthrough: true }) res: AppResponse,
  ): Promise<{
    user: { id: string; phone: string; role: string; phoneVerified: boolean; createdAt: string };
    hasProfile: boolean;
    csrfToken: string;
    restoredFromDeletion: boolean;
  }> {
    const result = await this.auth.verifyOtp(body.phone, body.code, {
      ipHash,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    const names = cookieNames(this.config);
    setCookie(res, this.config, names.session, result.session.sessionToken, {
      httpOnly: true,
      maxAgeSeconds: this.config.session.absoluteTimeoutSeconds,
    });
    setCookie(res, this.config, names.csrf, result.session.csrfToken, {
      httpOnly: false,
      maxAgeSeconds: 7 * 24 * 60 * 60,
    });
    return {
      user: result.user,
      hasProfile: result.hasProfile,
      csrfToken: result.csrfToken,
      restoredFromDeletion: result.restoredFromDeletion,
    };
  }

  @Post('logout')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Sign out of the current session',
    description: 'Guard: session required + CSRF. Invalidates the session server-side and clears cookies.',
  })
  async logout(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: AppResponse,
  ): Promise<{ ok: true }> {
    await this.auth.logout(user);
    const names = cookieNames(this.config);
    clearCookie(res, this.config, names.session);
    return { ok: true };
  }

  @Post('logout-all')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Sign out of every device',
    description: 'Guard: session required + CSRF. Revokes all sessions for the user.',
  })
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: AppResponse,
  ): Promise<{ ok: true }> {
    await this.auth.revokeAllSessions(user);
    clearCookie(res, this.config, cookieNames(this.config).session);
    return { ok: true };
  }

  @Get('me')
  @ApiOperation({
    summary: 'Current account and profile summary',
    description: 'Guard: session required.',
  })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.getMe(user);
  }

  @Get('sessions')
  @ApiOperation({
    summary: 'List active sessions for the current user',
    description: 'Guard: session required. Returns id, created/last-seen timestamps and whether it is the current session.',
  })
  async sessions(@CurrentUser() user: AuthUser) {
    return { items: await this.auth.listSessions(user.id, user.sessionId) };
  }

  @Delete('sessions/:id')
  @ApiOperation({
    summary: 'Revoke one of your sessions',
    description: 'Guard: session required + ownership check + CSRF.',
  })
  async revokeSession(
    @CurrentUser() user: AuthUser,
    @ZParam(idParamSchema) params: { id: string },
    @Res({ passthrough: true }) res: AppResponse,
  ): Promise<{ ok: true }> {
    const result = await this.auth.revokeSession(user, params.id);
    if (result.revokedCurrent) {
      clearCookie(res, this.config, cookieNames(this.config).session);
    }
    return { ok: true };
  }

  @Public()
  @RateLimitPolicy('authCsrf')
  @Get('csrf')
  @ApiOperation({
    summary: 'Issue or return the CSRF double-submit token',
    description: 'Guard: @Public. Rate limits: per-IP hourly cap. Sets the readable CSRF cookie when missing.',
  })
  csrf(@Req() req: AppRequest, @Res({ passthrough: true }) res: AppResponse): { csrfToken: string } {
    const names = cookieNames(this.config);
    const cookies = parseCookies(req.headers.cookie);
    const existing = cookies[names.csrf];
    if (existing && existing.length >= 32) {
      return { csrfToken: existing };
    }
    const token = this.crypto.generateCsrfToken();
    setCookie(res, this.config, names.csrf, token, {
      httpOnly: false,
      maxAgeSeconds: 7 * 24 * 60 * 60,
    });
    return { csrfToken: token };
  }
}
