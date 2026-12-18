import { GmailScanPaused } from './gmail-scan-control.service';
import { GmailScheduledTask } from './gmail-scheduled-task.service';

describe('GmailScheduledTask', () => {
  const fixedNow = new Date('2026-07-08T22:00:00.000Z');
  const originalScheduledFlag = process.env.GMAIL_SCHEDULED_SCANS_ENABLED;
  let queue: {
    getActiveCount: jest.Mock;
    getWaitingCount: jest.Mock;
    getDelayedCount: jest.Mock;
    add: jest.Mock;
    isPaused: jest.Mock;
  };
  let assertAllowed: jest.Mock;
  let service: GmailScheduledTask;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(fixedNow);
    process.env.GMAIL_SCHEDULED_SCANS_ENABLED = 'true';
    queue = {
      isPaused: jest.fn().mockResolvedValue(false),
      getActiveCount: jest.fn().mockResolvedValue(0),
      getWaitingCount: jest.fn().mockResolvedValue(0),
      getDelayedCount: jest.fn().mockResolvedValue(0),
      add: jest.fn().mockResolvedValue({ id: 'daily-1' }),
    };
    assertAllowed = jest.fn().mockResolvedValue(undefined);
    service = new GmailScheduledTask(queue as any, { assertAllowed } as any);
  });

  afterEach(() => {
    if (originalScheduledFlag === undefined) {
      delete process.env.GMAIL_SCHEDULED_SCANS_ENABLED;
    } else {
      process.env.GMAIL_SCHEDULED_SCANS_ENABLED = originalScheduledFlag;
    }
    jest.useRealTimers();
  });

  it('keeps recurring Gmail schedules disabled by default (one-time catch-up + hooks mode)', async () => {
    delete process.env.GMAIL_SCHEDULED_SCANS_ENABLED;
    await service.handleDailyFullScan();
    await service.handleWeeklyReconciliationScan();
    expect(queue.isPaused).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('skips quietly without throwing error stack traces when GmailScanControl is manually paused', async () => {
    assertAllowed.mockRejectedValueOnce(new GmailScanPaused(Date.now() + 60_000, 'Gmail scans manually paused'));
    const errorSpy = jest.spyOn((service as any).logger, 'error');

    await service.handleDailyFullScan();

    expect(queue.add).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('does not enqueue either schedule while paused', async () => {
    queue.isPaused.mockResolvedValue(true);
    await service.handleDailyFullScan();
    await service.handleWeeklyReconciliationScan();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('does not enqueue the daily scan when another Gmail scan is active', async () => {
    queue.getActiveCount.mockResolvedValueOnce(1);

    await service.handleDailyFullScan();

    expect(queue.add).not.toHaveBeenCalled();
  });

  it('queues the daily smart scan for the last 36 hours when the Gmail scan queue is idle', async () => {
    await service.handleDailyFullScan();

    expect(queue.add).toHaveBeenCalledWith(
      'daily-smart-scan',
      {
        scanType: 'smart',
        daysBack: undefined,
        afterDate: '2026-07-07T10:00:00.000Z',
        autoUpdate: true,
      },
      expect.objectContaining({
        attempts: 3,
        removeOnFail: false,
      }),
    );
  });

  it('queues a weekly reconciliation scan for the last 7 days', async () => {
    await service.handleWeeklyReconciliationScan();

    expect(queue.add).toHaveBeenCalledWith(
      'weekly-reconciliation-smart-scan',
      {
        scanType: 'smart',
        daysBack: 7,
        afterDate: undefined,
        autoUpdate: true,
      },
      expect.objectContaining({
        attempts: 3,
        removeOnFail: false,
      }),
    );
  });
});
