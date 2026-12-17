import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import { AfricaTalkingSmsProvider, ConsoleSmsProvider, type SmsProvider } from './sms.provider';

/** Picks the configured SMS provider. Console is refused in production at config load. */
export function createSmsProvider(config: AppConfig, logger: Logger): SmsProvider {
  if (config.sms.provider === 'africastalking') {
    return new AfricaTalkingSmsProvider(config, logger);
  }
  return new ConsoleSmsProvider(config, logger);
}
