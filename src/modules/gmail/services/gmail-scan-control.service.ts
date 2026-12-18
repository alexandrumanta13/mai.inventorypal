import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { createHash } from 'crypto';

export class GmailScanPaused extends Error {
  constructor(public readonly resumeAt: number, reason: string, public readonly rateLimited = false) {
    super(reason);
  }
}

export function gmailRetryAt(error: any, now = Date.now()): number | null {
  const data = error.response?.data?.error;
  const message = `${error.message || ''} ${data?.message || ''}`;
  const reasons = [...(data?.errors || []), ...(error.errors || [])];
  if (Number(error.response?.status || error.code || data?.code) !== 429 &&
      !reasons.some(e => /^(userRateLimitExceeded|rateLimitExceeded)$/.test(e.reason)) &&
      !/user[- ]?rate.?limit.?exceeded|userRateLimitExceeded|rateLimitExceeded/i.test(message)) return null;
  const headers = error.response?.headers;
  const header = headers?.get?.('retry-after') ?? headers?.['retry-after'];
  const headerTime = header && /^\d+(\.\d+)?$/.test(String(header))
    ? now + Number(header) * 1000 : Date.parse(header || '');
  const timestamp = message.match(/retry after\s+(\d{4}-\d\d-\d\d[T ][\d:.]+(?:Z|[+-]\d\d:\d\d))/i)?.[1];
  const candidates = [headerTime, Date.parse(timestamp || '')].filter(Number.isFinite);
  return Math.max(now, ...(candidates.length ? candidates : [now + 15 * 60_000])) + 60_000;
}

@Injectable()
export class GmailScanControl {
  constructor(private readonly db: DataSource, @InjectQueue('gmail-scan') private readonly queue: Queue) {}

  private credentialKey() {
    return createHash('sha256').update(process.env.GMAIL_REFRESH_TOKEN || '').digest('hex');
  }

  async state() {
    const [state] = await this.db.query('SELECT * FROM gmail_scan_accounts WHERE credentialKey = ?', [this.credentialKey()]);
    if (!state) throw new Error('Gmail account must be verified and registered before scanning');
    return state;
  }

  async status() {
    const state = await this.state();
    return { ...state, credentialKey: undefined, paused: !!Number(state.manuallyPaused) || await this.queue.isPaused(), nextResumeAt: Number(state.resumeAt) ? new Date(Number(state.resumeAt)).toISOString() : null };
  }

  async assertAllowed() {
    if (await this.queue.isPaused()) throw new GmailScanPaused(Date.now() + 60_000, 'Gmail scans manually paused');
    const state = await this.state();
    if (Number(state.manuallyPaused)) throw new GmailScanPaused(Date.now() + 60_000, 'Gmail scans manually paused');
    if (Number(state.resumeAt) > Date.now()) throw new GmailScanPaused(Number(state.resumeAt), `Gmail account paused until ${new Date(Number(state.resumeAt)).toISOString()}`);
    return state;
  }

  async request<T>(kind: 'list' | 'metadata' | 'full', read: () => Promise<T>, onAttempt?: () => void): Promise<T> {
    const state = await this.assertAllowed();
    await this.db.query(`UPDATE gmail_scan_accounts SET ${kind}Requests = ${kind}Requests + 1 WHERE account = ?`, [state.account]);
    onAttempt?.();
    try {
      return await read();
    } catch (error) {
      const resumeAt = gmailRetryAt(error);
      await this.db.query('UPDATE gmail_scan_accounts SET errors = errors + 1, resumeAt = GREATEST(resumeAt, ?) WHERE account = ?', [resumeAt || 0, state.account]);
      if (resumeAt) throw new GmailScanPaused(resumeAt, `Gmail rate limit; resume after ${new Date(resumeAt).toISOString()}`, true);
      throw error;
    }
  }

  async run<T>(scan: () => Promise<T>): Promise<T> {
    const state = await this.assertAllowed();
    const runner = this.db.createQueryRunner();
    const lock = `gmail-scan:${state.account}`.slice(0, 64);
    await runner.connect();
    let acquired = false;
    try {
      const [row] = await runner.query('SELECT GET_LOCK(?, 0) AS acquired', [lock]);
      acquired = Number(row.acquired) === 1;
      if (!acquired) throw new GmailScanPaused(Date.now() + 60_000, 'Another MailPal scan is using this account');
      await this.assertAllowed();
      return await scan();
    } finally {
      if (acquired) await runner.query('SELECT RELEASE_LOCK(?)', [lock]);
      await runner.release();
    }
  }

  // Direct HTTP scans also retain their page when interrupted; queued scans use BullMQ data.
  async withCheckpoint<T>(mode: string, options: any, scan: (options: any) => Promise<T>): Promise<T> {
    if (options.saveCheckpoint) return scan(options);
    const { account } = await this.state();
    const scanKey = createHash('sha256').update(JSON.stringify({ mode, options })).digest('hex');
    const [saved] = await this.db.query('SELECT state FROM gmail_scan_checkpoints WHERE account = ? AND scanKey = ?', [account, scanKey]);
    const state = saved ? JSON.parse(saved.state) : { options: {
      ...options, beforeDate: options.beforeDate || new Date().toISOString(),
      afterDate: options.afterDate || (options.daysBack || mode !== 'smart' ? new Date(Date.now() - (options.daysBack || 90) * 86400000).toISOString() : undefined),
    } };
    const result = await scan({ ...state.options, checkpoint: state.checkpoint,
      saveCheckpoint: async (checkpoint: any) => {
        state.checkpoint = checkpoint;
        await this.db.query('INSERT INTO gmail_scan_checkpoints (account, scanKey, state) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE state = VALUES(state)', [account, scanKey, JSON.stringify(state)]);
      },
    });
    await this.db.query('DELETE FROM gmail_scan_checkpoints WHERE account = ? AND scanKey = ?', [account, scanKey]);
    return result;
  }

  async processed(id: string, mode: string): Promise<boolean> {
    const { account } = await this.state();
    const rows = await this.db.query('SELECT 1 FROM gmail_processed_messages WHERE account = ? AND messageId = ? AND scanType = ?', [account, id, mode]);
    return rows.length > 0;
  }

  async markProcessed(id: string, mode: string) {
    const { account } = await this.state();
    await this.db.query('INSERT IGNORE INTO gmail_processed_messages (account, messageId, scanType) VALUES (?, ?, ?)', [account, id, mode]);
  }
}
