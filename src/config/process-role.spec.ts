import {
  shouldRunHttpApi,
  shouldRunImportWorkers,
  shouldRunWorkers,
} from './process-role';

describe('process role isolation', () => {
  const originalRole = process.env.INVENTORYPAL_PROCESS_ROLE;

  afterEach(() => {
    if (originalRole === undefined) {
      delete process.env.INVENTORYPAL_PROCESS_ROLE;
    } else {
      process.env.INVENTORYPAL_PROCESS_ROLE = originalRole;
    }
  });

  it('runs only HTTP producers in the API process', () => {
    process.env.INVENTORYPAL_PROCESS_ROLE = 'api';

    expect(shouldRunHttpApi()).toBe(true);
    expect(shouldRunWorkers()).toBe(false);
    expect(shouldRunImportWorkers()).toBe(false);
  });

  it('keeps Gmail and verification processors in the general worker', () => {
    process.env.INVENTORYPAL_PROCESS_ROLE = 'worker';

    expect(shouldRunHttpApi()).toBe(false);
    expect(shouldRunWorkers()).toBe(true);
    expect(shouldRunImportWorkers()).toBe(false);
  });

  it('runs only SuppliKit processing in the import worker', () => {
    process.env.INVENTORYPAL_PROCESS_ROLE = 'import-worker';

    expect(shouldRunHttpApi()).toBe(false);
    expect(shouldRunWorkers()).toBe(false);
    expect(shouldRunImportWorkers()).toBe(true);
  });
});
