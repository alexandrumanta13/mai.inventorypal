import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGmailScanState1790000000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE IF NOT EXISTS gmail_scan_accounts (
      account VARCHAR(254) NOT NULL PRIMARY KEY,
      credentialKey CHAR(64) NOT NULL UNIQUE,
      manuallyPaused BOOLEAN NOT NULL DEFAULT TRUE,
      resumeAt BIGINT NOT NULL DEFAULT 0,
      listRequests BIGINT NOT NULL DEFAULT 0,
      metadataRequests BIGINT NOT NULL DEFAULT 0,
      fullRequests BIGINT NOT NULL DEFAULT 0,
      errors BIGINT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB`);
    await runner.query(`CREATE TABLE IF NOT EXISTS gmail_scan_checkpoints (
      account VARCHAR(254) NOT NULL,
      scanKey CHAR(64) NOT NULL,
      state LONGTEXT NOT NULL,
      PRIMARY KEY (account, scanKey)
    ) ENGINE=InnoDB`);
    await runner.query(`CREATE TABLE IF NOT EXISTS gmail_processed_messages (
      account VARCHAR(254) NOT NULL,
      messageId VARCHAR(64) NOT NULL,
      scanType VARCHAR(20) NOT NULL,
      processedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (account, messageId, scanType)
    ) ENGINE=InnoDB`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE gmail_scan_checkpoints');
    await runner.query('DROP TABLE gmail_processed_messages');
    await runner.query('DROP TABLE gmail_scan_accounts');
  }
}
