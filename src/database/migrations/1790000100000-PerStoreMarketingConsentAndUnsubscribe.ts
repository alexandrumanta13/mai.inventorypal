import { MigrationInterface, QueryRunner } from 'typeorm';

export class PerStoreMarketingConsentAndUnsubscribe1790000100000 implements MigrationInterface {
  name = 'PerStoreMarketingConsentAndUnsubscribe1790000100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('SET SESSION lock_wait_timeout = 5');

    // Backfill any missing customer_domains links from customers.primary_domain_id
    if (
      (await queryRunner.hasTable('customers'))
      && (await queryRunner.hasTable('customer_domains'))
      && (await queryRunner.hasTable('domains'))
    ) {
      await queryRunner.query(`
        INSERT IGNORE INTO customer_domains (
          customer_id, domain_id, woocommerce_customer_id,
          order_count, total_spent, first_order_date, last_order_date
        )
        SELECT
          c.id,
          c.primary_domain_id,
          c.woocommerce_customer_id,
          COALESCE(c.total_orders, 0),
          COALESCE(c.total_spent, 0),
          c.last_order_date,
          c.last_order_date
        FROM customers c
        INNER JOIN domains d ON d.id = c.primary_domain_id
        LEFT JOIN customer_domains cd
          ON cd.customer_id = c.id AND cd.domain_id = c.primary_domain_id
        WHERE c.primary_domain_id IS NOT NULL
          AND cd.id IS NULL
      `);
    }

