import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum MarketingEventType {
  DELIVERY = 'delivery',
  OPEN = 'open',
  CLICK = 'click',
  BOUNCE = 'bounce',
  COMPLAINT = 'complaint',
  UNSUBSCRIBE = 'unsubscribe',
}

export enum MarketingBounceType {
  HARD = 'hard',
  SOFT = 'soft',
}

export enum MarketingEventProvider {
  INTERNAL = 'internal',
  SES = 'ses',
  SENDGRID = 'sendgrid',
  ELASTIC_EMAIL = 'elastic_email',
  MANUAL = 'manual',
}

@Entity('marketing_events')
@Index('idx_marketing_events_type_occurred', ['eventType', 'occurredAt'])
@Index('idx_marketing_events_campaign', ['campaignId', 'occurredAt'])
@Index('idx_marketing_events_recipient', ['recipientId', 'occurredAt'])
@Index('idx_marketing_events_email', ['emailId', 'occurredAt'])
export class MarketingEvent {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 50 })
  provider: MarketingEventProvider;

  @Column({ type: 'varchar', length: 255 })
  providerEventId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  providerMessageId: string;

  @Column({ type: 'varchar', length: 30 })
  eventType: MarketingEventType;

  @Column({ type: 'varchar', length: 60, nullable: true })
  eventSubtype: string;

  @Column({ type: 'bigint', nullable: true })
  campaignId: number;

  @Column({ type: 'bigint', nullable: true })
  recipientId: number;

  @Column({ type: 'bigint', nullable: true })
  deliveryAttemptId: number;

  @Column({ type: 'bigint', nullable: true })
  emailId: number;

  @Column({ type: 'varchar', length: 255 })
  recipientEmail: string;

  @Column({ type: 'timestamp' })
  occurredAt: Date;

  @Column({ type: 'varchar', length: 30, default: 'processed' })
  processingStatus: string;

  @Column({ type: 'boolean', default: false })
  suppressionApplied: boolean;

  @Column({ type: 'varchar', length: 100, nullable: true })
  suppressionReason: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  emailStatusBefore: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  eligibilityBefore: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reasonBefore: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  emailStatusAfter: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  eligibilityAfter: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reasonAfter: string;

  @Column({ type: 'json', nullable: true })
  rawPayload: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
