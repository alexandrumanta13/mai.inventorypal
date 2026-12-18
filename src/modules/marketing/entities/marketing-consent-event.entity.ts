import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum MarketingConsentState {
  UNKNOWN = 'unknown',
  NOT_CONSENTED = 'not_consented',
  CONSENTED = 'consented',
  EXISTING_CUSTOMER_BASIS = 'existing_customer_basis',
  OBJECTED = 'objected',
  UNSUBSCRIBED = 'unsubscribed',
  LEGACY_UNVERIFIED = 'legacy_unverified',
}

export enum MarketingConsentAction {
  MARK_UNKNOWN = 'mark_unknown',
  CONSENT_NOT_GRANTED = 'consent_not_granted',
  CONSENT_GRANTED = 'consent_granted',
  EXISTING_CUSTOMER_BASIS_RECORDED = 'existing_customer_basis_recorded',
  OBJECTED = 'objected',
  UNSUBSCRIBED = 'unsubscribed',
  LEGACY_MARKED = 'legacy_marked',
}

export enum MarketingConsentSource {
  CHECKOUT = 'checkout',
  SIGNUP_FORM = 'signup_form',
  ACCOUNT = 'account',
  API = 'api',
  IMPORT = 'import',
  MANUAL = 'manual',
  MIGRATION = 'migration',
}

export enum MarketingConsentLegalBasis {
  NONE = 'none',
  CONSENT = 'consent',
  EXISTING_CUSTOMER = 'existing_customer',
  LEGACY_UNVERIFIED = 'legacy_unverified',
}

@Entity('marketing_consent_events')
@Index('idx_marketing_consent_events_email', ['emailId', 'occurredAt'])
@Index('idx_marketing_consent_events_address', ['emailAddress', 'occurredAt'])
@Index('idx_marketing_consent_events_state', ['resultingState', 'occurredAt'])
export class MarketingConsentEvent {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ type: 'bigint', nullable: true })
  emailId: number;

  @Column({ type: 'varchar', length: 255 })
  emailAddress: string;

  @Column({ type: 'bigint', nullable: true })
  customerId: number;

  @Column({ type: 'varchar', length: 40 })
  action: MarketingConsentAction;

  @Column({ type: 'varchar', length: 40 })
  resultingState: MarketingConsentState;

  @Column({ type: 'varchar', length: 40, default: MarketingConsentLegalBasis.NONE })
  legalBasis: MarketingConsentLegalBasis;

  @Column({ type: 'varchar', length: 40 })
  source: MarketingConsentSource;

  @Column({ type: 'varchar', length: 191 })
  sourceEventId: string;

  @Column({ type: 'char', length: 64, unique: true })
  idempotencyKey: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  shopDomain: string;

  @Column({ type: 'bigint', nullable: true })
  domainId: number;

  @Column({ type: 'varchar', length: 191, nullable: true })
  orderReference: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  policyVersion: string;

  @Column({ type: 'text', nullable: true })
  noticeText: string;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  userAgent: string;

  @Column({ type: 'timestamp' })
  occurredAt: Date;

  @Column({ type: 'json', nullable: true })
  metadata: Record<string, unknown>;

  @Column({ type: 'varchar', length: 255, nullable: true })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
