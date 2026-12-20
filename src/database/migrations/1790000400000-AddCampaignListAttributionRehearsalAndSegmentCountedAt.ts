import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCampaignListAttributionRehearsalAndSegmentCountedAt1790000400000
  implements MigrationInterface
{
  name = 'AddCampaignListAttributionRehearsalAndSegmentCountedAt1790000400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE marketing_campaigns
        ADD COLUMN IF NOT EXISTS isRehearsal TINYINT(1) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS lastClickOrders INT UNSIGNED NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS lastClickRevenueRon DECIMAL(12, 2) NOT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      ALTER TABLE marketing_segments
        ADD COLUMN IF NOT EXISTS countedAt TIMESTAMP NULL DEFAULT NULL
    `);

    await queryRunner.query(`
      UPDATE marketing_segments
      SET countedAt = COALESCE(lockedAt, updatedAt, createdAt, UTC_TIMESTAMP())
      WHERE countedAt IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE marketing_segments
        DROP COLUMN IF EXISTS countedAt
    `);

    await queryRunner.query(`
      ALTER TABLE marketing_campaigns
        DROP COLUMN IF EXISTS lastClickRevenueRon,
        DROP COLUMN IF EXISTS lastClickOrders,
        DROP COLUMN IF EXISTS isRehearsal
    `);
  }
}
