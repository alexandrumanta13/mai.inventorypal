import { createHash } from 'crypto';
import {
  loadMailPalGmailMailboxes,
  mailboxCredentialKey,
  resolveMailPalGmailMailbox,
} from './gmail-mailbox-config';

describe('MailPal multi-mailbox Gmail config (OAuth + Domain-Wide Delegation)', () => {
  const env = {
    GMAIL_CLIENT_ID: 'client-id',
    GMAIL_CLIENT_SECRET: 'client-secret',
    GMAIL_REFRESH_TOKEN: 'legacy-d1-refresh-token',
    GMAIL_DWD_SERVICE_ACCOUNT: 'dwd@project.iam.gserviceaccount.com',
    GMAIL_DWD_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nTESTKEY\\n-----END PRIVATE KEY-----',
    GMAIL_DWD_KEY_ID: 'key-123',
    GMAIL_MAILBOXES_JSON: JSON.stringify([
      {
        email: 'office@fabricadeasternuturi.ro',
        domainId: 1,
        shopDomain: 'fabricadeasternuturi.ro',
        refreshToken: 'legacy-d1-refresh-token',
      },
      {
        email: 'office@fabrica-pucioasa.ro',
        domainId: 2,
        shopDomain: 'fabrica-pucioasa.ro',
        dwd: true,
        aliases: ['suport@fabrica-pucioasa.ro'],
      },
      {
        email: 'office@asternuturi-pucioasa.ro',
        domainId: 3,
        shopDomain: 'asternuturi-pucioasa.ro',
        dwd: true,
        aliases: ['suport@asternuturi-pucioasa.ro'],
      },
      {
        email: 'office@depozituldeasternuturi.ro',
        domainId: 5,
        shopDomain: 'depozituldeasternuturi.ro',
        dwd: true,
        aliases: ['suport@depozituldeasternuturi.ro'],
      },
    ]),
  };

  it('loads all 4 active store mailboxes with their store mapping and auth mode', () => {
    const mailboxes = loadMailPalGmailMailboxes(env);
    expect(mailboxes).toHaveLength(4);
    expect(mailboxes.map((m) => ({ email: m.email, domainId: m.domainId, dwd: m.dwd }))).toEqual([
      { email: 'office@fabricadeasternuturi.ro', domainId: 1, dwd: false },
      { email: 'office@fabrica-pucioasa.ro', domainId: 2, dwd: true },
      { email: 'office@asternuturi-pucioasa.ro', domainId: 3, dwd: true },
      { email: 'office@depozituldeasternuturi.ro', domainId: 5, dwd: true },
    ]);
  });

  it('resolves mailboxes by exact email or alias and preserves legacy OAuth credentialKey hash', () => {
    const d1 = resolveMailPalGmailMailbox('office@fabricadeasternuturi.ro', env)!;
    expect(mailboxCredentialKey(d1)).toBe(
      createHash('sha256').update('legacy-d1-refresh-token').digest('hex'),
    );

    const d3 = resolveMailPalGmailMailbox('SUPORT@asternuturi-pucioasa.ro', env)!;
    expect(d3.email).toBe('office@asternuturi-pucioasa.ro');
    expect(d3.shopDomain).toBe('asternuturi-pucioasa.ro');
    expect(d3.dwd).toBe(true);
  });
});
