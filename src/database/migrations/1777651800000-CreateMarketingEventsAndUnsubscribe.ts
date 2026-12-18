import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingEventsAndUnsubscribe1777651800000 implements MigrationInterface {
  name = 'CreateMarketingEventsAndUnsubscribe1777651800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('marketing_delivery_attempts', 'providerMessageId'))) {
      await queryRunner.query(`
        ALTER TABLE marketing_delivery_attempts
          ADD COLUMN providerMessageId VARCHAR(255) NULL AFTER provider,
          ADD COLUMN attemptNumber INT UNSIGNED NOT NULL DEFAULT 1 AFTER status,
          ADD COLUMN updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER createdAt,
          ADD UNIQUE KEY uq_marketing_delivery_provider_message (provider, providerMessageId)
      `);
    }

    if (!(await queryRunner.hasTable('marketing_events'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_events (
          id BIGINT NOT NULL AUTO_INCREMENT,
          provider VARCHAR(50) NOT NULL,
          providerEventId VARCHAR(255) NOT NULL,
          providerMessageId VARCHAR(255) NULL,
          eventType VARCHAR(30) NOT NULL,
          eventSubtype VARCHAR(60) NULL,
          campaignId BIGINT NULL,
          recipientId BIGINT NULL,
          deliveryAttemptId BIGINT NULL,
          emailId BIGINT NULL,
          recipientEmail VARCHAR(255) NOT NULL,
          occurredAt TIMESTAMP NOT NULL,
          processingStatus VARCHAR(30) NOT NULL DEFAULT 'processed',
          suppressionApplied TINYINT(1) NOT NULL DEFAULT 0,
          suppressionReason VARCHAR(100) NULL,
          emailStatusBefore VARCHAR(30) NULL,
          eligibilityBefore VARCHAR(30) NULL,
          reasonBefore VARCHAR(100) NULL,
          emailStatusAfter VARCHAR(30) NULL,
          eligibilityAfter VARCHAR(30) NULL,
          reasonAfter VARCHAR(100) NULL,
          rawPayload JSON NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_event_provider_event (provider, providerEventId),
          INDEX idx_marketing_events_type_occurred (eventType, occurredAt),
          INDEX idx_marketing_events_campaign (campaignId, occurredAt),
          INDEX idx_marketing_events_recipient (recipientId, occurredAt),
          INDEX idx_marketing_events_email (emailId, occurredAt),
          CONSTRAINT fk_marketing_events_campaign
            FOREIGN KEY (campaignId) REFERENCES marketing_campaigns(id) ON DELETE SET NULL,
          CONSTRAINT fk_marketing_events_recipient
            FOREIGN KEY (recipientId) REFERENCES marketing_campaign_recipients(id) ON DELETE SET NULL,
          CONSTRAINT fk_marketing_events_attempt
            FOREIGN KEY (deliveryAttemptId) REFERENCES marketing_delivery_attempts(id) ON DELETE SET NULL,
          CONSTRAINT fk_marketing_events_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('marketing_unsubscribe_tokens'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_unsubscribe_tokens (
          id BIGINT NOT NULL AUTO_INCREMENT,
          tokenHash CHAR(64) NOT NULL,
          campaignId BIGINT NULL,
          recipientId BIGINT NULL,
          emailId BIGINT NULL,
          recipientEmail VARCHAR(255) NOT NULL,
          status VARCHAR(20) NOT NULL DEFAULT 'active',
          expiresAt TIMESTAMP NOT NULL,
          usedAt TIMESTAMP NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_unsubscribe_token_hash (tokenHash),
          INDEX idx_marketing_unsubscribe_recipient (recipientId, status),
          INDEX idx_marketing_unsubscribe_email (emailId, status),
          CONSTRAINT fk_marketing_unsubscribe_campaign
            FOREIGN KEY (campaignId) REFERENCES marketing_campaigns(id) ON DELETE SET NULL,
          CONSTRAINT fk_marketing_unsubscribe_recipient
            FOREIGN KEY (recipientId) REFERENCES marketing_campaign_recipients(id) ON DELETE SET NULL,
          CONSTRAINT fk_marketing_unsubscribe_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_unsubscribe_tokens')) {
      await queryRunner.query('DROP TABLE marketing_unsubscribe_tokens');
    }
    if (await queryRunner.hasTable('marketing_events')) {
      await queryRunner.query('DROP TABLE marketing_events');
    }
    if (await queryRunner.hasColumn('marketing_delivery_attempts', 'providerMessageId')) {
      await queryRunner.query(`
        ALTER TABLE marketing_delivery_attempts
          DROP INDEX uq_marketing_delivery_provider_message,
          DROP COLUMN updatedAt,
          DROP COLUMN attemptNumber,
          DROP COLUMN providerMessageId
      `);
    }
  }
}