    if (await queryRunner.hasTable('marketing_templates')) {
      if (!(await queryRunner.hasColumn('marketing_templates', 'domainId'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_templates
            ADD COLUMN domainId BIGINT NULL AFTER status,
            ADD INDEX idx_marketing_templates_domain (domainId),
            ADD CONSTRAINT fk_marketing_templates_domain
              FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE SET NULL
        `);
      }
    }

    if (await queryRunner.hasTable('marketing_campaigns')) {
      if (!(await queryRunner.hasColumn('marketing_campaigns', 'domainId'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_campaigns
            ADD COLUMN domainId BIGINT NULL AFTER status,
            ADD COLUMN shopDomain VARCHAR(100) NULL AFTER domainId,
            ADD INDEX idx_marketing_campaigns_domain (domainId),
            ADD CONSTRAINT fk_marketing_campaigns_domain
              FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE SET NULL
        `);
      }
    }

    if (await queryRunner.hasTable('marketing_unsubscribe_tokens')) {
      if (!(await queryRunner.hasColumn('marketing_unsubscribe_tokens', 'domainId'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_unsubscribe_tokens
            ADD COLUMN domainId BIGINT NULL AFTER emailId,
            ADD COLUMN shopDomain VARCHAR(100) NULL AFTER domainId,
            ADD INDEX idx_marketing_unsubscribe_shop (shopDomain, status),
            ADD CONSTRAINT fk_marketing_unsubscribe_domain
              FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE SET NULL
        `);
      }
    }

    if (await queryRunner.hasTable('marketing_consent_events')) {
      if (!(await queryRunner.hasColumn('marketing_consent_events', 'domainId'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_consent_events
            ADD COLUMN domainId BIGINT NULL AFTER shopDomain,
            ADD INDEX idx_marketing_consent_events_shop (shopDomain, occurredAt),
            ADD CONSTRAINT fk_marketing_consent_events_domain
              FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE SET NULL
        `);
      }
      await queryRunner.query(`
        UPDATE marketing_consent_events e
        INNER JOIN domains d ON LOWER(d.domain_name) = LOWER(e.shopDomain)
        SET e.domainId = d.id
        WHERE e.domainId IS NULL AND e.shopDomain IS NOT NULL
      `);
    }

    if (await queryRunner.hasTable('marketing_consent_states')) {
      await queryRunner.query(`
        UPDATE marketing_consent_states
        SET shopDomain = 'global'
        WHERE shopDomain IS NULL OR TRIM(shopDomain) = ''
      `);

      if (!(await queryRunner.hasColumn('marketing_consent_states', 'domainId'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_consent_states
            ADD COLUMN domainId BIGINT NULL AFTER shopDomain,
            ADD CONSTRAINT fk_marketing_consent_states_domain
              FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE SET NULL
        `);
      }

      await queryRunner.query(`
        UPDATE marketing_consent_states s
        INNER JOIN domains d ON LOWER(d.domain_name) = LOWER(s.shopDomain)
        SET s.domainId = d.id
        WHERE s.domainId IS NULL AND s.shopDomain <> 'global'
      `);

      const pkCols: Array<{ COLUMN_NAME: string }> = await queryRunner.query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'marketing_consent_states'
          AND CONSTRAINT_NAME = 'PRIMARY'
        ORDER BY ORDINAL_POSITION
      `);
      const hasShopInPk = pkCols.some((col) => col.COLUMN_NAME === 'shopDomain');

      if (!hasShopInPk) {
        const fkRows: Array<{ CONSTRAINT_NAME: string }> = await queryRunner.query(`
          SELECT CONSTRAINT_NAME
          FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = 'marketing_consent_states'
            AND CONSTRAINT_TYPE = 'FOREIGN KEY'
            AND CONSTRAINT_NAME = 'fk_marketing_consent_states_email'
        `);
        if (fkRows.length > 0) {
          await queryRunner.query(`
            ALTER TABLE marketing_consent_states
              DROP FOREIGN KEY fk_marketing_consent_states_email
          `);
        }

        await queryRunner.query(`
          ALTER TABLE marketing_consent_states
            MODIFY COLUMN shopDomain VARCHAR(100) NOT NULL DEFAULT 'global',
            DROP PRIMARY KEY,
            ADD PRIMARY KEY (emailId, shopDomain),
            ADD INDEX idx_marketing_consent_states_shop (shopDomain, state, updatedAt),
            ADD CONSTRAINT fk_marketing_consent_states_email
              FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE CASCADE
        `);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_consent_states')) {
      const pkCols: Array<{ COLUMN_NAME: string }> = await queryRunner.query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'marketing_consent_states'
          AND CONSTRAINT_NAME = 'PRIMARY'
      `);
      if (pkCols.some((col) => col.COLUMN_NAME === 'shopDomain')) {
        await queryRunner.query(`
          ALTER TABLE marketing_consent_states
            DROP FOREIGN KEY fk_marketing_consent_states_email,
            DROP INDEX idx_marketing_consent_states_shop,
            DROP PRIMARY KEY,
            MODIFY COLUMN shopDomain VARCHAR(100) NULL,
            ADD PRIMARY KEY (emailId),
            ADD CONSTRAINT fk_marketing_consent_states_email
              FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE CASCADE
        `);
      }
      if (await queryRunner.hasColumn('marketing_consent_states', 'domainId')) {
        await queryRunner.query(`
          ALTER TABLE marketing_consent_states
            DROP FOREIGN KEY fk_marketing_consent_states_domain,
            DROP COLUMN domainId
        `);
      }
    }

    if (
      (await queryRunner.hasTable('marketing_consent_events'))
      && (await queryRunner.hasColumn('marketing_consent_events', 'domainId'))
    ) {
      await queryRunner.query(`
        ALTER TABLE marketing_consent_events
          DROP FOREIGN KEY fk_marketing_consent_events_domain,
          DROP INDEX idx_marketing_consent_events_shop,
          DROP COLUMN domainId
      `);
    }

    if (
      (await queryRunner.hasTable('marketing_unsubscribe_tokens'))
      && (await queryRunner.hasColumn('marketing_unsubscribe_tokens', 'domainId'))
    ) {
      await queryRunner.query(`
        ALTER TABLE marketing_unsubscribe_tokens
          DROP FOREIGN KEY fk_marketing_unsubscribe_domain,
          DROP INDEX idx_marketing_unsubscribe_shop,
          DROP COLUMN shopDomain,
          DROP COLUMN domainId
      `);
    }

    if (
      (await queryRunner.hasTable('marketing_campaigns'))
      && (await queryRunner.hasColumn('marketing_campaigns', 'domainId'))
    ) {
      await queryRunner.query(`
        ALTER TABLE marketing_campaigns
          DROP FOREIGN KEY fk_marketing_campaigns_domain,
          DROP INDEX idx_marketing_campaigns_domain,
          DROP COLUMN shopDomain,
          DROP COLUMN domainId
      `);
    }

    if (
      (await queryRunner.hasTable('marketing_templates'))
      && (await queryRunner.hasColumn('marketing_templates', 'domainId'))
    ) {
      await queryRunner.query(`
        ALTER TABLE marketing_templates
          DROP FOREIGN KEY fk_marketing_templates_domain,
          DROP INDEX idx_marketing_templates_domain,
          DROP COLUMN domainId
      `);
    }
  }
}
