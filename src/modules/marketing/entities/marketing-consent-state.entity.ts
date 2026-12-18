import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import {
  MarketingConsentLegalBasis,
  MarketingConsentSource,
  MarketingConsentState,
} from './marketing-consent-event.entity';

@Entity('marketing_consent_states')
@Index('idx_marketing_consent_states_state', ['state', 'updatedAt'])
@Index('idx_marketing_consent_states_source', ['source', 'updatedAt'])
@Index('idx_marketing_consent_states_shop', ['shopDomain', 'state', 'updatedAt'])
export class MarketingConsentCurrentState {
  @PrimaryColumn({ type: 'bigint' })
  emailId: number;

  @PrimaryColumn({ type: 'varchar', length: 100, default: 'global' })
  shopDomain: string;

  @Column({ type: 'bigint', nullable: true })
  domainId: number;

  @Column({ type: 'varchar', length: 255 })
  emailAddress: string;

  @Column({ type: 'varchar', length: 40, default: MarketingConsentState.UNKNOWN })
  state: MarketingConsentState;

  @Column({ type: 'varchar', length: 40, default: MarketingConsentLegalBasis.NONE })
  legalBasis: MarketingConsentLegalBasis;

  @Column({ type: 'varchar', length: 40 })
  source: MarketingConsentSource;

  @Column({ type: 'bigint', unique: true })
  lastEventId: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  policyVersion: string;

  @Column({ type: 'timestamp' })
  evidenceAt: Date;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}
