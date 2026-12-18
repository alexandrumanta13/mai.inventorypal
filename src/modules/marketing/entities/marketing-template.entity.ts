import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MarketingTemplateVersion } from './marketing-template-version.entity';

export enum MarketingTemplateStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  ARCHIVED = 'archived',
}

@Entity('marketing_templates')
@Index('idx_marketing_templates_status', ['status'])
@Index('idx_marketing_templates_updated_at', ['updatedAt'])
export class MarketingTemplate {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 180 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string;

  @Column({ type: 'varchar', length: 30, default: MarketingTemplateStatus.DRAFT })
  status: MarketingTemplateStatus;

  @Column({ type: 'bigint', nullable: true })
  domainId: number;

  @Column({ type: 'varchar', length: 255, default: '' })
  subject: string;

  @Column({ type: 'varchar', length: 255, default: '' })
  preheader: string;

  @Column({ type: 'json', nullable: true })
  builderProject: Record<string, unknown>;

  @Column({ type: 'longtext' })
  mjmlSource: string;

  @Column({ type: 'longtext', nullable: true })
  compiledHtml: string;

  @Column({ type: 'longtext', nullable: true })
  plainText: string;

  @Column({ type: 'json', nullable: true })
  variablesSchema: Record<string, unknown>;

  @Column({ type: 'int', unsigned: true, default: 0 })
  currentVersion: number;

  @Column({ type: 'int', unsigned: true, default: 1 })
  revision: number;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;

  @OneToMany(() => MarketingTemplateVersion, (version) => version.template)
  versions: MarketingTemplateVersion[];
}
