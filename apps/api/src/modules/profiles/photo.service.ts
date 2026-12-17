import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { LIMITS, type OwnerProfile } from '@george/shared';
import { AppError } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { ProfilesService } from './profiles.service';

export interface UploadedFileLike {
  buffer: Buffer;
  size: number;
  mimetype: string;
}

/**
 * Profile photo pipeline. The uploaded bytes are sniffed and decoded by sharp
 * (never trusting the declared MIME type), re-encoded to WebP at 512x512 which
 * strips EXIF/GPS and every other metadata block, stored under a random object
 * name in private storage, and referenced only through short-lived signed URLs.
 */
@Injectable()
export class PhotoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly profiles: ProfilesService,
  ) {}

  async setPhoto(userId: string, role: string, file: UploadedFileLike | undefined): Promise<OwnerProfile> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw AppError.badRequest('PHOTO_REQUIRED');
    }
    if (file.size > LIMITS.photoMaxBytes) {
      throw new AppError(413, 'UPLOAD_TOO_LARGE');
    }

    let output: Buffer;
    try {
      const probe = await sharp(file.buffer, {
        limitInputPixels: 40_000_000,
        failOn: 'error',
        animated: false,
      }).metadata();
      if (!probe.format || !['jpeg', 'png', 'webp'].includes(probe.format)) {
        throw new Error('unsupported format');
      }
      output = await sharp(file.buffer, {
        limitInputPixels: 40_000_000,
        failOn: 'error',
        animated: false,
      })
        // .rotate() applies EXIF orientation before metadata is discarded.
        .rotate()
        .resize({ width: 512, height: 512, fit: 'cover', position: 'centre' })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      throw AppError.badRequest('UPLOAD_INVALID_TYPE');
    }
    if (output.length > LIMITS.photoMaxBytes) {
      throw new AppError(413, 'UPLOAD_TOO_LARGE');
    }

    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: { id: true, photoObjectKey: true },
    });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');

    const objectKey = `profiles/${profile.id}/${randomUUID()}.webp`;
    await this.storage.putObject(objectKey, output, 'image/webp');
    await this.prisma.profile.update({ where: { id: profile.id }, data: { photoObjectKey: objectKey } });
    if (profile.photoObjectKey) {
      await this.storage.deleteObject(profile.photoObjectKey);
    }
    await this.audit.log({
      action: 'PHOTO_UPDATED',
      actorId: userId,
      actorRole: role,
      subjectType: 'profile',
      subjectId: profile.id,
    });
    return this.profiles.getOwnerProfile(userId);
  }

  async removePhoto(userId: string, role: string): Promise<OwnerProfile> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: { id: true, photoObjectKey: true },
    });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    if (profile.photoObjectKey) {
      await this.prisma.profile.update({ where: { id: profile.id }, data: { photoObjectKey: null } });
      await this.storage.deleteObject(profile.photoObjectKey);
      await this.audit.log({
        action: 'PHOTO_REMOVED',
        actorId: userId,
        actorRole: role,
        subjectType: 'profile',
        subjectId: profile.id,
      });
    }
    return this.profiles.getOwnerProfile(userId);
  }
}
