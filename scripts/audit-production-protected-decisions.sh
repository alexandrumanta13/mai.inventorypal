#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/lib/hetzner-ssh.sh

mailpal_node_prod <<'NODE'
const mysql = require('mysql2/promise');

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });

  try {
    const [elasticRecent] = await connection.query(`
      SELECT providerStatus, mappedStatus, sendEligibility, reasonCode,
             COUNT(*) AS rows_count, MAX(validatedAt) AS latest_at
      FROM email_validation_events
      WHERE provider = 'elastic_email'
        AND validatedAt >= UTC_TIMESTAMP() - INTERVAL 7 DAY
      GROUP BY providerStatus, mappedStatus, sendEligibility, reasonCode
      ORDER BY rows_count DESC
    `);

    const [protectedPromotions] = await connection.query(`
      SELECT event.id AS event_id, event.emailId, event.provider,
             event.providerStatus, event.providerSubStatus, event.reasonCode,
             event.validatedAt, email.email, email.verificationStatus,
             email.sendEligibility, email.doNotSendReason,
             email.lastValidationSource, email.lastValidationAt
      FROM email_validation_events event
      INNER JOIN emails email ON email.id = event.emailId
      WHERE event.id = (
        SELECT latest.id
        FROM email_validation_events latest
        WHERE latest.emailId = event.emailId
          AND latest.provider IN ('elastic_email', 'zerobounce')
        ORDER BY latest.validatedAt DESC, latest.id DESC
        LIMIT 1
      )
        AND event.sendEligibility = 'do_not_send'
        AND email.sendEligibility = 'safe_to_send'
    `);

    const [protectedReviews] = await connection.query(`
      SELECT event.id AS event_id, event.emailId, event.provider,
             event.providerStatus, event.reasonCode, event.validatedAt,
             email.sendEligibility, email.doNotSendReason,
             email.lastValidationSource, email.lastValidationAt
      FROM email_validation_events event
      INNER JOIN emails email ON email.id = event.emailId
      WHERE event.id = (
        SELECT latest.id
        FROM email_validation_events latest
        WHERE latest.emailId = event.emailId
          AND latest.provider IN ('elastic_email', 'zerobounce')
        ORDER BY latest.validatedAt DESC, latest.id DESC
        LIMIT 1
      )
        AND event.sendEligibility = 'do_not_send'
        AND email.sendEligibility = 'review'
    `);

    const [unsubscribeLeaks] = await connection.query(`
      SELECT COUNT(*) AS rows_count
      FROM emails
      WHERE gmailCategory = 'unsubscribe'
        AND sendEligibility <> 'do_not_send'
    `);

    const [manualTestLeaks] = await connection.query(`
      SELECT COUNT(*) AS rows_count
      FROM emails
      WHERE doNotSendReason IN ('quality_gate_test', 'manual_test', 'manual_ignored')
        AND sendEligibility <> 'do_not_send'
    `);

    const [protectedTotals] = await connection.query(`
      SELECT doNotSendReason, COUNT(*) AS rows_count
      FROM emails
      WHERE sendEligibility = 'do_not_send'
      GROUP BY doNotSendReason
      ORDER BY rows_count DESC
      LIMIT 20
    `);

    console.log(JSON.stringify({
      elasticRecent,
      protectedPromotions,
      protectedReviews,
      unsubscribeLeaks: Number(unsubscribeLeaks[0]?.rows_count || 0),
      manualTestLeaks: Number(manualTestLeaks[0]?.rows_count || 0),
      protectedTotals,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
NODE
