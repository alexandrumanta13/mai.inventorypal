import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { ImportJob } from './entities/import-job.entity';
import { SyncState } from './entities/sync-state.entity';
import { Email } from '../emails/entities/email.entity';
import { EmailSource } from '../emails/entities/email-source.entity';
import { Domain } from '../domains/entities/domain.entity';
import { JsonImportService } from './services/json-import.service';
import { CsvImportService } from './services/csv-import.service';
import { WooCommerceImportService } from './services/woocommerce-import.service';
import { InventoryPalImportService } from './services/inventorypal-import.service';
import { InventoryPalImportProcessor } from './processors/inventorypal-import.processor';
import { INVENTORYPAL_IMPORT_QUEUE } from './queues/inventorypal-import.queue';
import { ImportController } from './controllers/import.controller';
import { EmailsModule } from '../emails/emails.module';
import { DomainsModule } from '../domains/domains.module';
import { CustomersModule } from '../customers/customers.module';
import { EmailVerificationModule } from '../email-verification/email-verification.module';
import { shouldRunImportWorkers } from '../../config/process-role';
import { MarketingModule } from '../marketing/marketing.module';

const inventoryPalWorkerProviders = shouldRunImportWorkers()
  ? [InventoryPalImportProcessor]
  : [];

@Module({
  imports: [
    TypeOrmModule.forFeature([ImportJob, SyncState, Email, EmailSource, Domain]),
    EmailsModule,
    EmailVerificationModule,
    DomainsModule,
    CustomersModule,
    MarketingModule,
    BullModule.registerQueue({
      name: INVENTORYPAL_IMPORT_QUEUE,
    }),
  ],
  controllers: [ImportController],
  providers: [
    JsonImportService,
    CsvImportService,
    WooCommerceImportService,
    InventoryPalImportService,
    ...inventoryPalWorkerProviders,
  ],
  exports: [JsonImportService, CsvImportService, WooCommerceImportService, InventoryPalImportService],
})
export class ImportModule {}
