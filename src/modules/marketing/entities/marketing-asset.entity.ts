import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum MarketingAssetStatus {
  ACTIVE = 'active',
  ARCHIVED = 'archived',
}

@Entity('marketing_assets')
@Index('idx_marketing_assets_status_updated', ['status', 'updatedAt'])
export class MarketingAsset {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 180 })
  name: string;

  @Column({ type: 'varchar', length: 768, unique: true })
  url: string;

  @Column({ type: 'varchar', length: 255, default: '' })
  altText: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  mimeType: string;

  @Column({ type: 'int', unsigned: true, nullable: true })
  width: number;

  @Column({ type: 'int', unsigned: true, nullable: true })
  height: number;

  @Column({ type: 'varchar', length: 30, default: MarketingAssetStatus.ACTIVE })
  status: MarketingAssetStatus;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
