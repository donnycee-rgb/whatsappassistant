import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import {
  LIMITS,
  handleAvailabilityQuerySchema,
  handleParamSchema,
  onboardingSchema,
  profileUpdateSchema,
  statusSetSchema,
  type OnboardingInput,
  type ProfileUpdateInput,
  type StatusSetInput,
} from '@george/shared';
import { AuthUser } from '../../common/context';
import {
  CurrentUser,
  CurrentUserOptional,
  Public,
  RateLimitPolicy,
  ZParam,
} from '../../common/decorators';
import { ZBody, ZQuery } from '../../common/validation';
import { PhotoService, type UploadedFileLike } from './photo.service';
import { ProfilesService } from './profiles.service';

@ApiTags('profiles')
@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Public()
  @Get('handle-available')
  @ApiOperation({
    summary: 'Check whether a handle is available',
    description: 'Guard: @Public. Global rate limit. Returns { available } without revealing who owns a taken handle.',
  })
  async handleAvailable(@ZQuery(handleAvailabilityQuerySchema) query: { handle: string }) {
    return { available: await this.profiles.isHandleAvailable(query.handle.toLowerCase(), null) };
  }

  @Public()
  @RateLimitPolicy('profileView')
  @Get(':handle')
  @ApiOperation({
    summary: 'View a public profile through the visibility service',
    description:
      'Guard: @Public (session optional). Rate limits: RATE_LIMIT_PROFILE_VIEW_PER_MINUTE per user/IP and DAILY_PROFILE_VIEW_CAP_PER_USER / DAILY_PROFILE_VIEW_CAP_PER_IP. Only fields the viewer may see are returned; blocked viewers, drafts and suspended profiles return 404.',
  })
  async view(
    @ZParam(handleParamSchema) params: { handle: string },
    @CurrentUserOptional() viewer: AuthUser | null,
  ) {
    return this.profiles.getPublicProfile(params.handle, viewer?.id ?? null);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary: 'Create a profile (onboarding)',
    description: 'Guard: session required + CSRF. One profile per account; handles are unique and reserved names are rejected.',
  })
  async create(@CurrentUser() user: AuthUser, @ZBody(onboardingSchema) body: OnboardingInput) {
    return this.profiles.createProfile(user.id, user.role, body);
  }
}

@ApiTags('profiles')
@Controller('me/profile')
export class MeProfileController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly photos: PhotoService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Load your profile for editing, including per-field visibility', description: 'Guard: session required.' })
  getOwn(@CurrentUser() user: AuthUser) {
    return this.profiles.getOwnerProfile(user.id);
  }

  @Put()
  @ApiOperation({
    summary: 'Update your profile, contact options and per-field visibility',
    description: 'Guard: session required + ownership by session user + CSRF. Visibility changes and publish/unpublish are audited.',
  })
  update(@CurrentUser() user: AuthUser, @ZBody(profileUpdateSchema) body: ProfileUpdateInput) {
    return this.profiles.updateProfile(user.id, user.role, body);
  }

  @Post('photo')
  @HttpCode(200)
  @RateLimitPolicy('photoUpload')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description: 'Multipart form with a single "photo" file field (JPEG, PNG or WebP, max 2 MB).',
    schema: { type: 'object', properties: { photo: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({
    summary: 'Upload or replace the profile photo',
    description:
      'Guard: session required + CSRF. Rate limits: RATE_LIMIT_UPLOADS_PER_HOUR. Actual bytes are sniffed and re-encoded server-side; EXIF/GPS are stripped; stored under a random key and served only via short-lived signed URLs.',
  })
  @UseInterceptors(
    FileInterceptor('photo', {
      storage: memoryStorage(),
      limits: { fileSize: LIMITS.photoMaxBytes, files: 1 },
    }),
  )
  uploadPhoto(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedFileLike | undefined) {
    return this.photos.setPhoto(user.id, user.role, file);
  }

  @Delete('photo')
  @ApiOperation({ summary: 'Remove the profile photo', description: 'Guard: session required + CSRF.' })
  removePhoto(@CurrentUser() user: AuthUser) {
    return this.photos.removePhoto(user.id, user.role);
  }

  @Put('status')
  @RateLimitPolicy('statusChange')
  @ApiOperation({
    summary: 'Publish a manual status that expires automatically (1-24 hours)',
    description:
      'Guard: session required + CSRF. Rate limits: RATE_LIMIT_STATUS_CHANGES_PER_HOUR. No passive tracking or location data is involved.',
  })
  setStatus(@CurrentUser() user: AuthUser, @ZBody(statusSetSchema) body: StatusSetInput) {
    return this.profiles.setStatus(user.id, user.role, body);
  }

  @Delete('status')
  @ApiOperation({ summary: 'Clear your manual status', description: 'Guard: session required + CSRF.' })
  clearStatus(@CurrentUser() user: AuthUser) {
    return this.profiles.clearStatus(user.id, user.role);
  }
}
