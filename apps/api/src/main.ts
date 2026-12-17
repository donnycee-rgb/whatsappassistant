import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadConfig } from './config/env';
import { getLogger } from './common/logger';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const logger = getLogger();

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  configureApp(app, config);
  app.enableShutdownHooks();
  await app.listen(config.port);
  logger.info({ port: config.port, env: config.nodeEnv }, 'George API listening');
}

bootstrap().catch((error: unknown) => {
  // Configuration and startup errors are printed without any environment values.
  const message = error instanceof Error ? error.message : 'Unknown startup error';
  console.error(`[george-api] failed to start: ${message}`);
  process.exit(1);
});
