import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum MarketingUnsubscribeTokenStatus {
  ACTIVE = 'active',
  USED = 'used',
  REVOKED = 'revoked',
}

@Entity('marketing_unsubscribe_tokens')
@Index('idx_marketing_unsubscribe_recipient', ['recipientId', 'status'])
@Index('idx_marketing_unsubscribe_email', ['emailId', 'status'])
@Index('idx_marketing_unsubscribe_shop', ['shopDomain', 'status'])
export class MarketingUnsubscribeToken {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'char', length: 64, unique: true })
  tokenHash: string;

  @Column({ type: 'bigint', nullable: true })
  campaignId: number;

  @Column({ type: 'bigint', nullable: true })
  recipientId: number;

  @Column({ type: 'bigint', nullable: true })
  emailId: number;

  @Column({ type: 'bigint', nullable: true })
  domainId: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  shopDomain: string;

  @Column({ type: 'varchar', length: 255 })
  recipientEmail: string;

  @Column({ type: 'varchar', length: 20, default: MarketingUnsubscribeTokenStatus.ACTIVE })
  status: MarketingUnsubscribeTokenStatus;

  @Column({ type: 'timestamp' })
  expiresAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  usedAt: Date;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
