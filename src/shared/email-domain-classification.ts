export const PUBLIC_MAILBOX_DOMAINS_CORE_RO = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.ro',
  'ymail.com',
  'rocketmail.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'me.com',
  'protonmail.com',
  'proton.me',
] as const;

export const PUBLIC_MAILBOX_DOMAINS_OBSERVE = [
  'aol.com',
  'msn.com',
  'mac.com',
  'mail.com',
  'gmx.com',
  'gmx.net',
] as const;

/**
 * Complete B2C personal/consumer mailbox provider allowlist (Romania + EU diaspora).
 * Business, corporate, government, and institutional custom domains are excluded
 * from marketing campaigns and paid ZeroBounce validation.
 */
export const CONSUMER_MAILBOX_DOMAINS = [
  ...PUBLIC_MAILBOX_DOMAINS_CORE_RO,
  ...PUBLIC_MAILBOX_DOMAINS_OBSERVE,
  // Yahoo regional consumer mailboxes
  'yahoo.co.uk',
  'yahoo.it',
  'yahoo.fr',
  'yahoo.es',
  'yahoo.de',
  'yahoo.ca',
  'yahoo.com.au',
  'yahoo.co.nz',
  'yahoo.ie',
  'yahoo.com.sg',
  'yahoo.co.in',
  'yahoo.hu',
  'yahoo.com.br',
  'yahoo.gr',
  'yahoo.be',
  'yahoo.at',
  'yahoo.ch',
  'yahoo.se',
  'yahoo.dk',
  'yahoo.no',
  'yahoo.pl',
  'yahoo.pt',
  'yahoo.nl',
  'yahoo.co.jp',
  'yahoo.com.mx',
  'yahoo.com.ar',
  // Microsoft regional consumer mailboxes
  'hotmail.co.uk',
  'hotmail.it',
  'hotmail.fr',
  'hotmail.es',
  'hotmail.de',
  'hotmail.ro',
  'hotmail.ca',
  'hotmail.be',
  'hotmail.gr',
  'outlook.ro',
  'outlook.it',
  'outlook.fr',
  'outlook.es',
  'outlook.de',
  'outlook.co.uk',
  'live.it',
  'live.co.uk',
  'live.fr',
  'live.de',
  'live.ro',
  // Proton extra aliases
  'pm.me',
  'protonmail.ch',
  // European & diaspora consumer webmail / ISPs
  'email.com',
  'gmx.de',
  'gmx.at',
  'gmx.ch',
  'web.de',
  't-online.de',
  'freenet.de',
  'libero.it',
  'alice.it',
  'virgilio.it',
  'tin.it',
  'tiscali.it',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'laposte.net',
  'sfr.fr',
  'freemail.hu',
  'citromail.hu',
  'indamail.hu',
  'seznam.cz',
  'centrum.cz',
  'wp.pl',
  'o2.pl',
  'interia.pl',
  'onet.pl',
  'abv.bg',
  'mail.bg',
  'ukr.net',
  'mail.ru',
  'bk.ru',
  'inbox.ru',
  'list.ru',
  'yandex.ru',
  'yandex.com',
  'zoho.com',
  // Legacy Romanian personal consumer ISP mailboxes
  'rdslink.ro',
  'xnet.ro',
  'clicknet.ro',
  'upcmail.ro',
  'astral.ro',
  'k.ro',
  'home.ro',
  'go.ro',
  'email.ro',
  'personal.ro',
] as const;

const PUBLIC_MAILBOX_CORE_SET = new Set<string>(PUBLIC_MAILBOX_DOMAINS_CORE_RO);
const PUBLIC_MAILBOX_OBSERVE_SET = new Set<string>(PUBLIC_MAILBOX_DOMAINS_OBSERVE);
const CONSUMER_MAILBOX_SET = new Set<string>(CONSUMER_MAILBOX_DOMAINS);

const EXPLICIT_PROVIDER_DOMAIN_TYPOS: Record<string, string> = {
  'gmail.ro': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.xn': 'gmail.com',
  'gmail.co.com': 'gmail.com',
  'gmail.comcom': 'gmail.com',
  'gmail.mail': 'gmail.com',
  'gimeil.com': 'gmail.com',
  'gimel.com': 'gmail.com',
  'gimail.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gamail.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gail.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmailc.om': 'gmail.com',
  'yahoo.co': 'yahoo.com',
  'yahoo.om': 'yahoo.com',
  'yahoo.mail': 'yahoo.com',
  'yahoo.co.com': 'yahoo.com',
  'yahoo.comcom': 'yahoo.com',
  'yahoo.aecom': 'yahoo.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yhaoo.com': 'yahoo.com',
  'yanoo.com': 'yahoo.com',
  'icloud.ro': 'icloud.com',
  'icloud.co': 'icloud.com',
  'icloud.comcom': 'icloud.com',
  'ucloud.com': 'icloud.com',
  'iclod.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'hotmail.co': 'hotmail.com',
  'hotmail.comcom': 'hotmail.com',
  'outlook.co': 'outlook.com',
  'outlook.comcom': 'outlook.com',
};

export function normalizeEmailDomain(domain: string | null | undefined): string {
  return String(domain || '').trim().toLowerCase();
}

export function extractEmailDomain(email: string | null | undefined): string {
  const parts = String(email || '').trim().toLowerCase().split('@');
  return parts.length === 2 ? normalizeEmailDomain(parts[1]) : '';
}

export function isPublicMailboxDomain(
  domain: string | null | undefined,
  options: { includeObserve?: boolean } = {},
): boolean {
  const normalizedDomain = normalizeEmailDomain(domain);
  return (
    PUBLIC_MAILBOX_CORE_SET.has(normalizedDomain) ||
    (!!options.includeObserve && PUBLIC_MAILBOX_OBSERVE_SET.has(normalizedDomain))
  );
}

export function isConsumerMailboxDomain(domain: string | null | undefined): boolean {
  const normalizedDomain = normalizeEmailDomain(domain);
  if (!normalizedDomain) {
    return false;
  }
  return CONSUMER_MAILBOX_SET.has(normalizedDomain);
}

/**
 * Resolves known squatter / fat-finger provider domains that have live MX records
 * or non-3-letter typo TLDs (e.g. gmail.ro, gmail.co, gimeil.com, yahoo.co,
 * icloud.ro, ucloud.com, gmail.comi, yahoo.comn).
 */
export function resolveKnownProviderDomainTypo(domain: string | null | undefined): string | null {
  const normalizedDomain = normalizeEmailDomain(domain);
  if (!normalizedDomain || CONSUMER_MAILBOX_SET.has(normalizedDomain)) {
    return null;
  }

  if (EXPLICIT_PROVIDER_DOMAIN_TYPOS[normalizedDomain]) {
    return EXPLICIT_PROVIDER_DOMAIN_TYPOS[normalizedDomain];
  }

  const trailingCharMatch = normalizedDomain.match(
    /^(gmail|yahoo|icloud|hotmail|outlook|ymail|rocketmail|live)\.com[a-z0-9]$/,
  );
  if (trailingCharMatch) {
    return `${trailingCharMatch[1]}.com`;
  }

  return null;
}
