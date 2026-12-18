import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { MarketingTemplate } from './marketing-template.entity';

export enum MarketingTestSendStatus {
  PENDING = 'pending',
  SIMULATED = 'simulated',
  SENT = 'sent',
  BLOCKED = 'blocked',
  FAILED = 'failed',
}

@Entity('marketing_test_sends')
@Index('idx_marketing_test_sends_template_created', ['templateId', 'createdAt'])
@Index('idx_marketing_test_sends_recipient_created', ['recipient', 'createdAt'])
export class MarketingTestSend {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  templateId: number;

  @ManyToOne(() => MarketingTemplate, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'templateId' })
  template: MarketingTemplate;

  @Column({ type: 'int', unsigned: true })
  templateRevision: number;

  @Column({ type: 'int', unsigned: true, nullable: true })
  templateVersion: number;

  @Column({ type: 'varchar', length: 255 })
  recipient: string;

  @Column({ type: 'varchar', length: 255 })
  requestedBy: string;

  @Column({ type: 'varchar', length: 50, default: 'noop' })
  provider: string;

  @Column({ type: 'varchar', length: 30, default: MarketingTestSendStatus.PENDING })
  status: MarketingTestSendStatus;

  @Column({ type: 'varchar', length: 255, default: '' })
  renderedSubject: string;

  @Column({ type: 'char', length: 64, nullable: true })
  contentChecksum: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  providerMessageId: string;

  @Column({ type: 'json', nullable: true })
  sampleData: Record<string, unknown>;

  @Column({ type: 'json', nullable: true })
  metadata: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  errorMessage: string;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
