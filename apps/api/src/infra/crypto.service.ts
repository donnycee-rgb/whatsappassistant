import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../config/env';
import { APP_CONFIG } from '../config/config.tokens';
import { AppError } from '../common/errors';

const ENVELOPE_VERSION = 'v1';
const AAD = Buffer.from('george:field-encryption:v1', 'utf8');

export interface EncryptionKeyStatus {
  keyId: string;
  active: boolean;
}

/**
 * Cryptographic helpers: OTP generation/hashing, token hashing, IP hashing
 * and application-level column encryption with key rotation.
 */
@Injectable()
export class CryptoService {
  private readonly activeKeyId: string;
  private readonly keys: Map<string, Buffer>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.activeKeyId = config.encryption.activeKeyId;
    this.keys = config.encryption.keys;
    this.otpSecret = config.otp.hmacSecret;
  }

  private readonly otpSecret: string;

  /* ----------------------------- OTP ------------------------------------ */

  /** 6 digits from the CSPRNG, zero padded. */
  generateOtpCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  /** HMAC-SHA256(secret, phone + ":" + code) as hex. Never stores the code. */
  hashOtpCode(phone: string, code: string): string {
    return createHmac('sha256', this.otpSecret).update(`otp:v1:${phone}:${code}`).digest('hex');
  }

  /** Constant-time comparison of two hex strings. */
  safeEqualHex(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return timingSafeEqual(bufA, bufB);
  }

  /* --------------------------- Tokens / hashes --------------------------- */

  /** Opaque random token (256 bits) for session cookies. */
  generateSessionToken(): string {
    return randomBytes(32).toString('base64url');
  }

  /** CSRF token (256 bits). */
  generateCsrfToken(): string {
    return randomBytes(32).toString('base64url');
  }

  sha256Hex(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  /** Keyed hash used for IPs in logs/counters so raw IPs are never stored. */
  hashIp(ip: string): string {
    return createHmac('sha256', this.otpSecret).update(`ip:v1:${ip}`).digest('hex');
  }

  hashPhoneForCounter(phone: string): string {
    return createHmac('sha256', this.otpSecret).update(`counter-phone:v1:${phone}`).digest('hex');
  }

  /* --------------------------- Field encryption -------------------------- */

  /**
   * Encrypts a UTF-8 string with AES-256-GCM using the active key.
   * Envelope format: v1:<keyId>:<iv>:<tag>:<ciphertext> (base64url parts).
   */
  encrypt(plaintext: string): string {
    const key = this.keys.get(this.activeKeyId);
    if (!key) throw new Error('Active encryption key is not configured');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      ENVELOPE_VERSION,
      this.activeKeyId,
      iv.toString('base64url'),
      tag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join(':');
  }

  /**
   * Decrypts an envelope produced by `encrypt`. Old keys remain usable for
   * reads so keys can be rotated without downtime.
   */
  decrypt(envelope: string): string {
    const parts = envelope.split(':');
    if (parts.length !== 5 || parts[0] !== ENVELOPE_VERSION) {
      throw new AppError(500, 'INTERNAL_ERROR');
    }
    const [, keyId, ivB64, tagB64, dataB64] = parts as [string, string, string, string, string];
    const key = this.keys.get(keyId);
    if (!key) {
      throw new AppError(500, 'INTERNAL_ERROR');
    }
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const data = Buffer.from(dataB64, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) {
      throw new AppError(500, 'INTERNAL_ERROR');
    }
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
    return plaintext.toString('utf8');
  }

  /** True when the envelope was written with the active key. */
  isEncryptedWithActiveKey(envelope: string): boolean {
    const parts = envelope.split(':');
    return parts.length === 5 && parts[0] === ENVELOPE_VERSION && parts[1] === this.activeKeyId;
  }

  /** Re-encrypts with the active key (no-op if already active). */
  rotateEnvelope(envelope: string): string {
    if (this.isEncryptedWithActiveKey(envelope)) return envelope;
    return this.encrypt(this.decrypt(envelope));
  }

  keyStatus(): EncryptionKeyStatus[] {
    return Array.from(this.keys.keys()).map((keyId) => ({
      keyId,
      active: keyId === this.activeKeyId,
    }));
  }
}
