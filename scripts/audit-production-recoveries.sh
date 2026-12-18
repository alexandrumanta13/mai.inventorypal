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
    const [status] = await connection.query(`
      SELECT status, reason, source, COUNT(*) AS rows_count
      FROM bounce_recovery_candidates
      GROUP BY status, reason, source
      ORDER BY status, reason, rows_count DESC
    `);
    const [pending] = await connection.query(`
      SELECT COUNT(*) AS total,
             SUM(customerId IS NULL) AS without_customer,
             SUM(emailId IS NULL) AS without_email,
             SUM(bouncedEmail = suggestedEmail) AS unchanged_suggestion
      FROM bounce_recovery_candidates
      WHERE status = 'pending'
    `);
    const [approved] = await connection.query(`
      SELECT COUNT(*) AS total,
             SUM(JSON_EXTRACT(metadata, '$.approvedEmailId') IS NOT NULL) AS with_approved_email,
             SUM(JSON_EXTRACT(metadata, '$.originalEmailAccepted') = true) AS original_accepted,
             SUM(JSON_EXTRACT(metadata, '$.externalValidationRequired') = true) AS external_required,
             SUM(JSON_EXTRACT(metadata, '$.validationQueued') = true) AS internal_validation_queued
      FROM bounce_recovery_candidates
      WHERE status = 'approved'
    `);
    const [ignored] = await connection.query(`
      SELECT COUNT(*) AS total,
             SUM(JSON_EXTRACT(metadata, '$.suppressedEmailId') IS NOT NULL) AS with_suppressed_email,
             SUM(e.sendEligibility = 'do_not_send') AS confirmed_do_not_send,
             SUM(e.id IS NULL) AS missing_email_row
      FROM bounce_recovery_candidates recovery
      LEFT JOIN emails e
        ON e.id = CAST(JSON_UNQUOTE(JSON_EXTRACT(recovery.metadata, '$.suppressedEmailId')) AS UNSIGNED)
      WHERE recovery.status = 'ignored'
    `);
    const [approvedEligibility] = await connection.query(`
      SELECT e.verificationStatus, e.sendEligibility, e.lastValidationSource,
             COUNT(*) AS rows_count
      FROM bounce_recovery_candidates recovery
      LEFT JOIN emails e
        ON e.id = CAST(JSON_UNQUOTE(JSON_EXTRACT(recovery.metadata, '$.approvedEmailId')) AS UNSIGNED)
      WHERE recovery.status = 'approved'
      GROUP BY e.verificationStatus, e.sendEligibility, e.lastValidationSource
      ORDER BY rows_count DESC
    `);
    const [ignoredOriginals] = await connection.query(`
      SELECT e.verificationStatus, e.sendEligibility, e.lastValidationSource,
             COUNT(*) AS rows_count
      FROM bounce_recovery_candidates recovery
      LEFT JOIN emails e ON e.id = recovery.emailId
      WHERE recovery.status = 'ignored'
      GROUP BY e.verificationStatus, e.sendEligibility, e.lastValidationSource
      ORDER BY rows_count DESC
    `);
    const [recent] = await connection.query(`
      SELECT id, status, reason, confidence, source, bouncedEmail, suggestedEmail,
             customerId, emailId, createdAt, resolvedAt
      FROM bounce_recovery_candidates
      ORDER BY updatedAt DESC
      LIMIT 20
    `);

    console.log(JSON.stringify({
      status,
      pending: pending[0],
      approved: approved[0],
      approvedEligibility,
      ignored: ignored[0],
      ignoredOriginals,
      recent,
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
