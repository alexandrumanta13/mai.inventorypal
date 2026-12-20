import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type MarketingSegmentMatchMode = 'all' | 'any';
export type MarketingSegmentSourceType = 'rules' | 'manual_upload' | 'split';
export type MarketingSegmentOperator = 'eq' | 'in' | 'gte' | 'lte' | 'gt' | 'lt';

export type MarketingSegmentConditionField =
  | 'ordered_within_days'
  | 'not_ordered_within_days'
  | 'order_count'
  | 'total_spent'
  | 'average_order_value'
  | 'opened_within_days'
  | 'clicked_within_days'
  | 'not_opened_within_days'
  | 'acquisition_source'
  | 'email_domain'
  | 'city'
  | 'state'
  | 'quality_score'
  | 'marketing_permission'
  | 'send_eligibility';

export interface MarketingSegmentCondition {
  field: MarketingSegmentConditionField;
  operator?: MarketingSegmentOperator;
  value: number | string | string[];
}

@Entity('marketing_segments')
@Index('idx_marketing_segments_domain_updated', ['domainId', 'updatedAt'])
export class MarketingSegment {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 180 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  @Column({ type: 'bigint', nullable: true })
  domainId: number | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  shopDomain: string | null;

  @Column({ type: 'varchar', length: 10, default: 'all' })
  matchMode: MarketingSegmentMatchMode;

  @Column({ type: 'json', nullable: true })
  conditions: MarketingSegmentCondition[] | null;

  @Column({ type: 'varchar', length: 30, default: 'rules' })
  sourceType: MarketingSegmentSourceType;

  @Column({ type: 'varchar', length: 255, nullable: true })
  sourceLabel: string | null;

  @Column({ type: 'boolean', default: false })
  isLocked: boolean;

  @Column({ type: 'timestamp', nullable: true })
  lockedAt: Date | null;

  @Column({ type: 'int', unsigned: true, default: 0 })
  cachedCount: number;

  @Column({ type: 'timestamp', nullable: true })
  countedAt: Date | null;

  @Column({ type: 'boolean', default: false })
  isRiskyName: boolean;

  @Column({ type: 'varchar', length: 255 })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
