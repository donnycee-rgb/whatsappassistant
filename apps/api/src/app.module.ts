import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AuthGuard } from './common/guards/auth.guard';
import { CsrfGuard } from './common/guards/csrf.guard';
import { RateLimitGuard } from './common/guards/rate-limit.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { APP_CONFIG, APP_LOGGER } from './config/config.tokens';
import { loadConfig } from './config/env';
import { AuditService } from './infra/audit.service';
import { CryptoService } from './infra/crypto.service';
import { initLogger } from './common/logger';
import { PrismaService } from './infra/prisma.service';
import { QueueService } from './infra/queue.service';
import { RateLimiterService } from './infra/rate-limiter.service';
import { RedisService } from './infra/redis.service';
import { createSmsProvider } from './infra/sms';
import { SMS_PROVIDER } from './infra/sms/sms.provider';
import { StorageService } from './infra/storage.service';
import { AccessController } from './modules/access/access.controller';
import { AccessService } from './modules/access/access.service';
import { AccountController } from './modules/account/account.controller';
import { AccountDeletionService } from './modules/account/account-deletion.service';
import { ExportService } from './modules/account/export.service';
import { AdminController } from './modules/admin/admin.controller';
import { AdminService } from './modules/admin/admin.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { BlocksController, BlocksService } from './modules/blocks/blocks';
import { BusinessController } from './modules/business/business.controller';
import { BusinessService } from './modules/business/business.service';
import { HealthController } from './modules/health/health.controller';
import { LookupsController, LookupsService } from './modules/lookups/lookups';
import { PhotoService } from './modules/profiles/photo.service';
import { MeProfileController, ProfilesController } from './modules/profiles/profiles.controller';
import { ProfilesService } from './modules/profiles/profiles.service';
import { ReportsController, ReportsService } from './modules/reports/reports';
import { SearchController } from './modules/search/search.controller';
import { SearchService } from './modules/search/search.service';
import { VisibilityService } from './modules/visibility/visibility.service';

@Module({
  controllers: [
    HealthController,
    AuthController,
    LookupsController,
    ProfilesController,
    MeProfileController,
    AccessController,
    BlocksController,
    ReportsController,
    SearchController,
    BusinessController,
    AdminController,
    AccountController,
  ],
  providers: [
    { provide: APP_CONFIG, useFactory: loadConfig },
    { provide: APP_LOGGER, useFactory: () => initLogger(loadConfig().logLevel) },
    { provide: SMS_PROVIDER, inject: [APP_CONFIG, APP_LOGGER], useFactory: createSmsProvider },
    PrismaService,
    RedisService,
    CryptoService,
    RateLimiterService,
    AuditService,
    StorageService,
    QueueService,
    VisibilityService,
    AuthService,
    ProfilesService,
    PhotoService,
    LookupsService,
    AccessService,
    BlocksService,
    ReportsService,
    SearchService,
    BusinessService,
    AdminService,
    ExportService,
    AccountDeletionService,
    // Guard order is significant: CSRF -> authentication -> role gate -> rate limits.
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Named wildcard syntax for Express 5 path-to-regexp.
    consumer.apply(RequestContextMiddleware).forRoutes({ path: '*splat', method: RequestMethod.ALL });
  }
}
