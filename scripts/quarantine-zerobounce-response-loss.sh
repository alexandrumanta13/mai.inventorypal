#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/lib/hetzner-ssh.sh

MODE="${1:-dry-run}"
if [[ "${MODE}" != "dry-run" && "${MODE}" != "apply" ]]; then
  echo "Usage: $0 [dry-run|apply]" >&2
  exit 1
fi

mailpal_node_prod "ZEROBOUNCE_QUARANTINE_MODE=${MODE}" <<'NODE'
const mysql = require('mysql2/promise');

async function main() {
  const mode = process.env.ZEROBOUNCE_QUARANTINE_MODE || 'dry-run';
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });

  try {
    const [before] = await connection.query(`
      SELECT COUNT(*) AS total,
             SUM(email.sendEligibility = 'safe_to_send') AS safe_to_send,
             SUM(email.sendEligibility = 'review') AS review
      FROM email_validation_events event
      INNER JOIN emails email ON email.id = event.emailId
      WHERE event.provider = 'zerobounce'
        AND event.providerStatus = 'response_not_persisted'
    `);

    const total = Number(before[0]?.total || 0);
    if (total !== 8) {
      throw new Error(`Expected exactly 8 response-loss rows, found ${total}. No changes applied.`);
    }

    if (mode === 'apply') {
      await connection.beginTransaction();
      try {
        await connection.query(`
          UPDATE emails email
          INNER JOIN email_validation_events event ON event.emailId = email.id
          SET email.sendEligibility = 'review',
              email.doNotSendReason = 'zerobounce_response_not_persisted',
              email.lastValidationSource = 'manual',
              email.lastValidationAt = UTC_TIMESTAMP(),
              email.smtpErrorMessage = 'ZeroBounce response was not persisted; manual review required before marketing sends'
          WHERE event.provider = 'zerobounce'
            AND event.providerStatus = 'response_not_persisted'
        `);

        await connection.query(`
          UPDATE email_validation_batches batch
          SET batch.status = 'failed',
              batch.errorMessage = 'ZeroBounce response was not persisted; 8 identified rows were quarantined in review on 2026-07-11.'
          WHERE batch.id IN (
            SELECT DISTINCT event.batchId
            FROM email_validation_events event
            WHERE event.provider = 'zerobounce'
              AND event.providerStatus = 'response_not_persisted'
              AND event.batchId IS NOT NULL
          )
        `);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      }
    }

    const [after] = await connection.query(`
      SELECT COUNT(*) AS total,
             SUM(email.sendEligibility = 'safe_to_send') AS safe_to_send,
             SUM(email.sendEligibility = 'review') AS review,
             SUM(email.doNotSendReason = 'zerobounce_response_not_persisted') AS explicit_reason
      FROM email_validation_events event
      INNER JOIN emails email ON email.id = event.emailId
      WHERE event.provider = 'zerobounce'
        AND event.providerStatus = 'response_not_persisted'
    `);
    const [batches] = await connection.query(`
      SELECT batch.id, batch.status, batch.errorMessage
      FROM email_validation_batches batch
      WHERE batch.id IN (
        SELECT DISTINCT event.batchId
        FROM email_validation_events event
        WHERE event.provider = 'zerobounce'
          AND event.providerStatus = 'response_not_persisted'
          AND event.batchId IS NOT NULL
      )
    `);

    console.log(JSON.stringify({ mode, before: before[0], after: after[0], batches }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
NODE
