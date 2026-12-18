import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum MarketingCustomerRecoveryType {
  LEGACY_EMAIL_BECAME_CUSTOMER = 'legacy_email_became_customer',
}

export enum MarketingRecoveryAttributionStatus {
  UNATTRIBUTED = 'unattributed',
  CAMPAIGN_ATTRIBUTED = 'campaign_attributed',
}

@Entity('marketing_customer_recovery_events')
@Index('idx_marketing_customer_recovery_occurred', ['occurredAt'])
@Index('idx_marketing_customer_recovery_shop', ['shopDomain', 'occurredAt'])
@Index('idx_marketing_customer_recovery_email', ['emailId', 'occurredAt'])
@Index('idx_marketing_customer_recovery_attribution', ['attributionStatus', 'occurredAt'])
export class MarketingCustomerRecoveryEvent {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  emailId: number;

  @Column({ type: 'bigint' })
  customerId: number;

  @Column({ type: 'varchar', length: 255 })
  emailAddress: string;

  @Column({ type: 'varchar', length: 50, default: MarketingCustomerRecoveryType.LEGACY_EMAIL_BECAME_CUSTOMER })
  recoveryType: MarketingCustomerRecoveryType;

  @Column({ type: 'varchar', length: 191, unique: true })
  orderSourceIdentifier: string;

  @Column({ type: 'varchar', length: 191, nullable: true })
  orderReference: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  shopDomain: string;

  @Column({ type: 'varchar', length: 40, default: 'unknown' })
  permissionStateAtRecovery: string;

  @Column({ type: 'bigint', nullable: true })
  campaignId: number;

  @Column({ type: 'bigint', nullable: true })
  campaignRecipientId: number;

  @Column({ type: 'varchar', length: 40, default: MarketingRecoveryAttributionStatus.UNATTRIBUTED })
  attributionStatus: MarketingRecoveryAttributionStatus;

  @Column({ type: 'timestamp' })
  occurredAt: Date;

  @Column({ type: 'json', nullable: true })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
