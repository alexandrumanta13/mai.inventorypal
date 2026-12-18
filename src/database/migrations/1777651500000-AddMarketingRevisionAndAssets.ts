import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMarketingRevisionAndAssets1777651500000 implements MigrationInterface {
  name = 'AddMarketingRevisionAndAssets1777651500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('marketing_templates', 'revision'))) {
      await queryRunner.query(`
        ALTER TABLE marketing_templates
        ADD revision INT UNSIGNED NOT NULL DEFAULT 1 AFTER currentVersion
      `);
    }

    if (!(await queryRunner.hasTable('marketing_assets'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_assets (
          id BIGINT NOT NULL AUTO_INCREMENT,
          name VARCHAR(180) NOT NULL,
          url VARCHAR(768) NOT NULL,
          altText VARCHAR(255) NOT NULL DEFAULT '',
          mimeType VARCHAR(100) NULL,
          width INT UNSIGNED NULL,
          height INT UNSIGNED NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'active',
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_assets_url (url),
          INDEX idx_marketing_assets_status_updated (status, updatedAt)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_assets')) {
      await queryRunner.query('DROP TABLE marketing_assets');
    }
    if (await queryRunner.hasColumn('marketing_templates', 'revision')) {
      await queryRunner.query('ALTER TABLE marketing_templates DROP COLUMN revision');
    }
  }
}
