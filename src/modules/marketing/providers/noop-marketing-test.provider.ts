import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  MarketingTestProvider,
  MarketingTestProviderInput,
  MarketingTestProviderResult,
} from './marketing-test-provider';

@Injectable()
export class NoopMarketingTestProvider implements MarketingTestProvider {
  async send(input: MarketingTestProviderInput): Promise<MarketingTestProviderResult> {
    const messageId = createHash('sha256')
      .update(input.idempotencyKey)
      .digest('hex')
      .slice(0, 32);

    return {
      status: 'simulated',
      provider: 'noop',
      providerMessageId: `noop-${messageId}`,
      metadata: { delivered: false },
    };
  }
}
