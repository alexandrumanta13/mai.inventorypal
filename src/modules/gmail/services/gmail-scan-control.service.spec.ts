import { GmailScanControl, GmailScanPaused, gmailRetryAt } from './gmail-scan-control.service';

describe('persistent Gmail account gate', () => {
  const now = Date.parse('2026-09-21T10:00:00Z');
  it('honors the latest provider deadline plus one minute', () => {
    expect(gmailRetryAt({ code: 429, message: 'Retry after 2026-09-21T12:00:00.000Z', response: { headers: { 'retry-after': '60' } } }, now)).toBe(Date.parse('2026-09-21T12:01:00Z'));
    expect(gmailRetryAt({ response: { status: 403, data: { error: { errors: [{ reason: 'userRateLimitExceeded' }] } } } }, now)).toBe(now + 16 * 60_000);
    expect(gmailRetryAt({ code: 429, response: { headers: { 'retry-after': 'Mon, 21 Sep 2026 13:00:00 GMT' } } }, now)).toBe(Date.parse('2026-09-21T13:01:00Z'));
    expect(gmailRetryAt({ code: 403, message: 'Forbidden' }, now)).toBeNull();
  });

  it('blocks all read types while manually paused, including after Redis pause is lost', async () => {
    const db = { query: jest.fn().mockResolvedValue([{ account: 'office@example.com', manuallyPaused: 1, resumeAt: 0 }]) };
    const queue = { isPaused: jest.fn().mockResolvedValue(false) };
    const gate = new GmailScanControl(db as any, queue as any);
    const read = jest.fn();
    for (const kind of ['list', 'metadata', 'full'] as const) await expect(gate.request(kind, read)).rejects.toBeInstanceOf(GmailScanPaused);
    expect(read).not.toHaveBeenCalled();
  });

  it('persists a cooldown and a new process observes it without making another Gmail request', async () => {
    const state = { account: 'office@example.com', manuallyPaused: 0, resumeAt: 0 };
    const db = { query: jest.fn(async (sql: string, args: any[]) => {
      if (sql.startsWith('SELECT')) return [{ ...state }];
      if (sql.includes('GREATEST')) state.resumeAt = Math.max(state.resumeAt, args[0]);
      return [];
    }) };
    const queue = { isPaused: jest.fn().mockResolvedValue(false) };
    const read = jest.fn().mockRejectedValue({ code: 429, response: { headers: { 'retry-after': '3600' } } });
    await expect(new GmailScanControl(db as any, queue as any).request('metadata', read)).rejects.toBeInstanceOf(GmailScanPaused);
    await expect(new GmailScanControl(db as any, queue as any).request('full', read)).rejects.toBeInstanceOf(GmailScanPaused);
    expect(read).toHaveBeenCalledTimes(1);
    expect(state.resumeAt).toBeGreaterThan(Date.now() + 3599_000);
  });
});
