import { UnauthorizedException } from '@nestjs/common';
import { createSign, generateKeyPairSync } from 'crypto';
import { SnsEnvelope, SnsSignatureVerifierService } from './sns-signature-verifier.service';

describe('SnsSignatureVerifierService', () => {
  const topicArn = 'arn:aws:sns:eu-central-1:123456789012:mailpal-events';
  const config = { get: jest.fn().mockReturnValue(topicArn) };
  let service: SnsSignatureVerifierService;
  let envelope: SnsEnvelope;
  let privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
  let publicKey: ReturnType<typeof generateKeyPairSync>['publicKey'];

  beforeEach(() => {
    service = new SnsSignatureVerifierService(config as any);
    ({ privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }));
    envelope = {
      Type: 'Notification',
      MessageId: 'message-1',
      TopicArn: topicArn,
      Message: JSON.stringify({ eventType: 'Delivery' }),
      Timestamp: '2026-07-11T12:00:00.000Z',
      SignatureVersion: '2',
      Signature: '',
      SigningCertURL: 'https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-test.pem',
    };
    jest.spyOn(service as any, 'getTrustedCertificate').mockResolvedValue(publicKey);
    const canonical = (service as any).buildCanonicalMessage(envelope);
    const signer = createSign('RSA-SHA256');
    signer.update(canonical, 'utf8');
    signer.end();
    envelope.Signature = signer.sign(privateKey).toString('base64');
  });

  it('accepts a valid version 2 signature from an allowlisted topic', async () => {
    await expect(service.verify(envelope)).resolves.toBeUndefined();
  });

  it('rejects a message changed after signing', async () => {
    envelope.Message = JSON.stringify({ eventType: 'Complaint' });
    await expect(service.verify(envelope)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a topic outside the exact allowlist', async () => {
    envelope.TopicArn = 'arn:aws:sns:eu-central-1:999999999999:attacker';
    await expect(service.verify(envelope)).rejects.toThrow('Amazon SNS topic is not allowlisted.');
  });

  it('rejects certificate URLs outside trusted SNS HTTPS hosts', async () => {
    envelope.SigningCertURL = 'https://example.com/SimpleNotificationService-test.pem';
    await expect(service.verify(envelope)).rejects.toThrow('Untrusted Amazon SNS certificate URL.');
  });
});
