import { createHash } from 'crypto';
import { readFileSync, statSync } from 'fs';
import { google } from 'googleapis';

export const DEFAULT_GMAIL_DWD_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.send',
];

export interface MailPalGmailMailboxConfig {
  email: string;
  domainId?: number;
  shopDomain?: string;
  dwd: boolean;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  serviceAccountEmail?: string;
  privateKey?: string;
  keyId?: string;
  scopes?: string[];
  aliases?: string[];
}

const dwdKeyCache = new Map<string, { mtimeMs: number; key: string }>();

function normalizeEmail(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function normalizePrivateKey(value: unknown): string {
  return String(value || '').replace(/\\n/g, '\n').trim();
}

function readPrivateKeyFile(filePath: string): string {
  const trimmed = String(filePath || '').trim();
  if (!trimmed) return '';
  try {
    const { mtimeMs } = statSync(trimmed);
    const cached = dwdKeyCache.get(trimmed);
    if (cached && cached.mtimeMs === mtimeMs) return cached.key;
    const raw = readFileSync(trimmed, 'utf8').trim();
    if (!raw) return '';
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      const key = normalizePrivateKey(parsed.private_key);
      if (key) dwdKeyCache.set(trimmed, { mtimeMs, key });
      return key;
    }
    dwdKeyCache.set(trimmed, { mtimeMs, key: raw });
    return raw;
  } catch {
    return '';
  }
}

export function loadMailPalGmailMailboxes(
  env: Record<string, string | undefined> = process.env,
): MailPalGmailMailboxConfig[] {
  const clientId = String(env.GMAIL_CLIENT_ID || '').trim();
  const clientSecret = String(env.GMAIL_CLIENT_SECRET || '').trim();
  const defaultServiceAccount = normalizeEmail(env.GMAIL_DWD_SERVICE_ACCOUNT);
  const defaultPrivateKey =
    normalizePrivateKey(env.GMAIL_DWD_PRIVATE_KEY)
    || readPrivateKeyFile(env.GMAIL_DWD_KEY_FILE || '');
  const defaultKeyId = String(env.GMAIL_DWD_KEY_ID || '').trim();
  const defaultScopes = String(env.GMAIL_DWD_SCOPES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const rawJson = String(env.GMAIL_MAILBOXES_JSON || '').trim();
  let parsedList: any[] = [];
  if (rawJson) {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) {
      throw new Error('GMAIL_MAILBOXES_JSON must be a JSON array');
    }
    parsedList = parsed;
  }

  const legacyRefreshToken = String(env.GMAIL_REFRESH_TOKEN || '').trim();
  const legacyEmail = normalizeEmail(env.GMAIL_ADDRESS || 'office@fabricadeasternuturi.ro');
  if (legacyRefreshToken && !parsedList.some((item) => normalizeEmail(item?.email) === legacyEmail)) {
    parsedList.unshift({
      email: legacyEmail,
      domainId: Number(env.GMAIL_DOMAIN_ID || 1) || 1,
      shopDomain: legacyEmail.split('@')[1] || 'fabricadeasternuturi.ro',
      refreshToken: legacyRefreshToken,
      dwd: false,
    });
  }

  const configs: MailPalGmailMailboxConfig[] = [];
  for (const item of parsedList) {
    const email = normalizeEmail(item?.email);
    if (!email || !email.includes('@')) continue;

    const dwd = item?.dwd === true;
    const serviceAccountEmail = normalizeEmail(item?.serviceAccountEmail || defaultServiceAccount);
    const privateKey =
      normalizePrivateKey(item?.privateKey)
      || (item?.keyFile ? readPrivateKeyFile(String(item.keyFile)) : '')
      || defaultPrivateKey;
    const keyId = String(item?.keyId || defaultKeyId).trim() || undefined;
    const itemClientId = String(item?.clientId || clientId).trim();
    const itemClientSecret = String(item?.clientSecret || clientSecret).trim();
    const refreshToken = String(item?.refreshToken || (email === legacyEmail ? legacyRefreshToken : '')).trim();
    const shopDomain = String(item?.shopDomain || email.split('@')[1] || '').trim().toLowerCase() || undefined;
    const domainId = Number(item?.domainId || 0) || undefined;
    const aliases: string[] | undefined = Array.isArray(item?.aliases)
      ? [...new Set<string>(item.aliases.map((a: unknown) => normalizeEmail(a)).filter((a: string) => Boolean(a) && a !== email))]
      : undefined;

    if (dwd) {
      if (!serviceAccountEmail || !privateKey) continue;
      configs.push({
        email,
        domainId,
        shopDomain,
        dwd: true,
        serviceAccountEmail,
        privateKey,
        keyId,
        scopes: defaultScopes.length ? defaultScopes : DEFAULT_GMAIL_DWD_SCOPES,
        aliases,
      });
    } else if (itemClientId && itemClientSecret && refreshToken) {
      configs.push({
        email,
        domainId,
        shopDomain,
        dwd: false,
        clientId: itemClientId,
        clientSecret: itemClientSecret,
        refreshToken,
        aliases,
      });
    }
  }

  return [...new Map(configs.map((cfg) => [cfg.email, cfg])).values()];
}

export function resolveMailPalGmailMailbox(
  account?: string | null,
  env: Record<string, string | undefined> = process.env,
): MailPalGmailMailboxConfig | null {
  const mailboxes = loadMailPalGmailMailboxes(env);
  if (!mailboxes.length) return null;
  const normalized = normalizeEmail(account);
  if (!normalized) return mailboxes[0];
  return (
    mailboxes.find((m) => m.email === normalized)
    || mailboxes.find((m) => m.aliases?.includes(normalized))
    || null
  );
}

export function mailboxCredentialKey(config: MailPalGmailMailboxConfig): string {
  // Preserve legacy SHA-256(refreshToken) key for OAuth mailboxes so existing gmail_scan_accounts rows match.
  if (!config.dwd && config.refreshToken) {
    return createHash('sha256').update(config.refreshToken).digest('hex');
  }
  return createHash('sha256')
    .update(`dwd:${config.serviceAccountEmail}:${config.email}`)
    .digest('hex');
}

export function createMailPalGmailAuth(config: MailPalGmailMailboxConfig): any {
  if (config.dwd) {
    return new google.auth.JWT({
      email: config.serviceAccountEmail,
      key: config.privateKey,
      keyId: config.keyId,
      subject: config.email,
      scopes: config.scopes?.length ? config.scopes : DEFAULT_GMAIL_DWD_SCOPES,
    });
  }
  const auth = new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    process.env.GMAIL_REDIRECT_URI || 'http://localhost:3001/api/gmail/oauth2callback',
  );
  auth.setCredentials({ refresh_token: config.refreshToken });
  return auth;
}
