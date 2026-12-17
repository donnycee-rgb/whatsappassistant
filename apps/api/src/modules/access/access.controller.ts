import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  accessRequestCreateSchema,
  handleParamSchema,
  idParamSchema,
  type AccessRequestCreateInput,
} from '@george/shared';
import { AuthUser } from '../../common/context';
import { CurrentUser, RateLimitPolicy, ZParam } from '../../common/decorators';
import { ZBody } from '../../common/validation';
import { AccessService } from './access.service';

@ApiTags('access-requests')
@Controller()
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Post('profiles/:handle/access-requests')
  @HttpCode(201)
  @RateLimitPolicy('accessRequestCreate')
  @ApiOperation({
    summary: "Request access to a profile's approved-only fields",
    description:
      'Guard: session required + CSRF. Rate limits: RATE_LIMIT_ACCESS_REQUESTS_PER_DAY. Blocked viewers and unpublished profiles return 404; owners cannot request their own profile; only one pending/approved request per viewer is allowed.',
  })
  create(
    @CurrentUser() user: AuthUser,
    @ZParam(handleParamSchema) params: { handle: string },
    @ZBody(accessRequestCreateSchema) body: AccessRequestCreateInput,
  ) {
    return this.access.createRequest(params.handle, { id: user.id, role: user.role }, body);
  }

  @Get('me/access')
  @ApiOperation({
    summary: 'Access requests you received and requests you sent',
    description: 'Guard: session required. Incoming rows are only those for the profile owned by the session user.',
  })
  overview(@CurrentUser() user: AuthUser) {
    return this.access.overview(user.id);
  }

  @Post('access-requests/:id/approve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Approve a pending access request',
    description: 'Guard: session required + profile ownership check (wrong owner gets 404) + CSRF. Audited as ACCESS_APPROVED.',
  })
  approve(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.access.decide({ id: user.id, role: user.role }, params.id, 'approve');
  }

  @Post('access-requests/:id/deny')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Deny a pending access request',
    description: 'Guard: session required + profile ownership check + CSRF. Audited as ACCESS_DENIED.',
  })
  deny(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.access.decide({ id: user.id, role: user.role }, params.id, 'deny');
  }

  @Post('access-requests/:id/revoke')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Revoke an approved viewer\'s access',
    description: 'Guard: session required + profile ownership check + CSRF. Audited as ACCESS_REVOKED.',
  })
  revoke(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.access.decide({ id: user.id, role: user.role }, params.id, 'revoke');
  }
}
