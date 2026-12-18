import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingConsentCurrentState } from '../entities/marketing-consent-state.entity';
import {
  MarketingCustomerRecoveryEvent,
  MarketingCustomerRecoveryType,
  MarketingRecoveryAttributionStatus,
} from '../entities/marketing-customer-recovery-event.entity';

export interface RecordCustomerRecoveryInput {
  emailId: number;
  customerId: number;
  emailAddress: string;
  orderSourceIdentifier: string;
  orderReference?: string | number | null;
  shopDomain?: string | null;
  occurredAt?: Date | string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class MarketingCustomerRecoveryService {
  constructor(
    @InjectRepository(MarketingCustomerRecoveryEvent)
    private readonly recoveryRepository: Repository<MarketingCustomerRecoveryEvent>,
    @InjectRepository(MarketingConsentCurrentState)
    private readonly consentStateRepository: Repository<MarketingConsentCurrentState>,
  ) {}

  async recordOrderRecovery(input: RecordCustomerRecoveryInput) {
    const sourceIdentifier = input.orderSourceIdentifier.trim();
    const existing = await this.recoveryRepository.findOne({
      where: { orderSourceIdentifier: sourceIdentifier },
    });
    if (existing) return { event: existing, duplicate: true };

    const shopKey = input.shopDomain?.trim().toLowerCase() || 'global';
    const permission = await this.consentStateRepository.findOne({
      where: { emailId: input.emailId, shopDomain: shopKey },
    });
    try {
      const event = await this.recoveryRepository.save(this.recoveryRepository.create({
        emailId: input.emailId,
        customerId: input.customerId,
        emailAddress: input.emailAddress.trim().toLowerCase(),
        recoveryType: MarketingCustomerRecoveryType.LEGACY_EMAIL_BECAME_CUSTOMER,
        orderSourceIdentifier: sourceIdentifier,
        orderReference: input.orderReference === undefined || input.orderReference === null
          ? null
          : String(input.orderReference),
        shopDomain: input.shopDomain?.trim().toLowerCase() || null,
        permissionStateAtRecovery: permission?.state || MarketingConsentState.UNKNOWN,
        campaignId: null,
        campaignRecipientId: null,
        attributionStatus: MarketingRecoveryAttributionStatus.UNATTRIBUTED,
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
        metadata: input.metadata || null,
      }));
      return { event, duplicate: false };
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const event = await this.recoveryRepository.findOne({
          where: { orderSourceIdentifier: sourceIdentifier },
        });
        if (event) return { event, duplicate: true };
      }
      throw error;
    }
  }

  async list(options: {
    search?: string;
    shopDomain?: string;
    attributionStatus?: MarketingRecoveryAttributionStatus;
    page?: number;
    limit?: number;
  } = {}) {
    const safePage = Math.max(1, Number(options.page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(options.limit) || 50));
    const query = this.recoveryRepository.createQueryBuilder('recovery');
    const search = options.search?.trim().toLowerCase();
    if (search) {
      query.andWhere(
        '(recovery.emailAddress LIKE :search OR recovery.orderReference LIKE :search)',
        { search: `%${search}%` },
      );
    }
    if (options.shopDomain?.trim()) {
      query.andWhere('recovery.shopDomain = :shopDomain', {
        shopDomain: options.shopDomain.trim().toLowerCase(),
      });
    }
    if (options.attributionStatus) {
      query.andWhere('recovery.attributionStatus = :attributionStatus', {
        attributionStatus: options.attributionStatus,
      });
    }
    query.orderBy('recovery.occurredAt', 'DESC').addOrderBy('recovery.id', 'DESC');
    query.skip((safePage - 1) * safeLimit).take(safeLimit);
    const [rows, total] = await query.getManyAndCount();
    return { rows, total, page: safePage, limit: safeLimit };
  }

  async summary() {
    const [total, shopRows, attributionRows, recent] = await Promise.all([
      this.recoveryRepository.count(),
      this.recoveryRepository.createQueryBuilder('recovery')
        .select("COALESCE(recovery.shopDomain, 'unknown')", 'key')
        .addSelect('COUNT(*)', 'count')
        .groupBy("COALESCE(recovery.shopDomain, 'unknown')")
        .getRawMany(),
      this.recoveryRepository.createQueryBuilder('recovery')
        .select('recovery.attributionStatus', 'key')
        .addSelect('COUNT(*)', 'count')
        .groupBy('recovery.attributionStatus')
        .getRawMany(),
      this.recoveryRepository.createQueryBuilder('recovery')
        .select('COUNT(*)', 'count')
        .where('recovery.occurredAt >= UTC_TIMESTAMP() - INTERVAL 30 DAY')
        .getRawOne(),
    ]);
    return {
      total,
      last30Days: Number(recent?.count || 0),
      byShop: this.rowsToMap(shopRows),
      byAttribution: this.rowsToMap(attributionRows),
    };
  }

  private rowsToMap(rows: Array<{ key: string; count: string | number }>): Record<string, number> {
    return rows.reduce((result, row) => {
      result[row.key] = Number(row.count || 0);
      return result;
    }, {} as Record<string, number>);
  }

  private isDuplicateKey(error: unknown): boolean {
    return error instanceof QueryFailedError
      && (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY';
  }
}
