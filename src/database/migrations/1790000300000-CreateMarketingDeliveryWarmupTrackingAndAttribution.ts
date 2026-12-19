import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingDeliveryWarmupTrackingAndAttribution1790000300000
  implements MigrationInterface
{
  name = 'CreateMarketingDeliveryWarmupTrackingAndAttribution1790000300000';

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

    if (!(await queryRunner.hasTable('marketing_domain_warmup_states'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_domain_warmup_states (
          domainId BIGINT NOT NULL,
          shopDomain VARCHAR(100) NOT NULL,
          warmupStage INT UNSIGNED NOT NULL DEFAULT 1,
          dailyCap INT UNSIGNED NOT NULL DEFAULT 500,
          maxUnengagedSharePercent INT UNSIGNED NOT NULL DEFAULT 20,
          sentTodayDate DATE NULL,
          sentTodayCount INT UNSIGNED NOT NULL DEFAULT 0,
          sentTodayUnengagedCount INT UNSIGNED NOT NULL DEFAULT 0,
          autoAdvanceEnabled TINYINT(1) NOT NULL DEFAULT 1,
          circuitTrippedAt TIMESTAMP NULL,
          circuitTrippedReason VARCHAR(255) NULL,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (domainId),
          UNIQUE KEY uq_marketing_domain_warmup_shop (shopDomain),
          CONSTRAINT fk_marketing_domain_warmup_domain
            FOREIGN KEY (domainId) REFERENCES domains(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      if (await queryRunner.hasTable('domains')) {
        await queryRunner.query(`
          INSERT IGNORE INTO marketing_domain_warmup_states (
            domainId, shopDomain, warmupStage, dailyCap, maxUnengagedSharePercent, autoAdvanceEnabled
          )
          SELECT id, LOWER(TRIM(domain_name)), 1, 500, 20, 1
          FROM domains
          WHERE is_active = 1
        `);
      }
    }

    if (await queryRunner.hasTable('marketing_campaigns')) {
      const colsToAdd: Array<[string, string]> = [
        ['scheduledAt', 'TIMESTAMP NULL'],
        ['scheduleTimezone', "VARCHAR(60) NOT NULL DEFAULT 'Europe/Bucharest'"],
        ['batchSize', 'INT UNSIGNED NOT NULL DEFAULT 250'],
        ['batchIntervalSeconds', 'INT UNSIGNED NOT NULL DEFAULT 60'],
        ['startedAt', 'TIMESTAMP NULL'],
        ['completedAt', 'TIMESTAMP NULL'],
        ['pausedReason', 'VARCHAR(255) NULL'],
        ['sentCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['deliveredCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['uniqueOpenCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['uniqueClickCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['hardBounceCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['softBounceCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['complaintCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
        ['unsubscribeCount', 'INT UNSIGNED NOT NULL DEFAULT 0'],
      ];

      for (const [colName, colDef] of colsToAdd) {
        if (!(await queryRunner.hasColumn('marketing_campaigns', colName))) {
          await queryRunner.query(
            `ALTER TABLE marketing_campaigns ADD COLUMN ${colName} ${colDef}`,
          );
        }
      }

      if (!(await this.hasIndex(queryRunner, 'marketing_campaigns', 'idx_marketing_campaigns_schedule'))) {
        await queryRunner.query(`
          ALTER TABLE marketing_campaigns
            ADD INDEX idx_marketing_campaigns_schedule (status, scheduledAt)
        `);
      }
    }

    if (
      (await queryRunner.hasTable('marketing_events'))
      && !(await this.hasIndex(queryRunner, 'marketing_events', 'idx_marketing_events_campaign_type_recipient'))
    ) {
      await queryRunner.query(`
        ALTER TABLE marketing_events
          ADD INDEX idx_marketing_events_campaign_type_recipient (campaignId, eventType, recipientId)
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      (await queryRunner.hasTable('marketing_events'))
      && (await this.hasIndex(queryRunner, 'marketing_events', 'idx_marketing_events_campaign_type_recipient'))
    ) {
      await queryRunner.query(
        'ALTER TABLE marketing_events DROP INDEX idx_marketing_events_campaign_type_recipient',
      );
    }

    if (await queryRunner.hasTable('marketing_campaigns')) {
      if (await this.hasIndex(queryRunner, 'marketing_campaigns', 'idx_marketing_campaigns_schedule')) {
        await queryRunner.query(
          'ALTER TABLE marketing_campaigns DROP INDEX idx_marketing_campaigns_schedule',
        );
      }
      const cols = [
        'unsubscribeCount',
        'complaintCount',
        'softBounceCount',
        'hardBounceCount',
        'uniqueClickCount',
        'uniqueOpenCount',
        'deliveredCount',
        'sentCount',
        'pausedReason',
        'completedAt',
        'startedAt',
        'batchIntervalSeconds',
        'batchSize',
        'scheduleTimezone',
        'scheduledAt',
      ];
      for (const col of cols) {
        if (await queryRunner.hasColumn('marketing_campaigns', col)) {
          await queryRunner.query(`ALTER TABLE marketing_campaigns DROP COLUMN ${col}`);
        }
      }
    }

    if (await queryRunner.hasTable('marketing_domain_warmup_states')) {
      await queryRunner.query('DROP TABLE marketing_domain_warmup_states');
    }
  }
}
