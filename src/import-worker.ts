import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getInventoryPalProcessRole } from './config/process-role';

async function bootstrapImportWorker(): Promise<void> {
  process.env.INVENTORYPAL_PROCESS_ROLE =
    process.env.INVENTORYPAL_PROCESS_ROLE || 'import-worker';
  const { AppModule } = await import('./app.module');

  const logger = new Logger('ImportWorkerBootstrap');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log', 'debug', 'verbose'],
  });

  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  logger.log('InventoryPal import worker started');
  logger.log(`Environment: ${configService.get<string>('NODE_ENV', 'development')}`);
  logger.log(`Process role: ${getInventoryPalProcessRole()}`);
  logger.log('Queue active: inventorypal-import');
}

bootstrapImportWorker().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('InventoryPal import worker failed to start:', error);
  process.exit(1);
});
