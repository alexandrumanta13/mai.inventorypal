import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createVerify, KeyObject, X509Certificate } from 'crypto';

export interface SnsEnvelope {
  Type: 'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation';
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: '1' | '2';
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
}

@Injectable()
export class SnsSignatureVerifierService {
  private readonly certificateCache = new Map<string, { key: KeyObject; expiresAt: number }>();

  constructor(private readonly configService: ConfigService) {}

  async verify(envelope: SnsEnvelope): Promise<void> {
    this.validateEnvelope(envelope);
    this.validateTopic(envelope.TopicArn);
    const certUrl = this.validateCertificateUrl(envelope.SigningCertURL);
    const publicKey = await this.getTrustedCertificate(certUrl);
    const algorithm = envelope.SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1';
    const verifier = createVerify(algorithm);
    verifier.update(this.buildCanonicalMessage(envelope), 'utf8');
    verifier.end();
    if (!verifier.verify(publicKey, Buffer.from(envelope.Signature, 'base64'))) {
      throw new UnauthorizedException('Invalid Amazon SNS signature.');
    }
  }

  private validateEnvelope(envelope: SnsEnvelope): void {
    const required = [
      envelope?.Type,
      envelope?.MessageId,
      envelope?.TopicArn,
      envelope?.Message,
      envelope?.Timestamp,
      envelope?.SignatureVersion,
      envelope?.Signature,
      envelope?.SigningCertURL,
    ];
    if (required.some((value) => !value)) {
      throw new UnauthorizedException('Incomplete Amazon SNS envelope.');
    }
    if (!['Notification', 'SubscriptionConfirmation', 'UnsubscribeConfirmation'].includes(envelope.Type)) {
      throw new UnauthorizedException('Unsupported Amazon SNS message type.');
    }
    if (!['1', '2'].includes(envelope.SignatureVersion)) {
      throw new UnauthorizedException('Unsupported Amazon SNS signature version.');
    }
    if (!Number.isFinite(Date.parse(envelope.Timestamp))) {
      throw new UnauthorizedException('Invalid Amazon SNS timestamp.');
    }
  }

  private validateTopic(topicArn: string): void {
    const allowed = (this.configService.get<string>('AWS_SES_SNS_TOPIC_ARNS') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (!allowed.length || !allowed.includes(topicArn)) {
      throw new UnauthorizedException('Amazon SNS topic is not allowlisted.');
    }
  }

  private validateCertificateUrl(value: string): URL {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new UnauthorizedException('Invalid Amazon SNS certificate URL.');
    }
    const trustedHost = /^sns(?:\.[a-z0-9-]+)?\.amazonaws\.com(?:\.cn)?$/i.test(url.hostname);
    const trustedPath = /^\/SimpleNotificationService-[A-Za-z0-9_-]+\.pem$/.test(url.pathname);
    if (
      url.protocol !== 'https:'
      || !trustedHost
      || !trustedPath
      || (url.port && url.port !== '443')
      || url.username
      || url.password
      || url.search
      || url.hash
    ) {
      throw new UnauthorizedException('Untrusted Amazon SNS certificate URL.');
    }
    return url;
  }

  private async getTrustedCertificate(url: URL): Promise<KeyObject> {
    const cached = this.certificateCache.get(url.toString());
    if (cached && cached.expiresAt > Date.now()) return cached.key;
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new UnauthorizedException('Amazon SNS certificate could not be loaded.');
    const pem = await response.text();
    if (Buffer.byteLength(pem, 'utf8') > 64 * 1024) {
      throw new UnauthorizedException('Amazon SNS certificate is too large.');
    }
    let certificate: X509Certificate;
    try {
      certificate = new X509Certificate(pem);
    } catch {
      throw new UnauthorizedException('Invalid Amazon SNS certificate.');
    }
    const now = Date.now();
    if (Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) < now) {
      throw new UnauthorizedException('Amazon SNS certificate is expired or not yet valid.');
    }
    if (!/Amazon/i.test(certificate.issuer) && !/Amazon/i.test(certificate.subject)) {
      throw new UnauthorizedException('Unexpected Amazon SNS certificate issuer.');
    }
    const expiresAt = Math.min(Date.parse(certificate.validTo), now + 6 * 60 * 60 * 1000);
    this.certificateCache.set(url.toString(), { key: certificate.publicKey, expiresAt });
    return certificate.publicKey;
  }

  private buildCanonicalMessage(envelope: SnsEnvelope): string {
    const fields = envelope.Type === 'Notification'
      ? ['Message', 'MessageId', ...(envelope.Subject ? ['Subject'] : []), 'Timestamp', 'TopicArn', 'Type']
      : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
    return fields
      .map((field) => `${field}\n${String((envelope as unknown as Record<string, unknown>)[field] || '')}`)
      .join('\n');
  }
}
