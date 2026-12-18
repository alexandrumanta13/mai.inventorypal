import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingTestSends1777651600000 implements MigrationInterface {
  name = 'CreateMarketingTestSends1777651600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_test_sends')) return;

    await queryRunner.query(`
      CREATE TABLE marketing_test_sends (
        id BIGINT NOT NULL AUTO_INCREMENT,
        templateId BIGINT NOT NULL,
        templateRevision INT UNSIGNED NOT NULL,
        templateVersion INT UNSIGNED NULL,
        recipient VARCHAR(255) NOT NULL,
        requestedBy VARCHAR(255) NOT NULL,
        provider VARCHAR(50) NOT NULL DEFAULT 'noop',
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        renderedSubject VARCHAR(255) NOT NULL DEFAULT '',
        contentChecksum CHAR(64) NULL,
        providerMessageId VARCHAR(255) NULL,
        sampleData JSON NULL,
        metadata JSON NULL,
        errorMessage TEXT NULL,
        completedAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        INDEX idx_marketing_test_sends_template_created (templateId, createdAt),
        INDEX idx_marketing_test_sends_recipient_created (recipient, createdAt),
        CONSTRAINT fk_marketing_test_sends_template
          FOREIGN KEY (templateId) REFERENCES marketing_templates(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_test_sends')) {
      await queryRunner.query('DROP TABLE marketing_test_sends');
    }
  }
}
