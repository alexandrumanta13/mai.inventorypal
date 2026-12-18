import { BadRequestException } from '@nestjs/common';
import { MarketingBounceType, MarketingEventType } from '../entities/marketing-event.entity';
import { SesSnsWebhookService } from './ses-sns-webhook.service';
import { SnsEnvelope } from './sns-signature-verifier.service';

describe('SesSnsWebhookService', () => {
  const verifier = { verify: jest.fn() };
  const events = { ingest: jest.fn() };
  const service = new SesSnsWebhookService(verifier as any, events as any);

  const envelope = (message: any, type: SnsEnvelope['Type'] = 'Notification'): SnsEnvelope => ({
    Type: type,
    MessageId: 'sns-message-1',
    TopicArn: 'arn:aws:sns:eu-central-1:123456789012:mailpal-events',
    Message: JSON.stringify(message),
    Timestamp: '2026-07-11T12:00:00.000Z',
    SignatureVersion: '2',
    Signature: 'signature',
    SigningCertURL: 'https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-test.pem',
  });

  beforeEach(() => {
    verifier.verify.mockReset().mockResolvedValue(undefined);
    events.ingest.mockReset().mockResolvedValue({ duplicate: false, event: { id: 42 } });
  });

  it('maps permanent SES bounces to hard-bounce events', async () => {
    const result = await service.handle(envelope({
      eventType: 'Bounce',
      mail: { messageId: 'ses-message-1', destination: ['client@example.com'] },
      bounce: {
        bounceType: 'Permanent',
        bounceSubType: 'NoEmail',
        timestamp: '2026-07-11T12:01:00.000Z',
        bouncedRecipients: [{ emailAddress: 'client@example.com' }],
      },
    }));
    expect(result.processed).toBe(1);
    expect(events.ingest).toHaveBeenCalledWith(expect.objectContaining({
      eventType: MarketingEventType.BOUNCE,
      bounceType: MarketingBounceType.HARD,
      providerMessageId: 'ses-message-1',
      recipientEmail: 'client@example.com',
    }));
  });

  it('rejects complaints that cannot be tied to one recipient', async () => {
    await expect(service.handle(envelope({
      eventType: 'Complaint',
      mail: { messageId: 'ses-message-2', destination: ['a@example.com', 'b@example.com'] },
      complaint: { complainedRecipients: [] },
    }))).rejects.toThrow(BadRequestException);
    expect(events.ingest).not.toHaveBeenCalled();
  });

  it('verifies but never auto-confirms SNS subscriptions', async () => {
    const result = await service.handle(envelope('confirm', 'SubscriptionConfirmation'));
    expect(result.requiresManualConfirmation).toBe(true);
    expect(result.processed).toBe(0);
    expect(events.ingest).not.toHaveBeenCalled();
  });
});
