#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/lib/hetzner-ssh.sh

mailpal_node_prod <<'NODE'
const { Queue } = require('bullmq');

const connection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT || 6379),
  username: process.env.REDIS_USERNAME || undefined,
  password: process.env.REDIS_PASSWORD || undefined,
  db: Number(process.env.REDIS_DB || 0),
};
const prefix = process.env.REDIS_USERNAME ? `${process.env.REDIS_USERNAME}:bull` : 'bull';
const queueNames = ['gmail-scan', 'email-verification', 'typo-scan', 'inventorypal-import'];

async function main() {
  const queues = queueNames.map((name) => new Queue(name, { connection, prefix }));

  try {
    for (const queue of queues) {
      const counts = await queue.getJobCounts(
        'active',
        'waiting',
        'delayed',
        'prioritized',
        'failed',
      );
      console.log(`${queue.name}: ${JSON.stringify(counts)}`);

      const activeJobs = await queue.getActive(0, 9);
      for (const job of activeJobs) {
        const progress = typeof job.progress === 'object'
          ? JSON.stringify(job.progress)
          : String(job.progress ?? '');
        console.log(
          `${queue.name} active job: ${JSON.stringify({
            id: job.id,
            name: job.name,
            progress,
            processedOn: job.processedOn || null,
            attemptsMade: job.attemptsMade,
          })}`,
        );
      }
    }
  } finally {
    await Promise.all(queues.map((queue) => queue.close()));
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
NODE
