import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingCustomerRecoveryHistory1777652000000 implements MigrationInterface {
  name = 'CreateMarketingCustomerRecoveryHistory1777652000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('marketing_customer_recovery_events'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_customer_recovery_events (
          id BIGINT NOT NULL AUTO_INCREMENT,
          emailId BIGINT NOT NULL,
          customerId BIGINT NOT NULL,
          emailAddress VARCHAR(255) NOT NULL,
          recoveryType VARCHAR(50) NOT NULL DEFAULT 'legacy_email_became_customer',
          orderSourceIdentifier VARCHAR(191) NOT NULL,
          orderReference VARCHAR(191) NULL,
          shopDomain VARCHAR(100) NULL,
          permissionStateAtRecovery VARCHAR(40) NOT NULL DEFAULT 'unknown',
          campaignId BIGINT NULL,
          campaignRecipientId BIGINT NULL,
          attributionStatus VARCHAR(40) NOT NULL DEFAULT 'unattributed',
          occurredAt TIMESTAMP NOT NULL,
          metadata JSON NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_customer_recovery_source (orderSourceIdentifier),
          INDEX idx_marketing_customer_recovery_occurred (occurredAt),
          INDEX idx_marketing_customer_recovery_shop (shopDomain, occurredAt),
          INDEX idx_marketing_customer_recovery_email (emailId, occurredAt),
          INDEX idx_marketing_customer_recovery_attribution (attributionStatus, occurredAt),
          CONSTRAINT fk_marketing_customer_recovery_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE CASCADE,
          CONSTRAINT fk_marketing_customer_recovery_customer
            FOREIGN KEY (customerId) REFERENCES customers(id) ON DELETE CASCADE,
          CONSTRAINT fk_marketing_customer_recovery_campaign
            FOREIGN KEY (campaignId) REFERENCES marketing_campaigns(id) ON DELETE SET NULL,
          CONSTRAINT fk_marketing_customer_recovery_recipient
            FOREIGN KEY (campaignRecipientId) REFERENCES marketing_campaign_recipients(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_customer_recovery_events')) {
      await queryRunner.query('DROP TABLE marketing_customer_recovery_events');
    }
  }
}
