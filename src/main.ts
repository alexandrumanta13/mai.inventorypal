import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { getInventoryPalProcessRole, shouldRunHttpApi } from './config/process-role';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const processRole = getInventoryPalProcessRole();

  if (!shouldRunHttpApi()) {
    logger.error(
      `Refusing to start HTTP API because INVENTORYPAL_PROCESS_ROLE=${processRole}. Use the dedicated worker entry point for this process role.`,
    );
    process.exit(1);
  }

  // Use Fastify behind Nginx reverse proxy (10 MB body limit for marketing banner uploads)
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 }),
    {
      logger: ['error', 'warn', 'log', 'debug', 'verbose'],
      rawBody: true,
    },
  );

  const configService = app.get(ConfigService);
  const port = configService.get<number>('PORT', 3000);
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Enable CORS (restricted to configured public app origin in production)
  const publicAppUrl = configService.get<string>(
    'MARKETING_PUBLIC_APP_URL',
    'https://mailpal.inventorypal.ro',
  );
  const corsOrigin = nodeEnv === 'production'
    ? Array.from(new Set([publicAppUrl.replace(/\/+$/, ''), 'https://mailpal.inventorypal.ro']))
    : true;
  app.enableCors({
    origin: corsOrigin,
    credentials: true,
  });

  // Global prefix
  app.setGlobalPrefix('api');

  await app.listen(port, '0.0.0.0');

  logger.log(`🚀 Application running on: http://localhost:${port}/api`);
  logger.log(`📊 Environment: ${nodeEnv}`);
  logger.log(`⚙️ Process role: ${processRole}`);
  logger.log(`📧 Email verification: Self-hosted (4 straturi, NO sending)`);
}

bootstrap();
