import { InventoryPalImportProcessor } from './inventorypal-import.processor';

describe('InventoryPalImportProcessor', () => {
  const createJob = (attemptsMade = 0) => ({
    id: 'inventorypal-import-951',
    data: {
      importJobId: 951,
      daysBack: 7,
      limit: 5000,
    },
    attemptsMade,
    opts: {
      attempts: 3,
    },
  }) as any;

  it('runs the persisted import through the dedicated worker', async () => {
    const inventoryPalImportService = {
      processInventoryPalImport: jest.fn().mockResolvedValue(undefined),
      handleQueuedImportFailure: jest.fn(),
    } as any;
    const processor = new InventoryPalImportProcessor(inventoryPalImportService);

    await processor.process(createJob());

    expect(inventoryPalImportService.processInventoryPalImport).toHaveBeenCalledWith(951, {
      daysBack: 7,
      limit: 5000,
    });
    expect(inventoryPalImportService.handleQueuedImportFailure).not.toHaveBeenCalled();
  });

  it('keeps the database job retryable before the final queue attempt', async () => {
    const inventoryPalImportService = {
      processInventoryPalImport: jest.fn().mockRejectedValue(new Error('temporary failure')),
      handleQueuedImportFailure: jest.fn().mockResolvedValue(undefined),
    } as any;
    const processor = new InventoryPalImportProcessor(inventoryPalImportService);

    await expect(processor.process(createJob(0))).rejects.toThrow('temporary failure');
    expect(inventoryPalImportService.handleQueuedImportFailure).toHaveBeenCalledWith(
      951,
      'temporary failure',
      false,
    );
  });

  it('marks the database job failed on the final queue attempt', async () => {
    const inventoryPalImportService = {
      processInventoryPalImport: jest.fn().mockRejectedValue(new Error('permanent failure')),
      handleQueuedImportFailure: jest.fn().mockResolvedValue(undefined),
    } as any;
    const processor = new InventoryPalImportProcessor(inventoryPalImportService);

    await expect(processor.process(createJob(2))).rejects.toThrow('permanent failure');
    expect(inventoryPalImportService.handleQueuedImportFailure).toHaveBeenCalledWith(
      951,
      'permanent failure',
      true,
    );
  });

  it('forwards webhook trigger so real-time sync skips heavy phone recovery scan', async () => {
    const inventoryPalImportService = {
      processInventoryPalImport: jest.fn().mockResolvedValue(undefined),
      handleQueuedImportFailure: jest.fn(),
    } as any;
    const processor = new InventoryPalImportProcessor(inventoryPalImportService);

    await processor.process({
      ...createJob(),
      data: {
        importJobId: 960,
        daysBack: 1,
        limit: 5000,
        trigger: 'webhook',
      },
    });

    expect(inventoryPalImportService.processInventoryPalImport).toHaveBeenCalledWith(960, {
      daysBack: 1,
      limit: 5000,
      trigger: 'webhook',
    });
  });
});
