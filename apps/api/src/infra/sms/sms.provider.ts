import { Inject, Injectable } from '@nestjs/common';
import { maskPhone } from '@george/shared';
import type { Logger } from 'pino';
import { APP_CONFIG, APP_LOGGER } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { AppError } from '../../common/errors';

export const SMS_PROVIDER = Symbol('SMS_PROVIDER');

export interface SmsProvider {
  readonly name: string;
  sendOtp(phoneE164: string, code: string): Promise<void>;
}

/**
 * Development/test provider. Prints the OTP to the API log (the only place an
 * OTP is ever logged) and refuses to run in production.
 */
@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    if (config.isProduction) {
      throw new Error('SMS_PROVIDER=console is forbidden when NODE_ENV=production');
    }
  }

  async sendOtp(phoneE164: string, code: string): Promise<void> {
    this.logger.info({ provider: 'console', phone: maskPhone(phoneE164), otp: code }, 'DEV OTP (console provider)');
  }
}

/** Africa's Talking SMS gateway (production). */
@Injectable()
export class AfricaTalkingSmsProvider implements SmsProvider {
  readonly name = 'africastalking';
  private readonly endpoint = 'https://api.africastalking.com/version1/messaging';

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async sendOtp(phoneE164: string, code: string): Promise<void> {
    const { atApiKey, atUsername, atSenderId } = this.config.sms;
    if (!atApiKey || !atUsername) {
      throw AppError.serviceUnavailable('SMS_UNAVAILABLE');
    }
    const minutes = Math.max(1, Math.round(this.config.otp.ttlSeconds / 60));
    const params = new URLSearchParams({
      username: atUsername,
      to: phoneE164,
      message: `${code} is your verification code. It expires in ${minutes} minutes. Do not share it with anyone.`,
    });
    if (atSenderId) params.set('from', atSenderId);

    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          apiKey: atApiKey,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: params.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        this.logger.warn({ status: response.status }, 'SMS gateway rejected request');
        throw AppError.serviceUnavailable('SMS_UNAVAILABLE');
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      this.logger.warn({ err: error instanceof Error ? error.name : 'unknown' }, 'SMS gateway request failed');
      throw AppError.serviceUnavailable('SMS_UNAVAILABLE');
    }
  }
}
