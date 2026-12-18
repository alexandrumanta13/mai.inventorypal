// Run on the MailPal host: DOTENV_CONFIG_PATH=.env.production node -r dotenv/config scripts/manage-gmail-scans.cjs status|pause|initialize|verify-paused|resume
const mysql = require('mysql2/promise');
const { Queue } = require('bullmq');
const { createHash } = require('crypto');

async function main() {
  const mode = process.argv[2] || 'status';
  if (!['status', 'pause', 'initialize', 'verify-paused', 'resume'].includes(mode)) throw new Error('Invalid operation');
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE });
  const queue = new Queue('gmail-scan', { connection: { host: process.env.REDIS_HOST || 'localhost', port: Number(process.env.REDIS_PORT || 6379), username: process.env.REDIS_USERNAME || undefined, password: process.env.REDIS_PASSWORD || undefined, db: Number(process.env.REDIS_DB || 0) }, prefix: process.env.REDIS_USERNAME ? `${process.env.REDIS_USERNAME}:bull` : 'bull' });
  const adapter = { query: async (...args) => (await db.query(...args))[0] };
  const key = createHash('sha256').update(process.env.GMAIL_REFRESH_TOKEN || '').digest('hex');
  try {
    if (mode === 'initialize') {
      await queue.pause();
      const { CreateGmailScanState1790000000000 } = require('../dist/src/database/migrations/1790000000000-CreateGmailScanState');
      await new CreateGmailScanState1790000000000().up(adapter);
      const { google } = require('googleapis');
      const auth = new google.auth.OAuth2(process.env.GMAIL_CLIENT_ID, process.env.GMAIL_CLIENT_SECRET, process.env.GMAIL_REDIRECT_URI);
      auth.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });
      // One explicit identity check; no message reads and no automatic retry.
      const profile = await google.gmail({ version: 'v1', auth }).users.getProfile({ userId: 'me' }, { retry: false });
      const account = profile.data.emailAddress.toLowerCase();
      await db.query('INSERT INTO gmail_scan_accounts (account, credentialKey, manuallyPaused) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE credentialKey = VALUES(credentialKey), manuallyPaused = 1', [account, key]);
      console.log(JSON.stringify({ verifiedAccount: account }));
    }
    if (mode === 'pause') {
      await queue.pause();
      await db.query('UPDATE gmail_scan_accounts SET manuallyPaused = 1 WHERE credentialKey = ?', [key]);
    }
    if (mode === 'resume') {
      const [rows] = await db.query('SELECT account, resumeAt FROM gmail_scan_accounts WHERE credentialKey = ?', [key]);
      if (!rows.length || Number(rows[0].resumeAt) > Date.now()) throw new Error('Account missing or provider cooldown has not expired');
      await db.query('UPDATE gmail_scan_accounts SET manuallyPaused = 0 WHERE credentialKey = ?', [key]);
      await queue.resume();
    }
    const { GmailScanControl, GmailScanPaused } = require('../dist/src/modules/gmail/services/gmail-scan-control.service');
    const gate = new GmailScanControl(adapter, queue);
    if (mode === 'verify-paused') {
      const { GmailService } = require('../dist/src/modules/gmail/services/gmail.service');
      const { GmailScheduledTask } = require('../dist/src/modules/gmail/services/gmail-scheduled-task.service');
      const service = new GmailService({}, {}, {}, {}, {}, {}, {}, gate);
      for (const method of ['scanGmailSmart', 'scanGmailForUnsubscribes', 'scanGmailForOrders', 'scanGmailForAbuse', 'getSampleEmails']) {
        try { await service[method]({}); throw new Error(`${method} was NOT blocked`); }
        catch (error) { if (!(error instanceof GmailScanPaused)) throw error; }
      }
      for (const kind of ['list', 'metadata', 'full']) {
        try { await gate.request(kind, () => { throw new Error('Unexpected Gmail request'); }); throw new Error('Request not blocked'); }
        catch (error) { if (!(error instanceof GmailScanPaused)) throw error; }
      }
      const scheduled = new GmailScheduledTask(queue, gate);
      await scheduled.handleDailyFullScan();
      await scheduled.handleWeeklyReconciliationScan();
      console.log(JSON.stringify({ verifiedBlockedEntryPoints: 5, verifiedBlockedRequestTypes: 3, schedulesChecked: 2 }));
    }
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), control: await gate.status(), queuePaused: await queue.isPaused(), jobs: await queue.getJobCounts() }));
  } finally {
    await db.end();
    await queue.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
