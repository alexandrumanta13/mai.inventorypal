import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('marketing_delivery_attempts')
@Index('idx_marketing_delivery_attempts_campaign', ['campaignId', 'status'])
export class MarketingDeliveryAttempt {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  campaignId: number;

  @Column({ type: 'bigint' })
  recipientId: number;

  @Column({ type: 'varchar', length: 50, default: 'noop' })
  provider: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  providerMessageId: string;

  @Column({ type: 'varchar', length: 30, default: 'simulated' })
  status: string;

  @Column({ type: 'int', unsigned: true, default: 1 })
  attemptNumber: number;

  @Column({ type: 'char', length: 64, unique: true })
  idempotencyKey: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  suppressionReason: string;

  @Column({ type: 'json', nullable: true })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
