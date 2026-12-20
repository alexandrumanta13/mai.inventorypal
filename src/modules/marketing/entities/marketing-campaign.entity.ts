import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MarketingTemplate } from './marketing-template.entity';
import { MarketingTemplateVersion } from './marketing-template-version.entity';

export enum MarketingCampaignStatus {
  DRAFT = 'draft',
  READY = 'ready',
  SCHEDULED = 'scheduled',
  SENDING = 'sending',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

@Entity('marketing_campaigns')
@Index('idx_marketing_campaigns_status_updated', ['status', 'updatedAt'])
export class MarketingCampaign {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 180 })
  name: string;

  @Column({ type: 'varchar', length: 30, default: MarketingCampaignStatus.DRAFT })
  status: MarketingCampaignStatus;

  @Column({ type: 'bigint', nullable: true })
  domainId: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  shopDomain: string;

  @Column({ type: 'bigint' })
  templateId: number;

  @ManyToOne(() => MarketingTemplate)
  @JoinColumn({ name: 'templateId' })
  template: MarketingTemplate;

  @Column({ type: 'bigint' })
  templateVersionId: number;

  @ManyToOne(() => MarketingTemplateVersion)
  @JoinColumn({ name: 'templateVersionId' })
  templateVersion: MarketingTemplateVersion;

  @Column({ type: 'char', length: 64 })
  templateChecksum: string;

  @Column({ type: 'json', nullable: true })
  audienceFilter: Record<string, unknown>;

  @Column({ type: 'timestamp', nullable: true })
  snapshotAt: Date;

  @Column({ type: 'int', unsigned: true, default: 0 })
  snapshotCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  snapshotExcludedCount: number;

  @Column({ type: 'json', nullable: true })
  snapshotSummary: Record<string, unknown>;

  @Column({ type: 'varchar', length: 255, nullable: true })
  riskySegmentsConfirmedBy: string;

  @Column({ type: 'timestamp', nullable: true })
  riskySegmentsConfirmedAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  dryRunAt: Date;

  @Column({ type: 'int', unsigned: true, default: 0 })
  dryRunEligibleCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  dryRunSuppressedCount: number;

  @Column({ type: 'timestamp', nullable: true })
  scheduledAt: Date | null;

  @Column({ type: 'varchar', length: 60, default: 'Europe/Bucharest' })
  scheduleTimezone: string;

  @Column({ type: 'int', unsigned: true, default: 250 })
  batchSize: number;

  @Column({ type: 'int', unsigned: true, default: 60 })
  batchIntervalSeconds: number;

  @Column({ type: 'timestamp', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  pausedReason: string | null;

  @Column({ type: 'int', unsigned: true, default: 0 })
  sentCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  deliveredCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  uniqueOpenCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  uniqueClickCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  hardBounceCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  softBounceCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  complaintCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  unsubscribeCount: number;

  @Column({ type: 'boolean', default: false })
  isRehearsal: boolean;

  @Column({ type: 'int', unsigned: true, default: 0 })
  lastClickOrders: number;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: {
      to: (value?: number | null) => Number(value || 0),
      from: (value?: string | number | null) => Number(value || 0),
    },
  })
  lastClickRevenueRon: number;

  @Column({ type: 'int', unsigned: true, default: 1 })
  revision: number;

  @Column({ type: 'varchar', length: 255 })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
