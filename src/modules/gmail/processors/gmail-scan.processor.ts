import { GmailScanPaused, GmailScanControl } from '../services/gmail-scan-control.service';
import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { DelayedError, Job } from 'bullmq';
import { GmailService, GmailPageCheckpoint } from '../services/gmail.service';

export type ScanType = 'smart' | 'unsubscribe' | 'orders' | 'abuse';

export interface GmailScanJobData {
  scanType: ScanType;
  account?: string;
  inboundOnly?: boolean;
  maxResults?: number; // Optional: if not provided, scan ALL emails
  daysBack?: number;
  afterDate?: string;
  beforeDate?: string;
  autoUpdate: boolean;
  batchSize?: number;
  checkpoint?: GmailPageCheckpoint;
  savedProgress?: ScanProgress;
  windowFrozen?: boolean;
}

export interface ScanProgress {
  listRequests?: number;
  metadataRequests?: number;
  fullRequests?: number;
  alreadyProcessed?: number;
  scanned: number;
  detected: number;
  updated: number;
  created: number;
  errors: number;
  currentBatch: number;
  totalBatches: number;
  pageToken?: string;
}

/**
 * BullMQ Processor for Gmail Scanning
 *
 * Processes Gmail scanning jobs in batches to avoid blocking and enable resume
 * - Batch size: 500 emails (Gmail API limit)
 * - Progress tracking: Updates after each batch
 * - Resume capable: Saves pageToken for continuation
 * - Retry logic: 2 retries with exponential backoff
 */
@Processor('gmail-scan', {
  concurrency: 1, // Process one scan at a time to avoid Gmail API rate limits
})
export class GmailScanProcessor extends WorkerHost {
  private readonly logger = new Logger(GmailScanProcessor.name);

  constructor(private readonly gmailService: GmailService, private readonly scanControl: GmailScanControl) {
    super();
  }

