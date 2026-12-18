export interface MarketingPreparedMessage {
  recipientId: number;
  recipientEmail: string;
  mergeData: Record<string, string>;
  headers: Record<string, string>;
  tokenId: number;
  expiresAt: Date;
}

export interface MarketingProviderStatus {
  provider: string;
  mode: 'disabled' | 'sandbox' | 'production';
  sendEnabled: boolean;
  readyForSandbox: boolean;
  missingConfiguration: string[];
  region: string | null;
  fromEmail: string | null;
  configurationSet: string | null;
  snsTopics: number;
}

export interface MarketingDeliveryProvider {
  status(): MarketingProviderStatus;
  prepareRecipient(recipientId: number): Promise<MarketingPreparedMessage>;
  send(message: MarketingPreparedMessage): Promise<never>;
}

export const MARKETING_DELIVERY_PROVIDER = Symbol('MARKETING_DELIVERY_PROVIDER');
