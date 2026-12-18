import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum MarketingConsentWebhookStatus {
  PROCESSING = 'processing',
  ACCEPTED = 'accepted',
  DUPLICATE = 'duplicate',
  FAILED = 'failed',
}

@Entity('marketing_consent_webhook_receipts')
@Index('uq_marketing_consent_webhook_nonce', ['shopDomain', 'nonce'], { unique: true })
@Index('idx_marketing_consent_webhook_created', ['createdAt'])
@Index('idx_marketing_consent_webhook_source', ['shopDomain', 'sourceEventId'])
export class MarketingConsentWebhookReceipt {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 100 })
  shopDomain: string;

  @Column({ type: 'varchar', length: 128 })
  nonce: string;

  @Column({ type: 'bigint' })
  requestTimestamp: number;

  @Column({ type: 'char', length: 64 })
  payloadSha256: string;

  @Column({ type: 'varchar', length: 191 })
  sourceEventId: string;

  @Column({ type: 'bigint', nullable: true })
  consentEventId: number;

  @Column({ type: 'varchar', length: 20, default: MarketingConsentWebhookStatus.PROCESSING })
  processingStatus: MarketingConsentWebhookStatus;

  @Column({ type: 'timestamp', nullable: true })
  processedAt: Date;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
