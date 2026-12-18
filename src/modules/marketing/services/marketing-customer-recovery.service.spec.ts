import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingCustomerRecoveryType, MarketingRecoveryAttributionStatus } from '../entities/marketing-customer-recovery-event.entity';
import { MarketingCustomerRecoveryService } from './marketing-customer-recovery.service';

describe('MarketingCustomerRecoveryService', () => {
  const recoveryRepository = {
    findOne: jest.fn(),
    create: jest.fn((value) => value),
    save: jest.fn(),
  } as any;
  const consentStateRepository = { findOne: jest.fn() } as any;
  const service = new MarketingCustomerRecoveryService(
    recoveryRepository,
    consentStateRepository,
  );

  beforeEach(() => jest.clearAllMocks());

  it('records a legacy email becoming a real customer without claiming campaign attribution', async () => {
    recoveryRepository.findOne.mockResolvedValue(null);
    recoveryRepository.save.mockImplementation((value) => Promise.resolve({ id: 1, ...value }));
    consentStateRepository.findOne.mockResolvedValue({ state: MarketingConsentState.LEGACY_UNVERIFIED });

    const result = await service.recordOrderRecovery({
      emailId: 10,
      customerId: 20,
      emailAddress: 'Client@Example.com',
      orderSourceIdentifier: 'supplikit_order_123',
      orderReference: 123,
      shopDomain: 'Shop.Example.com',
      occurredAt: '2026-07-12T10:00:00.000Z',
    });

    expect(result.duplicate).toBe(false);
    expect(result.event).toEqual(expect.objectContaining({
      emailAddress: 'client@example.com',
      recoveryType: MarketingCustomerRecoveryType.LEGACY_EMAIL_BECAME_CUSTOMER,
      permissionStateAtRecovery: MarketingConsentState.LEGACY_UNVERIFIED,
      attributionStatus: MarketingRecoveryAttributionStatus.UNATTRIBUTED,
      campaignId: null,
    }));
  });

  it('is idempotent per real order source', async () => {
    const existing = { id: 1, orderSourceIdentifier: 'supplikit_order_123' };
    recoveryRepository.findOne.mockResolvedValue(existing);

    const result = await service.recordOrderRecovery({
      emailId: 10,
      customerId: 20,
      emailAddress: 'client@example.com',
      orderSourceIdentifier: 'supplikit_order_123',
    });

    expect(result).toEqual({ event: existing, duplicate: true });
    expect(recoveryRepository.save).not.toHaveBeenCalled();
  });

  it('lists recovery history with normalized filters and stable pagination', async () => {
    const query = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[{ id: 1 }], 1]),
    };
    recoveryRepository.createQueryBuilder = jest.fn().mockReturnValue(query);

    const result = await service.list({
      search: ' Order-42 ',
      shopDomain: ' Shop.Example.com ',
      attributionStatus: MarketingRecoveryAttributionStatus.UNATTRIBUTED,
      page: 3,
      limit: 20,
    });

    expect(query.andWhere).toHaveBeenCalledWith(
      '(recovery.emailAddress LIKE :search OR recovery.orderReference LIKE :search)',
      { search: '%order-42%' },
    );
    expect(query.andWhere).toHaveBeenCalledWith('recovery.shopDomain = :shopDomain', {
      shopDomain: 'shop.example.com',
    });
    expect(query.skip).toHaveBeenCalledWith(40);
    expect(result).toEqual({ rows: [{ id: 1 }], total: 1, page: 3, limit: 20 });
  });
});
