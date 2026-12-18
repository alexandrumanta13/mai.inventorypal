import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMarketingTemplates1777651400000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('marketing_templates'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_templates (
          id BIGINT NOT NULL AUTO_INCREMENT,
          name VARCHAR(180) NOT NULL,
          description VARCHAR(500) NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'draft',
          subject VARCHAR(255) NOT NULL DEFAULT '',
          preheader VARCHAR(255) NOT NULL DEFAULT '',
          builderProject JSON NULL,
          mjmlSource LONGTEXT NOT NULL,
          compiledHtml LONGTEXT NULL,
          plainText LONGTEXT NULL,
          variablesSchema JSON NULL,
          currentVersion INT UNSIGNED NOT NULL DEFAULT 0,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          INDEX idx_marketing_templates_status (status),
          INDEX idx_marketing_templates_updated_at (updatedAt)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('marketing_template_versions'))) {
      await queryRunner.query(`
        CREATE TABLE marketing_template_versions (
          id BIGINT NOT NULL AUTO_INCREMENT,
          templateId BIGINT NOT NULL,
          version INT UNSIGNED NOT NULL,
          subject VARCHAR(255) NOT NULL DEFAULT '',
          preheader VARCHAR(255) NOT NULL DEFAULT '',
          builderProject JSON NULL,
          mjmlSource LONGTEXT NOT NULL,
          compiledHtml LONGTEXT NOT NULL,
          plainText LONGTEXT NULL,
          variablesSchema JSON NULL,
          checksum CHAR(64) NOT NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_marketing_template_version (templateId, version),
          INDEX idx_marketing_template_versions_template (templateId),
          CONSTRAINT fk_marketing_template_versions_template
            FOREIGN KEY (templateId) REFERENCES marketing_templates(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('marketing_template_versions')) {
      await queryRunner.dropTable('marketing_template_versions');
    }
    if (await queryRunner.hasTable('marketing_templates')) {
      await queryRunner.dropTable('marketing_templates');
    }
  }
}