  /**
   * Process Gmail scan job in batches
   * If maxResults is not provided, scans ALL emails until no more pages
   */
  async process(job: Job<GmailScanJobData>, token?: string): Promise<ScanProgress> {
    const { scanType, account, inboundOnly, maxResults, daysBack, afterDate, beforeDate, autoUpdate, batchSize = 500 } = job.data;

    const scanAll = !maxResults;
    this.logger.log(
      `Starting ${scanType} scan job ${job.id}${account ? ` (${account})` : ''}: ${scanAll ? 'SCAN ALL EMAILS' : `maxResults=${maxResults}`}, daysBack=${daysBack}, afterDate=${afterDate}, beforeDate=${beforeDate}, inboundOnly=${Boolean(inboundOnly)}`,
    );

    const progress: ScanProgress = {
      scanned: 0,
      detected: 0,
      updated: 0,
      created: 0,
      errors: 0,
      currentBatch: 0,
      totalBatches: scanAll ? -1 : Math.ceil(maxResults / batchSize), // -1 means unknown total
    };

    Object.assign(progress, job.data.savedProgress || {});
    try {
      await this.scanControl.assertAllowed(account);
      // Freeze relative windows so a delayed retry scans the same mailbox interval.
      if (!job.data.windowFrozen) {
        await job.updateData({ ...job.data, windowFrozen: true, beforeDate: job.data.beforeDate || new Date(job.timestamp).toISOString(),
          afterDate: job.data.afterDate || (daysBack || scanType !== 'smart' ? new Date(job.timestamp - (daysBack || 90) * 86400000).toISOString() : undefined) });
      }
      if (progress.currentBatch && (!progress.pageToken || (maxResults && progress.scanned >= maxResults))) return progress;
      let pageToken = progress.pageToken;
      let batch = progress.currentBatch;
      const saveCheckpoint = async (checkpoint: GmailPageCheckpoint) => {
        await job.updateData({ ...job.data, checkpoint });
      };

      // Process in batches until no more pages (or maxResults reached)
      do {
        batch++;
        const batchMaxResults = scanAll
          ? batchSize
          : Math.min(batchSize, maxResults - progress.scanned);

        this.logger.log(
          `Processing batch ${batch}${scanAll ? '' : `/${progress.totalBatches}`} (up to ${batchMaxResults} emails)${pageToken ? ' [continuing...]' : ''}`,
        );

        let batchResult;
        switch (scanType) {
          case 'smart':
            batchResult = await this.gmailService.scanGmailSmart({
              account,
              inboundOnly,
              maxResults: batchMaxResults,
              daysBack,
              afterDate: job.data.afterDate,
              beforeDate: job.data.beforeDate,
              autoUpdate,
              pageToken,
              checkpoint: job.data.checkpoint,
              saveCheckpoint,
            });
            progress.detected +=
              batchResult.ordersDetected +
              batchResult.unsubscribeDetected +
              batchResult.bounceDetected +
              batchResult.abuseDetected;
            break;

          case 'unsubscribe':
            batchResult = await this.gmailService.scanGmailForUnsubscribes({
              account,
              maxResults: batchMaxResults,
              daysBack,
              afterDate: job.data.afterDate,
              beforeDate: job.data.beforeDate,
              autoUpdate,
              pageToken,
              checkpoint: job.data.checkpoint,
              saveCheckpoint,
            });
            progress.detected += batchResult.unsubscribeDetected + batchResult.bounceDetected;
            break;

          case 'orders':
            batchResult = await this.gmailService.scanGmailForOrders({
              account,
              maxResults: batchMaxResults,
              daysBack,
              afterDate: job.data.afterDate,
              beforeDate: job.data.beforeDate,
              autoUpdate,
              pageToken,
              checkpoint: job.data.checkpoint,
              saveCheckpoint,
            });
            progress.detected += batchResult.ordersDetected;
            break;

          case 'abuse':
            batchResult = await this.gmailService.scanGmailForAbuse({
              account,
              maxResults: batchMaxResults,
              daysBack,
              afterDate: job.data.afterDate,
              beforeDate: job.data.beforeDate,
              autoUpdate,
              pageToken,
              checkpoint: job.data.checkpoint,
              saveCheckpoint,
            });
            progress.detected += batchResult.abuseDetected;
            break;
        }

        // Aggregate results
        for (const key of ['listRequests', 'metadataRequests', 'fullRequests', 'alreadyProcessed']) progress[key] = (progress[key] || 0) + (batchResult[key] || 0);
        progress.scanned += batchResult.scanned;
        progress.updated += batchResult.updated;
        progress.created += batchResult.created;
        progress.errors += batchResult.errors;
        progress.currentBatch = batch;
        progress.pageToken = batchResult.nextPageToken;

        await job.updateData({ ...job.data, checkpoint: undefined, savedProgress: { ...progress } });

        // Update job progress
        if (scanAll) {
          // For unlimited scans, we can't show percentage, just report scanned count
          await job.updateProgress(progress.scanned);
        } else {
          // For limited scans, show percentage
          const percentage = Math.round((progress.scanned / maxResults) * 100);
          await job.updateProgress(percentage);
        }

        this.logger.log(
          `Batch ${batch} complete: ${batchResult.scanned} scanned, ${progress.detected} total detected, ${progress.scanned} total scanned`,
        );

        // Get next page token
        pageToken = batchResult.nextPageToken;

        // Small delay between batches to avoid hitting Gmail API rate limits
        if (pageToken || (maxResults && progress.scanned < maxResults)) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }

        // Continue if:
        // - Scanning all emails AND there's a next page token
        // - OR scanning limited emails AND haven't reached max AND there's a next page token
      } while (
        pageToken &&
        (scanAll || progress.scanned < maxResults)
      );

      this.logger.log(
        `${scanType} scan job ${job.id} completed: ${progress.scanned} scanned, ${progress.detected} detected, ${batch} batches processed`,
      );

      return progress;
    } catch (error) {
      if (error instanceof GmailScanPaused) {
        await job.updateProgress({ ...progress, partialBatch: job.data.checkpoint?.result, paused: true, nextResumeAt: new Date(error.resumeAt).toISOString(), reason: error.message });
        await job.moveToDelayed(error.resumeAt, token);
        throw new DelayedError();
      }
      this.logger.error(`${scanType} scan job ${job.id} failed: ${error.message}`, error.stack);
      throw error;
    }
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job<GmailScanJobData>, result: ScanProgress) {
    this.logger.log(
      `Job ${job.id} completed: ${result.scanned} scanned, ${result.detected} detected, ${result.updated} updated, ${result.created} created`,
    );
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<GmailScanJobData>, error: Error) {
    this.logger.error(
      `Job ${job.id} failed permanently: ${job.data.scanType} scan - ${error.message}`,
    );
  }

  @OnWorkerEvent('active')
  onActive(job: Job<GmailScanJobData>) {
    this.logger.log(`Job ${job.id} started: ${job.data.scanType} scan`);
  }

  @OnWorkerEvent('progress')
  onProgress(job: Job<GmailScanJobData>, progress: number) {
    this.logger.debug(`Job ${job.id} progress: ${progress}%`);
  }
}
