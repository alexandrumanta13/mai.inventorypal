export interface MarketingPreparedMessage {
  recipientId: number;
  recipientEmail: string;
  fromEmail?: string;
  fromName?: string;
  replyToEmail?: string;
  subject?: string;
  html?: string;
  campaignId?: number;
  shopDomain?: string | null;
  mergeData: Record<string, string>;
  headers: Record<string, string>;
  tokenId: number;
  expiresAt: Date;
}

export interface MarketingStoreSenderIdentity {
  domainId: number;
  shopDomain: string;
  shopName: string;
  fromEmail: string;
  replyToEmail: string;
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
  hasIamCredentials?: boolean;
  storeIdentities?: MarketingStoreSenderIdentity[];
}

export interface MarketingSendResult {
  provider: 'ses';
  providerMessageId: string;
}

export interface MarketingDeliveryProvider {
  status(): MarketingProviderStatus;
  prepareRecipient(recipientId: number): Promise<MarketingPreparedMessage>;
  send(message: MarketingPreparedMessage): Promise<MarketingSendResult>;
}

export const MARKETING_DELIVERY_PROVIDER = Symbol('MARKETING_DELIVERY_PROVIDER');
