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
    let currentCredits = null;
    let creditCheckError = null;
    if (process.env.ZEROBOUNCE_API_KEY) {
      try {
        const params = new URLSearchParams({ api_key: process.env.ZEROBOUNCE_API_KEY });
        const response = await fetch(`https://api.zerobounce.net/v2/getcredits?${params.toString()}`);
        const payload = await response.json();
        currentCredits = Number.isFinite(Number(payload?.Credits)) ? Number(payload.Credits) : null;
      } catch (error) {
        creditCheckError = error.message;
      }
    }

    const [batches] = await connection.query(`
      SELECT id, status, sourceSegment, name, totalRecords, submittedRecords,
             processedRecords, validCount, invalidCount, riskyCount, unknownCount,
             JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.creditsBefore')) AS credits_before,
             JSON_LENGTH(JSON_EXTRACT(metadata, '$.submittedRows')) AS submitted_rows,
             JSON_LENGTH(JSON_EXTRACT(metadata, '$.providerResponse.email_batch')) AS response_rows,
             JSON_LENGTH(JSON_EXTRACT(metadata, '$.providerResponse.errors')) AS response_errors,
             submittedAt, completedAt, errorMessage
      FROM email_validation_batches
      WHERE provider = 'zerobounce'
      ORDER BY id DESC
    `);

    const [events] = await connection.query(`
      SELECT event.batchId, event.emailId, event.inputEmail, event.providerStatus,
             event.providerSubStatus, event.mappedStatus, event.sendEligibility,
             event.reasonCode, event.validatedAt,
             email.verificationStatus AS current_verification_status,
             email.sendEligibility AS current_send_eligibility,
             email.doNotSendReason AS current_reason,
             email.lastValidationSource AS current_source
      FROM email_validation_events event
      LEFT JOIN emails email ON email.id = event.emailId
      WHERE event.provider = 'zerobounce'
      ORDER BY event.id ASC
    `);

    const [eventSummary] = await connection.query(`
      SELECT providerStatus, providerSubStatus, mappedStatus, sendEligibility,
             reasonCode, COUNT(*) AS rows_count
      FROM email_validation_events
      WHERE provider = 'zerobounce'
      GROUP BY providerStatus, providerSubStatus, mappedStatus, sendEligibility, reasonCode
      ORDER BY rows_count DESC
    `);

    const [unresolved] = await connection.query(`
      SELECT COUNT(*) AS rows_count
      FROM email_validation_events
      WHERE provider = 'zerobounce'
        AND providerStatus = 'submission_reserved'
    `);

    const [duplicates] = await connection.query(`
      SELECT emailId, normalizedEmail, COUNT(*) AS rows_count
      FROM email_validation_events
      WHERE provider = 'zerobounce'
        AND batchId IS NOT NULL
      GROUP BY emailId, normalizedEmail
      HAVING COUNT(*) > 1
    `);

    const [mismatches] = await connection.query(`
      SELECT event.emailId, event.inputEmail, event.mappedStatus,
             event.sendEligibility AS event_eligibility,
             email.sendEligibility AS current_eligibility,
             email.lastValidationSource
      FROM email_validation_events event
      INNER JOIN emails email ON email.id = event.emailId
      WHERE event.provider = 'zerobounce'
        AND event.providerStatus <> 'submission_reserved'
        AND email.lastValidationSource = 'zerobounce'
        AND email.sendEligibility <> event.sendEligibility
    `);

    const [queueCounts] = await connection.query(`
      SELECT segment, COUNT(*) AS rows_count
      FROM (
        SELECT email.id, 'smtp_failed_internal' AS segment
        FROM emails email
        WHERE email.verificationStatus = 'invalid'
          AND email.doNotSendReason = 'invalid'
          AND email.hasValidSyntax = true
          AND email.hasValidDns = true
          AND email.hasValidSmtp = false
          AND (email.gmailCategory IS NULL OR email.gmailCategory NOT IN ('unsubscribe', 'abuse'))
          AND (email.lastValidationSource IS NULL OR email.lastValidationSource <> 'zerobounce')
          AND NOT EXISTS (
            SELECT 1 FROM email_validation_events event
            WHERE event.emailId = email.id AND event.provider = 'zerobounce'
          )
        UNION ALL
        SELECT email.id, 'typo_resolved' AS segment
        FROM emails email
        WHERE email.doNotSendReason = 'typo_accepted_external_validation_required'
          AND email.sendEligibility = 'review'
          AND email.typoResolvedEmail IS NOT NULL
          AND TRIM(email.typoResolvedEmail) <> ''
          AND (email.lastValidationSource IS NULL OR email.lastValidationSource <> 'zerobounce')
          AND NOT EXISTS (
            SELECT 1 FROM email_validation_events event
            WHERE event.emailId = email.id AND event.provider = 'zerobounce'
          )
        UNION ALL
        SELECT email.id, 'external_review' AS segment
        FROM emails email
        WHERE email.sendEligibility = 'review'
          AND email.doNotSendReason LIKE 'external_validation_%'
          AND (email.lastValidationSource IS NULL OR email.lastValidationSource <> 'zerobounce')
          AND NOT EXISTS (
            SELECT 1 FROM email_validation_events event
            WHERE event.emailId = email.id AND event.provider = 'zerobounce'
          )
      ) queue
      GROUP BY segment
      ORDER BY segment
    `);

    console.log(JSON.stringify({
      currentCredits,
      creditCheckError,
      batches,
      eventSummary,
      unresolvedReservations: Number(unresolved[0]?.rows_count || 0),
      duplicateSubmissions: duplicates,
      stateMismatches: mismatches,
      queueCounts,
      events,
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
