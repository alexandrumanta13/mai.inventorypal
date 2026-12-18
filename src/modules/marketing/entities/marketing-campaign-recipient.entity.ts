import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum MarketingCampaignRecipientStatus {
  ELIGIBLE = 'eligible',
  SUPPRESSED = 'suppressed',
  SIMULATED = 'simulated',
  QUEUED = 'queued',
  SENT = 'sent',
  DELIVERED = 'delivered',
  BOUNCED = 'bounced',
  COMPLAINED = 'complained',
  UNSUBSCRIBED = 'unsubscribed',
  FAILED = 'failed',
}

@Entity('marketing_campaign_recipients')
@Index('idx_marketing_campaign_recipients_status', ['campaignId', 'status'])
export class MarketingCampaignRecipient {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  campaignId: number;

  @Column({ type: 'bigint', nullable: true })
  emailId: number;

  @Column({ type: 'varchar', length: 255 })
  recipientEmail: string;

  @Column({ type: 'bigint', nullable: true })
  customerId: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  emailDomain: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  acquisitionSource: string;

  @Column({ type: 'varchar', length: 30 })
  verificationStatus: string;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 0 })
  qualityScore: number;

  @Column({ type: 'varchar', length: 30 })
  sendEligibilityAtSnapshot: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  doNotSendReasonAtSnapshot: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  lastValidationSource: string;

  @Column({ type: 'timestamp', nullable: true })
  lastValidationAt: Date;

  @Column({ type: 'varchar', length: 40, default: 'unknown' })
  marketingPermissionAtSnapshot: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  marketingPermissionSource: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  marketingPermissionBasis: string;

  @Column({ type: 'timestamp', nullable: true })
  marketingPermissionAt: Date;

  @Column({ type: 'varchar', length: 30, default: MarketingCampaignRecipientStatus.ELIGIBLE })
  status: MarketingCampaignRecipientStatus;

  @Column({ type: 'varchar', length: 100, nullable: true })
  currentSuppressionReason: string;

  @Column({ type: 'char', length: 64, unique: true })
  idempotencyKey: string;

  @Column({ type: 'timestamp' })
  snapshotAt: Date;
}
