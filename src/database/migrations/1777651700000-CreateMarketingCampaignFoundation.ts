import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingCampaignFoundation1777651700000 implements MigrationInterface {
  name = 'CreateMarketingCampaignFoundation1777651700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('marketing_campaigns'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_campaigns (
          id BIGINT NOT NULL AUTO_INCREMENT,
          name VARCHAR(180) NOT NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'draft',
          templateId BIGINT NOT NULL,
          templateVersionId BIGINT NOT NULL,
          templateChecksum CHAR(64) NOT NULL,
          audienceFilter JSON NULL,
          snapshotAt TIMESTAMP NULL,
          snapshotCount INT UNSIGNED NOT NULL DEFAULT 0,
          snapshotExcludedCount INT UNSIGNED NOT NULL DEFAULT 0,
          dryRunAt TIMESTAMP NULL,
          dryRunEligibleCount INT UNSIGNED NOT NULL DEFAULT 0,
          dryRunSuppressedCount INT UNSIGNED NOT NULL DEFAULT 0,
          revision INT UNSIGNED NOT NULL DEFAULT 1,
          createdBy VARCHAR(255) NOT NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          INDEX idx_marketing_campaigns_status_updated (status, updatedAt),
          CONSTRAINT fk_marketing_campaigns_template
            FOREIGN KEY (templateId) REFERENCES marketing_templates(id),
          CONSTRAINT fk_marketing_campaigns_template_version
            FOREIGN KEY (templateVersionId) REFERENCES marketing_template_versions(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('marketing_campaign_recipients'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_campaign_recipients (
          id BIGINT NOT NULL AUTO_INCREMENT,
          campaignId BIGINT NOT NULL,
          emailId BIGINT NULL,
          recipientEmail VARCHAR(255) NOT NULL,
          customerId BIGINT NULL,
          emailDomain VARCHAR(100) NULL,
          acquisitionSource VARCHAR(100) NULL,
          verificationStatus VARCHAR(30) NOT NULL,
          qualityScore DECIMAL(5,2) NOT NULL DEFAULT 0,
          sendEligibilityAtSnapshot VARCHAR(30) NOT NULL,
          doNotSendReasonAtSnapshot VARCHAR(100) NULL,
          lastValidationSource VARCHAR(50) NULL,
          lastValidationAt TIMESTAMP NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'eligible',
          currentSuppressionReason VARCHAR(100) NULL,
          idempotencyKey CHAR(64) NOT NULL,
          snapshotAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_campaign_recipient_email (campaignId, emailId),
          UNIQUE KEY uq_marketing_campaign_recipient_idempotency (idempotencyKey),
          INDEX idx_marketing_campaign_recipients_status (campaignId, status),
          CONSTRAINT fk_marketing_campaign_recipients_campaign
            FOREIGN KEY (campaignId) REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
          CONSTRAINT fk_marketing_campaign_recipients_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('marketing_delivery_attempts'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_delivery_attempts (
          id BIGINT NOT NULL AUTO_INCREMENT,
          campaignId BIGINT NOT NULL,
          recipientId BIGINT NOT NULL,
          provider VARCHAR(50) NOT NULL DEFAULT 'noop',
          status VARCHAR(30) NOT NULL DEFAULT 'simulated',
          idempotencyKey CHAR(64) NOT NULL,
          suppressionReason VARCHAR(100) NULL,
          metadata JSON NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_delivery_attempt_idempotency (idempotencyKey),
          INDEX idx_marketing_delivery_attempts_campaign (campaignId, status),
          CONSTRAINT fk_marketing_delivery_attempts_campaign
            FOREIGN KEY (campaignId) REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
          CONSTRAINT fk_marketing_delivery_attempts_recipient
            FOREIGN KEY (recipientId) REFERENCES marketing_campaign_recipients(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_delivery_attempts')) {
      await queryRunner.query('DROP TABLE marketing_delivery_attempts');
    }
    if (await queryRunner.hasTable('marketing_campaign_recipients')) {
      await queryRunner.query('DROP TABLE marketing_campaign_recipients');
    }
    if (await queryRunner.hasTable('marketing_campaigns')) {
      await queryRunner.query('DROP TABLE marketing_campaigns');
    }
  }
}
