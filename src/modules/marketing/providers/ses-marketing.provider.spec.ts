import { ServiceUnavailableException } from '@nestjs/common';
import { SesMarketingProvider } from './ses-marketing.provider';

describe('SesMarketingProvider', () => {
  const recipients = { findOne: jest.fn() };
  const unsubscribe = { issue: jest.fn() };
  const config = { get: jest.fn() };
  let provider: SesMarketingProvider;

  beforeEach(() => {
    recipients.findOne.mockReset().mockResolvedValue({
      id: 7,
      recipientEmail: 'client@example.com',
    });
    unsubscribe.issue.mockReset().mockResolvedValue({
      tokenId: 9,
      expiresAt: new Date('2027-07-11T12:00:00.000Z'),
      unsubscribeUrl: 'https://app.example.com/unsubscribe/token',
      oneClickUrl: 'https://api.example.com/api/marketing/unsubscribe/token',
    });
    config.get.mockReset().mockImplementation((key: string) => ({
      AWS_SES_REGION: 'eu-central-1',
      AWS_SES_FROM_EMAIL: 'newsletter@example.com',
      AWS_SES_CONFIGURATION_SET: 'mailpal-marketing',
      AWS_SES_SNS_TOPIC_ARNS: 'arn:aws:sns:eu-central-1:123456789012:mailpal-events',
    })[key]);
    provider = new SesMarketingProvider(recipients as any, unsubscribe as any, config as any);
  });

  it('reports configuration readiness while keeping sending disabled', () => {
    expect(provider.status()).toEqual(expect.objectContaining({
      mode: 'disabled',
      sendEnabled: false,
      readyForSandbox: true,
    }));
  });

  it('prepares a footer URL and RFC 8058 headers for one recipient', async () => {
    const prepared = await provider.prepareRecipient(7);
    expect(prepared.mergeData.unsubscribe_url).toContain('/unsubscribe/token');
    expect(prepared.headers).toEqual({
      'List-Unsubscribe': '<https://api.example.com/api/marketing/unsubscribe/token>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('refuses every send attempt during the disabled phase', async () => {
    await expect(provider.send({} as any)).rejects.toThrow(ServiceUnavailableException);
  });
});
