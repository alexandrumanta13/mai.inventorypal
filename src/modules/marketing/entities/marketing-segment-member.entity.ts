import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('marketing_segment_members')
@Index('idx_marketing_segment_members_email', ['emailId', 'segmentId'])
export class MarketingSegmentMember {
  @PrimaryColumn({ type: 'bigint' })
  segmentId: number;

  @PrimaryColumn({ type: 'bigint' })
  emailId: number;

  @Column({ type: 'varchar', length: 255 })
  emailAddress: string;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
