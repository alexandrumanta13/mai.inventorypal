export const MARKETING_TEST_PROVIDER = Symbol('MARKETING_TEST_PROVIDER');

export interface MarketingTestProviderInput {
  recipient: string;
  subject: string;
  html: string;
  idempotencyKey: string;
}

export interface MarketingTestProviderResult {
  status: 'simulated' | 'sent';
  provider: string;
  providerMessageId: string;
  metadata?: Record<string, unknown>;
}

export interface MarketingTestProvider {
  send(input: MarketingTestProviderInput): Promise<MarketingTestProviderResult>;
}
