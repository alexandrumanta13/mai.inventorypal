import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingSegmentsAndSnapshotSummary1790000200000 implements MigrationInterface {
  name = 'CreateMarketingSegmentsAndSnapshotSummary1790000200000';

  private async hasIndex(queryRunner: QueryRunner, tableName: string, indexName: string): Promise<boolean> {
    const rows: Array<{ cnt: number | string }> = await queryRunner.query(
      `
        SELECT COUNT(*) AS cnt
        FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?
          AND INDEX_NAME = ?
      `,
      [tableName, indexName],
    );
    return Number(rows[0]?.cnt || 0) > 0;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('SET SESSION lock_wait_timeout = 5');

    if (!(await queryRunner.hasTable('marketing_segments'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_segments (
          id BIGINT NOT NULL AUTO_INCREMENT,
          name VARCHAR(180) NOT NULL,
          description VARCHAR(500) NULL,
          domainId BIGINT NULL,
          shopDomain VARCHAR(100) NULL,
          matchMode VARCHAR(10) NOT NULL DEFAULT 'all',
          conditions JSON NULL,
          sourceType VARCHAR(30) NOT NULL DEFAULT 'rules',
          sourceLabel VARCHAR(255) NULL,
          isLocked TINYINT(1) NOT NULL DEFAULT 0,
          lockedAt TIMESTAMP NULL,
          cachedCount INT UNSIGNED NOT NULL DEFAULT 0,
          isRiskyName TINYINT(1) NOT NULL DEFAULT 0,
          createdBy VARCHAR(255) NOT NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          INDEX idx_marketing_segments_domain_updated (domainId, updatedAt),
          CONSTRAINT fk_marketing_segments_domain
            FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('marketing_segment_members'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_segment_members (
          segmentId BIGINT NOT NULL,
          emailId BIGINT NOT NULL,
          emailAddress VARCHAR(255) NOT NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (segmentId, emailId),
          INDEX idx_marketing_segment_members_email (emailId, segmentId),
          CONSTRAINT fk_marketing_segment_members_segment
            FOREIGN KEY (segmentId) REFERENCES marketing_segments(id) ON DELETE CASCADE,
          CONSTRAINT fk_marketing_segment_members_email
            FOREIGN KEY (emailId) REFERENCES emails(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (await queryRunner.hasTable('marketing_campaigns')) {
      if (!(await queryRunner.hasColumn('marketing_campaigns', 'snapshotSummary'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_campaigns
            ADD COLUMN snapshotSummary JSON NULL AFTER snapshotExcludedCount
        `);
      }
      if (!(await queryRunner.hasColumn('marketing_campaigns', 'riskySegmentsConfirmedBy'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_campaigns
            ADD COLUMN riskySegmentsConfirmedBy VARCHAR(255) NULL AFTER snapshotSummary,
            ADD COLUMN riskySegmentsConfirmedAt TIMESTAMP NULL AFTER riskySegmentsConfirmedBy
        `);
      }
    }

    if (
      (await queryRunner.hasTable('customer_domains'))
      && !(await this.hasIndex(queryRunner, 'customer_domains', 'idx_customer_domains_domain_orders'))
    ) {
      await queryRunner.query(`
        ALTER TABLE customer_domains
          ADD INDEX idx_customer_domains_domain_orders (domain_id, last_order_date, order_count)
      `);
    }

    if (
      (await queryRunner.hasTable('customers'))
      && !(await this.hasIndex(queryRunner, 'customers', 'idx_customers_orders_recency'))
    ) {
      await queryRunner.query(`
        ALTER TABLE customers
          ADD INDEX idx_customers_orders_recency (last_order_date, total_orders)
      `);
    }

    if (
      (await queryRunner.hasTable('emails'))
      && !(await this.hasIndex(queryRunner, 'emails', 'idx_emails_customer_eligibility'))
    ) {
      await queryRunner.query(`
        ALTER TABLE emails
          ADD INDEX idx_emails_customer_eligibility (customer_id, sendEligibility)
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      (await queryRunner.hasTable('emails'))
      && (await this.hasIndex(queryRunner, 'emails', 'idx_emails_customer_eligibility'))
    ) {
      await queryRunner.query('ALTER TABLE emails DROP INDEX idx_emails_customer_eligibility');
    }

    if (
      (await queryRunner.hasTable('customers'))
      && (await this.hasIndex(queryRunner, 'customers', 'idx_customers_orders_recency'))
    ) {
      await queryRunner.query('ALTER TABLE customers DROP INDEX idx_customers_orders_recency');
    }

    if (
      (await queryRunner.hasTable('customer_domains'))
      && (await this.hasIndex(queryRunner, 'customer_domains', 'idx_customer_domains_domain_orders'))
    ) {
      await queryRunner.query('ALTER TABLE customer_domains DROP INDEX idx_customer_domains_domain_orders');
    }

    if (await queryRunner.hasTable('marketing_campaigns')) {
      if (await queryRunner.hasColumn('marketing_campaigns', 'riskySegmentsConfirmedBy')) {
        await queryRunner.query(`
          ALTER TABLE marketing_campaigns
            DROP COLUMN riskySegmentsConfirmedAt,
            DROP COLUMN riskySegmentsConfirmedBy
        `);
      }
      if (await queryRunner.hasColumn('marketing_campaigns', 'snapshotSummary')) {
        await queryRunner.query('ALTER TABLE marketing_campaigns DROP COLUMN snapshotSummary');
      }
    }

    if (await queryRunner.hasTable('marketing_segment_members')) {
      await queryRunner.query('DROP TABLE marketing_segment_members');
    }

    if (await queryRunner.hasTable('marketing_segments')) {
      await queryRunner.query('DROP TABLE marketing_segments');
    }
  }
}
