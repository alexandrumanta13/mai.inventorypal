import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { IngestMarketingEventDto } from '../dto/ingest-marketing-event.dto';
import {
  MarketingBounceType,
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';
import { MarketingEventsService } from './marketing-events.service';
import { SnsEnvelope, SnsSignatureVerifierService } from './sns-signature-verifier.service';

@Injectable()
export class SesSnsWebhookService {
  constructor(
    private readonly signatureVerifier: SnsSignatureVerifierService,
    private readonly eventsService: MarketingEventsService,
  ) {}

  async handle(envelope: SnsEnvelope) {
    await this.signatureVerifier.verify(envelope);
    if (envelope.Type !== 'Notification') {
      return {
        verified: true,
        type: envelope.Type,
        requiresManualConfirmation: envelope.Type === 'SubscriptionConfirmation',
        processed: 0,
      };
    }

    let sesEvent: any;
    try {
      sesEvent = JSON.parse(envelope.Message);
    } catch {
      throw new BadRequestException('Amazon SNS Message does not contain valid SES JSON.');
    }
    const inputs = this.normalize(envelope, sesEvent);
    if (!inputs.length) {
      return { verified: true, type: 'Notification', ignored: true, processed: 0 };
    }
    const results = [];
    for (const input of inputs) results.push(await this.eventsService.ingest(input));
    return {
      verified: true,
      type: 'Notification',
      processed: results.length,
      duplicates: results.filter((result) => result.duplicate).length,
      eventIds: results.map((result) => result.event.id),
    };
  }

  private normalize(envelope: SnsEnvelope, event: any): IngestMarketingEventDto[] {
    const rawType = String(event.eventType || event.notificationType || '').toLowerCase();
    const mail = event.mail || {};
    const providerMessageId = String(mail.messageId || '').trim() || undefined;
    let eventType: MarketingEventType;
    let bounceType: MarketingBounceType | undefined;
    let eventSubtype: string | undefined;
    let occurredAt = envelope.Timestamp;
    let recipients: string[] = [];

    if (rawType === 'delivery') {
      eventType = MarketingEventType.DELIVERY;
      recipients = this.stringList(event.delivery?.recipients);
      occurredAt = event.delivery?.timestamp || occurredAt;
    } else if (rawType === 'bounce') {
      eventType = MarketingEventType.BOUNCE;
      bounceType = String(event.bounce?.bounceType || '').toLowerCase() === 'permanent'
        ? MarketingBounceType.HARD
        : MarketingBounceType.SOFT;
      eventSubtype = event.bounce?.bounceSubType || event.bounce?.bounceType || undefined;
      recipients = this.addressList(event.bounce?.bouncedRecipients);
      occurredAt = event.bounce?.timestamp || occurredAt;
    } else if (rawType === 'complaint') {
      eventType = MarketingEventType.COMPLAINT;
      eventSubtype = event.complaint?.complaintFeedbackType
        || event.complaint?.complaintSubType
        || undefined;
      const complained = this.addressList(event.complaint?.complainedRecipients);
      const destinations = this.stringList(mail.destination);
      recipients = complained.length === 1 ? complained : destinations.length === 1 ? destinations : [];
      if (!recipients.length) {
        throw new BadRequestException(
          'SES complaint recipient is ambiguous. Marketing sends must use one recipient and persist the SES message ID mapping.',
        );
      }
      occurredAt = event.complaint?.timestamp || occurredAt;
    } else if (rawType === 'deliverydelay') {
      eventType = MarketingEventType.BOUNCE;
      bounceType = MarketingBounceType.SOFT;
      eventSubtype = event.deliveryDelay?.delayType || 'delivery_delay';
      recipients = this.addressList(event.deliveryDelay?.delayedRecipients);
      occurredAt = event.deliveryDelay?.timestamp || occurredAt;
    } else {
      return [];
    }

    if (!recipients.length) recipients = this.stringList(mail.destination);
    return [...new Set(recipients.map((email) => email.trim().toLowerCase()).filter(Boolean))]
      .map((recipientEmail) => ({
        provider: MarketingEventProvider.SES,
        providerEventId: this.providerEventId(envelope.MessageId, rawType, recipientEmail),
        providerMessageId,
        eventType,
        bounceType,
        eventSubtype,
        recipientEmail,
        occurredAt,
        rawPayload: {
          sns: {
            messageId: envelope.MessageId,
            topicArn: envelope.TopicArn,
            timestamp: envelope.Timestamp,
          },
          ses: event,
        },
      }));
  }

  private providerEventId(messageId: string, eventType: string, email: string): string {
    const recipientHash = createHash('sha256').update(email).digest('hex').slice(0, 20);
    return `${messageId}:${eventType}:${recipientHash}`;
  }

  private addressList(value: any): string[] {
    if (!Array.isArray(value)) return [];
    return value.map((row) => String(row?.emailAddress || '').trim()).filter(Boolean);
  }

  private stringList(value: any): string[] {
    if (!Array.isArray(value)) return [];
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }
}
