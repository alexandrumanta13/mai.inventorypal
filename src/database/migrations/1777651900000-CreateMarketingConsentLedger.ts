import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class CreateMarketingConsentLedger1777651900000 implements MigrationInterface {
  name = 'CreateMarketingConsentLedger1777651900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('marketing_consent_events'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_consent_events (
          id BIGINT NOT NULL AUTO_INCREMENT,
          emailId BIGINT NULL,
          emailAddress VARCHAR(255) NOT NULL,
          customerId BIGINT NULL,
          action VARCHAR(40) NOT NULL,
          resultingState VARCHAR(40) NOT NULL,
          legalBasis VARCHAR(40) NOT NULL DEFAULT 'none',
          source VARCHAR(40) NOT NULL,
          sourceEventId VARCHAR(191) NOT NULL,
          idempotencyKey CHAR(64) NOT NULL,
          shopDomain VARCHAR(100) NULL,
          orderReference VARCHAR(191) NULL,
          policyVersion VARCHAR(100) NULL,
          noticeText TEXT NULL,
          ipAddress VARCHAR(45) NULL,
          userAgent VARCHAR(512) NULL,
          occurredAt TIMESTAMP NOT NULL,
          metadata JSON NULL,
          createdBy VARCHAR(255) NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_consent_event_idempotency (idempotencyKey),
          INDEX idx_marketing_consent_events_email (emailId, occurredAt),
          INDEX idx_marketing_consent_events_address (emailAddress, occurredAt),
          INDEX idx_marketing_consent_events_state (resultingState, occurredAt),
          CONSTRAINT fk_marketing_consent_events_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('marketing_consent_states'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_consent_states (
          emailId BIGINT NOT NULL,
          emailAddress VARCHAR(255) NOT NULL,
          state VARCHAR(40) NOT NULL DEFAULT 'unknown',
          legalBasis VARCHAR(40) NOT NULL DEFAULT 'none',
          source VARCHAR(40) NOT NULL,
          lastEventId BIGINT NOT NULL,
          shopDomain VARCHAR(100) NULL,
          policyVersion VARCHAR(100) NULL,
          evidenceAt TIMESTAMP NOT NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (emailId),
          UNIQUE KEY uq_marketing_consent_states_event (lastEventId),
          INDEX idx_marketing_consent_states_state (state, updatedAt),
          INDEX idx_marketing_consent_states_source (source, updatedAt),
          CONSTRAINT fk_marketing_consent_states_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE CASCADE,
          CONSTRAINT fk_marketing_consent_states_event
            FOREIGN KEY (lastEventId) REFERENCES marketing_consent_events(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (await queryRunner.hasTable('marketing_campaign_recipients')) {
      const table = await queryRunner.getTable('marketing_campaign_recipients');
      if (!table?.findColumnByName('marketingPermissionAtSnapshot')) {
        await queryRunner.addColumn('marketing_campaign_recipients', new TableColumn({
          name: 'marketingPermissionAtSnapshot',
          type: 'varchar',
          length: '40',
          default: "'unknown'",
        }));
      }
      if (!table?.findColumnByName('marketingPermissionSource')) {
        await queryRunner.addColumn('marketing_campaign_recipients', new TableColumn({
          name: 'marketingPermissionSource',
          type: 'varchar',
          length: '40',
          isNullable: true,
        }));
      }
      if (!table?.findColumnByName('marketingPermissionBasis')) {
        await queryRunner.addColumn('marketing_campaign_recipients', new TableColumn({
          name: 'marketingPermissionBasis',
          type: 'varchar',
          length: '40',
          isNullable: true,
        }));
      }
      if (!table?.findColumnByName('marketingPermissionAt')) {
        await queryRunner.addColumn('marketing_campaign_recipients', new TableColumn({
          name: 'marketingPermissionAt',
          type: 'timestamp',
          isNullable: true,
        }));
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_campaign_recipients')) {
      const table = await queryRunner.getTable('marketing_campaign_recipients');
      for (const column of [
        'marketingPermissionAt',
        'marketingPermissionBasis',
        'marketingPermissionSource',
        'marketingPermissionAtSnapshot',
      ]) {
        if (table?.findColumnByName(column)) {
          await queryRunner.dropColumn('marketing_campaign_recipients', column);
        }
      }
    }
    if (await queryRunner.hasTable('marketing_consent_states')) {
      await queryRunner.query('DROP TABLE marketing_consent_states');
    }
    if (await queryRunner.hasTable('marketing_consent_events')) {
      await queryRunner.query('DROP TABLE marketing_consent_events');
    }
  }
}
