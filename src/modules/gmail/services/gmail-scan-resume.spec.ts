import { GmailService } from './gmail.service';
import { GmailScanPaused } from './gmail-scan-control.service';
import { GmailScanProcessor } from '../processors/gmail-scan.processor';
import { DelayedError } from 'bullmq';

describe('Gmail scan pause and checkpoint', () => {
  it('stops at the failing message, resumes its page, and skips processed IDs in overlapping scans', async () => {
    const seen = new Set<string>();
    const control = { run: (fn: any) => fn(), withCheckpoint: (mode: any, options: any, scan: any) => scan(options), processed: async (id: string) => seen.has(id), markProcessed: async (id: string) => { seen.add(id); } };
    const service: any = new GmailService({} as any, { isAvailable: () => false } as any, { updateProgress: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any, control as any);
    service.applyRateLimit = async () => {};
    service.markEmailAsUnsubscribed = jest.fn().mockResolvedValue(false);
    const list = jest.fn().mockResolvedValue({ data: { messages: [{ id: 'one' }, { id: 'two' }, { id: 'three' }] } });
    let blocked = true;
    const get = jest.fn(async ({ id, format }) => {
      if (id === 'two' && format === 'full' && blocked) throw new GmailScanPaused(Date.now() + 3600_000, 'rate limit', true);
      return { data: { labelIds: id === 'two' ? [] : ['CATEGORY_PROMOTIONS'], payload: { headers: [{ name: 'From', value: 'client@example.com' }, { name: 'Subject', value: 'unsubscribe' }] } } };
    });
    service.guardedGmail = () => ({ users: { messages: { list, get } } });
    let checkpoint: any;
    const options = { autoUpdate: true, saveCheckpoint: async (value: any) => { checkpoint = JSON.parse(JSON.stringify(value)); } };
    await expect(service.scanGmailSmart(options)).rejects.toBeInstanceOf(GmailScanPaused);
    expect(checkpoint.position).toBe(1);
    expect(seen).toEqual(new Set(['one']));
    expect(get.mock.calls.map(args => args[0].id)).toEqual(['one', 'two', 'two']);
    blocked = false;
    const result = await service.scanGmailSmart({ ...options, checkpoint });
    expect(result.scanned).toBe(3);
    expect(result.errors).toBe(1);
    expect(list).toHaveBeenCalledTimes(1);
    expect(get.mock.calls.map(args => args[0].id)).toEqual(['one', 'two', 'two', 'two', 'two', 'three']);
    expect(service.markEmailAsUnsubscribed).toHaveBeenCalledTimes(1);
    get.mockClear();
    const overlap = await service.scanGmailSmart({ autoUpdate: true });
    expect(overlap.alreadyProcessed).toBe(3);
    expect(get).not.toHaveBeenCalled();
  });

  it('moves a rate-limited job to delayed without consuming normal retries or completing it', async () => {
    const resumeAt = Date.now() + 3600_000;
    const processor = new GmailScanProcessor({} as any, { assertAllowed: async () => { throw new GmailScanPaused(resumeAt, 'provider deadline'); } } as any);
    const job = { data: { scanType: 'smart', autoUpdate: true }, updateProgress: jest.fn(), moveToDelayed: jest.fn() };
    await expect(processor.process(job as any, 'lock-token')).rejects.toBeInstanceOf(DelayedError);
    expect(job.moveToDelayed).toHaveBeenCalledWith(resumeAt, 'lock-token');
  });
});
