import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { InventoryPalImportService } from '../services/inventorypal-import.service';
import {
  INVENTORYPAL_IMPORT_QUEUE,
  InventoryPalImportJobData,
} from '../queues/inventorypal-import.queue';

@Processor(INVENTORYPAL_IMPORT_QUEUE, {
  concurrency: 1,
})
export class InventoryPalImportProcessor extends WorkerHost {
  private readonly logger = new Logger(InventoryPalImportProcessor.name);

  constructor(private readonly inventoryPalImportService: InventoryPalImportService) {
    super();
  }

  async process(job: Job<InventoryPalImportJobData>): Promise<void> {
    const { importJobId, daysBack, limit, trigger } = job.data || ({} as InventoryPalImportJobData);

    if (!Number.isInteger(importJobId) || importJobId < 1) {
      throw new Error(`Invalid InventoryPal import job id: ${importJobId}`);
    }

    this.logger.log(
      `Processing durable InventoryPal import ${importJobId} (queue job ${job.id}, attempt ${job.attemptsMade + 1})`,
    );

    try {
      await this.inventoryPalImportService.processInventoryPalImport(importJobId, {
        daysBack,
        limit,
        ...(trigger ? { trigger } : {}),
      });
    } catch (error) {
      const attempts = Math.max(Number(job.opts.attempts) || 1, 1);
      const finalAttempt = job.attemptsMade + 1 >= attempts;

      await this.inventoryPalImportService.handleQueuedImportFailure(
        importJobId,
        error.message,
        finalAttempt,
      );

      this.logger.error(
        `InventoryPal import ${importJobId} failed${finalAttempt ? ' permanently' : '; retry scheduled'}: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job<InventoryPalImportJobData>): void {
    this.logger.log(
      `Durable InventoryPal queue job ${job.id} completed for import ${job.data.importJobId}`,
    );
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<InventoryPalImportJobData> | undefined, error: Error): void {
    this.logger.error(
      `Durable InventoryPal queue job ${job?.id || 'unknown'} failed: ${error.message}`,
    );
  }
}
