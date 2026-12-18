export const INVENTORYPAL_IMPORT_QUEUE = 'inventorypal-import';
export const INVENTORYPAL_IMPORT_JOB = 'sync-customers';

export type InventoryPalImportTrigger = 'webhook' | 'scheduled' | 'manual';

export interface InventoryPalImportJobData {
  importJobId: number;
  daysBack: number;
  limit: number;
  trigger?: InventoryPalImportTrigger;
}

export function getInventoryPalQueueJobId(importJobId: number): string {
  return `inventorypal-import-${importJobId}`;
}
