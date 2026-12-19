import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export const WARMUP_STAGE_CAPS: ReadonlyArray<number> = [
  500,
  1000,
  2500,
  5000,
  10000,
  25000,
];

@Entity('marketing_domain_warmup_states')
export class MarketingDomainWarmupState {
  @PrimaryColumn({ type: 'bigint' })
  domainId: number;

  @Column({ type: 'varchar', length: 100, unique: true })
  shopDomain: string;

  @Column({ type: 'int', unsigned: true, default: 1 })
  warmupStage: number;

  @Column({ type: 'int', unsigned: true, default: 500 })
  dailyCap: number;

  @Column({ type: 'int', unsigned: true, default: 20 })
  maxUnengagedSharePercent: number;

  @Column({ type: 'date', nullable: true })
  sentTodayDate: string | null;

  @Column({ type: 'int', unsigned: true, default: 0 })
  sentTodayCount: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  sentTodayUnengagedCount: number;

  @Column({ type: 'boolean', default: true })
  autoAdvanceEnabled: boolean;

  @Column({ type: 'timestamp', nullable: true })
  circuitTrippedAt: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  circuitTrippedReason: string | null;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
