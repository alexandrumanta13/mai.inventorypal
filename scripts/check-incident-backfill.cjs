// Run on the production server from the app directory, with .env.production loaded.
const fs = require('node:fs');
const mysql = require('mysql2/promise');
const { Queue } = require('bullmq');

async function main() {
  const manifest = JSON.parse(fs.readFileSync('/tmp/mailpal-backfill-20260907.json', 'utf8'));
  const db = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME, password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });
  try {
    const [rows] = await db.query(
      'SELECT id,status,totalRecords,processedRecords,importedEmails,duplicateEmails,invalidEmails,startedAt,completedAt,errorMessage FROM import_jobs WHERE id=?',
      [manifest.import.jobId],
    );
    console.log(JSON.stringify({ time: new Date().toISOString(), import: rows[0] }));
  } finally {
    await db.end();
  }
  const connection = {
    host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT || 6379),
    username: process.env.REDIS_USERNAME || undefined, password: process.env.REDIS_PASSWORD,
    db: Number(process.env.REDIS_DB || 0), connectTimeout: 5000, maxRetriesPerRequest: 1,
  };
  const prefix = process.env.REDIS_USERNAME ? `${process.env.REDIS_USERNAME}:bull` : 'bull';
  for (const [name, id] of [
    ['inventorypal-import', `inventorypal-import-${manifest.import.jobId}`],
    ['gmail-scan', manifest.gmail.jobId], ['email-verification', null],
  ]) {
    const queue = new Queue(name, { connection, prefix });
    try {
      const counts = await queue.getJobCounts('active', 'waiting', 'delayed', 'failed');
      const job = id ? await queue.getJob(id) : null;
      console.log(JSON.stringify({ queue: name, counts, job: job ? {
        id: job.id, state: await job.getState(), progress: job.progress,
        result: job.returnvalue, attemptsMade: job.attemptsMade, failedReason: job.failedReason,
      } : null }));
    } finally {
      await queue.close();
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
