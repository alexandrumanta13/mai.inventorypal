import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingConsentWebhookReceipts1777652100000 implements MigrationInterface {
  name = 'CreateMarketingConsentWebhookReceipts1777652100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_consent_webhook_receipts')) return;
    await queryRunner.query(`
      CREATE TABLE marketing_consent_webhook_receipts (
        id BIGINT NOT NULL AUTO_INCREMENT,
        shopDomain VARCHAR(100) NOT NULL,
        nonce VARCHAR(128) NOT NULL,
        requestTimestamp BIGINT NOT NULL,
        payloadSha256 CHAR(64) NOT NULL,
        sourceEventId VARCHAR(191) NOT NULL,
        consentEventId BIGINT NULL,
        processingStatus VARCHAR(20) NOT NULL DEFAULT 'processing',
        processedAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_marketing_consent_webhook_nonce (shopDomain, nonce),
        INDEX idx_marketing_consent_webhook_created (createdAt),
        INDEX idx_marketing_consent_webhook_source (shopDomain, sourceEventId),
        CONSTRAINT fk_marketing_consent_webhook_event
          FOREIGN KEY (consentEventId) REFERENCES marketing_consent_events(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_consent_webhook_receipts')) {
      await queryRunner.query('DROP TABLE marketing_consent_webhook_receipts');
    }
  }
}
