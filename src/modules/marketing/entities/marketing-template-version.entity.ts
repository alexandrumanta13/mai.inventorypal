import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { MarketingTemplate } from './marketing-template.entity';

@Entity('marketing_template_versions')
@Unique('uq_marketing_template_version', ['templateId', 'version'])
@Index('idx_marketing_template_versions_template', ['templateId'])
export class MarketingTemplateVersion {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  templateId: number;

  @ManyToOne(() => MarketingTemplate, (template) => template.versions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'templateId' })
  template: MarketingTemplate;

  @Column({ type: 'int', unsigned: true })
  version: number;

  @Column({ type: 'varchar', length: 255, default: '' })
  subject: string;

  @Column({ type: 'varchar', length: 255, default: '' })
  preheader: string;

  @Column({ type: 'json', nullable: true })
  builderProject: Record<string, unknown>;

  @Column({ type: 'longtext' })
  mjmlSource: string;

  @Column({ type: 'longtext' })
  compiledHtml: string;

  @Column({ type: 'longtext', nullable: true })
  plainText: string;

  @Column({ type: 'json', nullable: true })
  variablesSchema: Record<string, unknown>;

  @Column({ type: 'char', length: 64 })
  checksum: string;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
