import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Logger } from 'pino';
import { APP_CONFIG, APP_LOGGER } from '../config/config.tokens';
import type { AppConfig } from '../config/env';
import { AppError } from '../common/errors';

/**
 * Private S3-compatible object storage. Objects are never publicly readable;
 * reads happen only through short-lived presigned URLs generated on demand.
 * The bucket origin is separate from the app/API origin.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly ttlSeconds: number;
  private warned = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    this.bucket = config.s3.bucket;
    this.ttlSeconds = config.s3.signedUrlTtlSeconds;
    this.client = new S3Client({
      endpoint: config.s3.endpoint,
      region: config.s3.region,
      forcePathStyle: config.s3.forcePathStyle,
      credentials: {
        accessKeyId: config.s3.accessKey,
        secretAccessKey: config.s3.secretKey,
      },
    });
  }

  /** Creates the private bucket on startup when it does not exist yet (local dev). */
  async onModuleInit(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.info({ bucket: this.bucket }, 'created object storage bucket');
      } catch (error) {
        this.logger.warn(
          { bucket: this.bucket, err: error instanceof Error ? error.name : 'unknown' },
          'could not verify or create object storage bucket; photo uploads will fail until storage is reachable',
        );
      }
    }
  }

  async putObject(key: string, body: Buffer, contentType: string): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'private, max-age=300',
        }),
      );
    } catch (error) {
      this.log('put', key, error);
      throw AppError.serviceUnavailable('STORAGE_UNAVAILABLE');
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      // Deletion failures are logged; callers treat object cleanup as best effort
      // and database rows are already updated.
      this.log('delete', key, error);
    }
  }

  /** Short-lived presigned GET URL. Returns null if signing fails. */
  async signedGetUrl(key: string): Promise<string | null> {
    try {
      return await getSignedUrl(
        this.client,
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { expiresIn: this.ttlSeconds },
      );
    } catch (error) {
      this.log('sign', key, error);
      return null;
    }
  }

  private log(operation: string, key: string, error: unknown): void {
    if (this.warned) return;
    this.warned = true;
    this.logger.warn(
      { operation, object: key.split('/').slice(0, 2).join('/'), err: error instanceof Error ? error.name : 'unknown' },
      'object storage operation failed',
    );
  }
}
