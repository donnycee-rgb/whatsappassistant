import { Controller, Delete, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  businessQuerySchema,
  customerSchema,
  idParamSchema,
  staffInviteSchema,
  type CustomerInput,
  type StaffInviteInput,
} from '@george/shared';
import type { AuthUser } from '../../common/context';
import { CurrentUser, ZParam } from '../../common/decorators';
import { ZBody, ZQuery } from '../../common/validation';
import { BusinessService } from './business.service';

type BusinessQuery = { business?: string };

@ApiTags('business')
@Controller('business')
export class BusinessController {
  constructor(private readonly business: BusinessService) {}

  @Get('customers')
  @ApiOperation({
    summary: 'Business dashboard: customer list, staff, pending invites and your invitations',
    description:
      'Guard: session required. Optional ?business=<handle> selects a business context you belong to. Owners get customers + staff + sent invites; staff get a read-only customer list; users without a business get hasBusinessProfile=false plus any invitations addressed to them. Customer fields are decrypted server-side for members only. Other businesses return 404.',
  })
  overview(@CurrentUser() user: AuthUser, @ZQuery(businessQuerySchema) query: BusinessQuery) {
    return this.business.overview({ id: user.id, role: user.role }, query.business);
  }

  @Post('customers')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Add a customer to the business list (consent-based, encrypted at rest)',
    description:
      'Guard: session required + business OWNER membership for the selected/own business + CSRF. Staff receive 403 BUSINESS_READ_ONLY. Name, phone and notes are encrypted with AES-256-GCM; consent state, timestamp and source are stored alongside. Audited as CUSTOMER_CREATED (no PII in the audit metadata).',
  })
  createCustomer(
    @CurrentUser() user: AuthUser,
    @ZQuery(businessQuerySchema) query: BusinessQuery,
    @ZBody(customerSchema) body: CustomerInput,
  ) {
    return this.business.createCustomer({ id: user.id, role: user.role }, query.business, body);
  }

  @Put('customers/:id')
  @ApiOperation({
    summary: 'Update a customer entry',
    description:
      'Guard: session required + OWNER of the business that owns the customer + CSRF. Customers of another business return 404 CUSTOMER_NOT_FOUND.',
  })
  updateCustomer(
    @CurrentUser() user: AuthUser,
    @ZQuery(businessQuerySchema) query: BusinessQuery,
    @ZParam(idParamSchema) params: { id: string },
    @ZBody(customerSchema) body: CustomerInput,
  ) {
    return this.business.updateCustomer({ id: user.id, role: user.role }, query.business, params.id, body);
  }

  @Delete('customers/:id')
  @ApiOperation({
    summary: 'Delete a customer entry',
    description: 'Guard: session required + OWNER of the owning business + CSRF.',
  })
  deleteCustomer(
    @CurrentUser() user: AuthUser,
    @ZQuery(businessQuerySchema) query: BusinessQuery,
    @ZParam(idParamSchema) params: { id: string },
  ) {
    return this.business.deleteCustomer({ id: user.id, role: user.role }, query.business, params.id);
  }

  @Post('invites')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Invite an existing account (by Kenyan phone number) to view the customer list as staff',
    description:
      'Guard: session required + business OWNER + CSRF. The phone must belong to an active account. Staff are read-only. One pending invite per account and business. Audited as STAFF_INVITED.',
  })
  inviteStaff(
    @CurrentUser() user: AuthUser,
    @ZQuery(businessQuerySchema) query: BusinessQuery,
    @ZBody(staffInviteSchema) body: StaffInviteInput,
  ) {
    return this.business.inviteStaff({ id: user.id, role: user.role }, query.business, body.phone);
  }

  @Delete('invites/:id')
  @ApiOperation({
    summary: 'Revoke a pending staff invitation',
    description: 'Guard: session required + owner of the business that sent the invite + CSRF.',
  })
  revokeInvite(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.business.revokeInvite({ id: user.id, role: user.role }, params.id);
  }

  @Post('invites/:id/accept')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Accept a staff invitation addressed to your account',
    description: 'Guard: session required + invitee ownership + CSRF. Creates a read-only STAFF membership.',
  })
  acceptInvite(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.business.respondInvite({ id: user.id, role: user.role }, params.id, 'accept');
  }

  @Post('invites/:id/decline')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Decline a staff invitation addressed to your account',
    description: 'Guard: session required + invitee ownership + CSRF.',
  })
  declineInvite(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.business.respondInvite({ id: user.id, role: user.role }, params.id, 'decline');
  }

  @Delete('members/:id')
  @ApiOperation({
    summary: 'Remove a staff member from the business',
    description: 'Guard: session required + business OWNER + CSRF. The owner membership cannot be removed.',
  })
  removeStaff(
    @CurrentUser() user: AuthUser,
    @ZQuery(businessQuerySchema) query: BusinessQuery,
    @ZParam(idParamSchema) params: { id: string },
  ) {
    return this.business.removeStaff({ id: user.id, role: user.role }, query.business, params.id);
  }
}
