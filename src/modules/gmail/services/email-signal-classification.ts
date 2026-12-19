/**
 * Quote-stripping and 3-tier negative-signal classification helpers for Gmail & Support emails:
 * - Tier 1 ("abuse" -> global do_not_send): explicit profanity, direct personal insults, threats, or fraud accusations ("țepari/escroci/hoților").
 * - Tier 2 ("unsubscribe" -> per-store opt-out): explicit marketing opt-out OR hostile brand rejection ("nu mai cumpăr în veci de la voi").
 * - Tier 3 ("clean" -> keep eligible): normal customer service, order cancellations ("nu mai vreau [comanda]", "nu mai doresc lenjeria"), returns, or product quality complaints ("calitate proastă", "material prost").
 */

export const UNSUBSCRIBE_SIGNAL_PATTERNS: RegExp[] = [
  /\b(unsubscribe|opt[\s-]?out)\b/i,
  /\b(dezabon(?:are|at|ez|a[țt]i|eaz[aă])|dezabona[țt]i-?m[aă]|dezaboneaz[aă]-?m[aă])\b/i,
  /\b(scoate[țt]i-?m[aă]|șterge[țt]i-?m[aă]|stergeti-?ma)\s+(?:din\s+)?(?:list[aă]|baza\s+de\s+date|newsletter|abonare)/i,
  /\b(vreau\s+s[aă]\s+m[aă]\s+dezabonez|doresc\s+dezabonarea)\b/i,
  /\b(nu\s+mai\s+trimite[țt]?i(?:\s+(?:email|e-mail|mail|newsletter|ofert|reclam|mesaj|promot|spam))?)\b/i,
  /\b(nu\s+mai\s+(?:vreau|doresc)\s+(?:s[aă]\s+primesc\s+)?(?:email|e-mail|mail|newsletter|ofert|reclam|mesaj|promot|notific[aă]ri))\b/i,
  /\b(opre[șs]te|opriti|opri[țt]i)\s+(?:email|e-mail|mail|newsletter|ofert|reclam|mesajele|trimiterea)/i,
  /\b(stop\s+(?:sending|emails?|e-mails?|mail|newsletters?|promotions?|spam)|remove\s+me(?:\s+from)?|do\s+not\s+send(?:\s+me)?)\b/i,
  // Tier 2 hostile brand opt-out (without profanity) -> per-store unsubscribe so they do not report spam
  /\b(nu\s+mai\s+(?:cump[aă]r|comand)\s+(?:[îi]n\s+veci|niciodat[aă]|vreodat[aă])(?:\s+de\s+la\s+voi)?)\b/i,
  /\b(nu\s+mai\s+vreau\s+s[aă]\s+aud\s+de\s+voi)\b/i,
];

export const HARDCORE_PROFANITY_PATTERNS: RegExp[] = [
  /\b(fuck\s+you|fuck\s+off|motherfucker|go\s+fuck\s+yourself)\b/i,
  /\b(muie|mui[eă]|sugi\s+pul[aă]|suge[țt]i\s+pul[aă]|b[aă]ga-?mi-?a[șs]\s+pul[aă]|m[aă]\s+pi[șs]\s+pe\s+voi)\b/i,
  /\b(futu-?[țt]i|futu-?v[aă]|mor[țt]ii\s+(?:m[aă]-?tii|vo[șs]tri|t[aă]i)|pizda\s+m[aă]-?tii|du-?te-?n\s+(?:pul[aă]|pizd[aă]|mor[țt]ii))\b/i,
];

export const ABUSE_SIGNAL_PATTERNS: RegExp[] = [
  ...HARDCORE_PROFANITY_PATTERNS,
  /\b(fuck(?:ing|er|ers)?|shit|bullshit|asshole|bitch|bastard|cunt|dickhead)\b/i,
  /\b(pula|pul[aă]|pulii|pizd[aă]|pizdii|fut(?:ut|ai)?|c[aă]cat|labagi[uăi]|curv[aăe]|bulangi[uăi]|sloboz|coaie)\b/i,
  /\b(du-?te\s+dracu(?:lui)?|lua-?v-?ar\s+dracu)\b/i,
  // Direct personal insults & fraud accusations aimed at the business/staff (intentionally excludes bare "prost/proastă")
  /\b([țt]epar(?:i|ilor|u|ii)?|escroc(?:i|ilor|herie|ii)?|ho[țt](?:ii|ilor)|bandi[țt](?:i|ilor)|șarlatan(?:i|ilor)|sarlatan(?:i|ilor))\b/i,
  /\b(nenoroci[țt](?:i|ilor|ule)|nesim[țt]i[țt](?:i|ilor|ule|o)|idiot(?:i|ilor|ule)|cretin(?:i|ilor|ule)|imbecil(?:i|ilor|ule)|handicapat(?:i|ilor|ule)|gunoaie(?:lor)?|jeguri(?:lor)?|ordinar(?:i|ilor))\b/i,
  /\b(doar\s+[îi]n[șs]ela[țt]i\s+oamenii|[îi]n[șs]el[aă]torie\s+pe\s+fa[țt][aă])\b/i,
];

const MARKETING_CONTEXT_REGEX =
  /(?:^|[^a-zA-Z0-9ăâîșțĂÂÎȘȚ])(dezabon|unsubscrib|opt[\s-]?out|newsletter|e-?mail|mail(?:uri|ing)?|ofert[eă]|reclam[eă]|promo[țt]|spam|list[aă]|baza\s+de\s+date|notific[aă]r|abonat|cump[aă]r\s+[îi]n\s+veci|comand\s+niciodat[aă]|s[aă]\s+aud\s+de\s+voi)/i;

const ORDER_OR_SUPPORT_SUBJECT_REGEX =
  /\b(comand[aă]|order|#\d{3,}|\[SUP-\d+\]|awb|livrare|expediat|tranzit|confirma(?:t[aă]|re|ți)|anulat[aă]|retur|factur[aă])\b/i;

const ORDER_CANCELLATION_OR_PRODUCT_REGEX =
  /\b(anul(?:are|ez|a[țt]i)|renun[țt]|nu\s+mai\s+(?:vreau|doresc)|retur|ramburs|colet|comand[aă]|lenjeri[ea]|pern[aăe]|pilot[aăe]|cear[șs]af|hus[aăe]|prosop|prosoape|produs|livrare|curier|gls|adres[aă]|m[aă]rime|dimensiun[ei]|calitate)\b/i;

/**
 * Strip HTML markup, quoted reply history (Romanian & English Gmail/Yahoo/Outlook/Apple Mail),
 * and mobile mail client signatures so categorization only sees what the customer actually wrote.
 */
export function extractCustomerWrittenText(rawBody: string): string {
  if (!rawBody) return '';

  let text = String(rawBody);

  // 1. If HTML, drop quoted containers and style/script blocks before stripping tags
  if (/<(?:html|body|div|p|br|table|blockquote|style|span)\b/i.test(text)) {
    text = text
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, '\n')
      .replace(/<div[^>]*class=["'][^"']*(?:gmail_quote|yahoo_quoted|moz-cite-prefix|gmail_extra)[^"']*["'][\s\S]*$/i, '\n')
      .replace(/<div[^>]*id=["'](?:appendonsend|divRplyFwdMsg)["'][\s\S]*$/i, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }

  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // 2. Cut at standard multiline and inline quote headers (Romanian & English)
  const quoteBoundaryPatterns: RegExp[] = [
    /^\s*-{2,}\s*(?:original\s+message|mesaj\s+original|forwarded\s+message|mesaj\s+redirec[țt]ionat)\s*-{2,}/im,
    /^\s*_{4,}\s*$/m,
    /^\s*(?:on|în(?:\s+data\s+de)?|in(?:\s+data\s+de)?|pe(?:\s+data\s+de)?|la(?:\s+data\s+de)?)\s+.{5,180}?(?:wrote|a\s+scris)\s*:/im,
    // Collapsed Romanian/English Gmail & Yahoo date attribution (e.g. "vin., 20 nov. 2026, 15:26 ... a scris:")
    /\b(?:lun\.|mar\.|mie\.|joi\.?|vin\.|s[âa]m\.|dum\.|mon|tue|wed|thu|fri|sat|sun),?\s+\d{1,2}\s+[a-zăâîșț.]+\s+\d{4},?\s+\d{1,2}:\d{2}[\s\S]{0,180}?(?:a\s+scris|wrote)\s*:/i,
    /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}[\s\S]{0,160}?(?:a\s+scris|wrote)\s*:/i,
    /^\s*(?:from|de\s+la|expeditor)\s*:\s*.+\n\s*(?:sent|trimis|date|data|to|c[aă]tre|subject|subiect)\s*:/im,
  ];

  let cutIndex = text.length;
  for (const pattern of quoteBoundaryPatterns) {
    const match = pattern.exec(text);
    if (match && typeof match.index === 'number' && match.index < cutIndex) {
      cutIndex = match.index;
    }
  }
  text = text.slice(0, cutIndex);

  // 3. Remove `>` quoted lines and boilerplate mobile client signatures
  const cleanedLines = text
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      if (trimmed.startsWith('>')) return false;
      if (/^(?:sent\s+from\s+my\s+(?:iphone|ipad|galaxy|samsung|android)|trimis\s+de\s+pe\s+(?:iphone|ipad|telefon|samsung|android)|yahoo\s+mail\s*:|ob[țt]ine[țt]i\s+outlook\s+pentru|get\s+outlook\s+for)/i.test(trimmed)) {
        return false;
      }
      return true;
    });

  return cleanedLines.join('\n').replace(/[ \t]+/g, ' ').trim();
}

export function hasHardcoreProfanity(text: string): boolean {
  return HARDCORE_PROFANITY_PATTERNS.some((p) => p.test(text));
}

export function isExplicitStandaloneUnsubscribe(subject: string, cleanBody: string): boolean {
  const s = String(subject || '').trim();
  const b = String(cleanBody || '').trim();
  const exact = /^\s*(unsubscribe|dezabonare|dezaboneaz[aă]-?m[aă]|dezabona[țt]i-?m[aă])\s*[.!?]*\s*$/i;
  return exact.test(s) || exact.test(b);
}

/**
 * Guard against false-positive "unsubscribe" classifications on order cancellations,
 * product refusals ("Nu mai doresc lenjeria", "Nu mai vreau"), or polite replies ("Mulțumesc")
 * when no marketing/email/newsletter/opt-out context was mentioned by the customer.
 */
export function isOrderOrSupportNotUnsubscribe(subject: string, cleanBody: string): boolean {
  const combinedCustomerText = `${subject || ''}\n${cleanBody || ''}`;
  // Exclude store-generated order subject words when checking if customer mentioned marketing
  const customerOnlyHasMarketing = MARKETING_CONTEXT_REGEX.test(cleanBody || '') ||
    /(?:^|[^a-zA-Z0-9ăâîșțĂÂÎȘȚ])(dezabon|unsubscrib|opt[\s-]?out|spam)/i.test(subject || '');

  if (customerOnlyHasMarketing) {
    return false;
  }

  if (!cleanBody || cleanBody.length <= 2) {
    return true;
  }

  if (ORDER_CANCELLATION_OR_PRODUCT_REGEX.test(cleanBody)) {
    return true;
  }

  if (ORDER_OR_SUPPORT_SUBJECT_REGEX.test(subject || '')) {
    return true;
  }

  return !MARKETING_CONTEXT_REGEX.test(combinedCustomerText);
}

/**
 * Guard against false-positive "abuse" classifications on normal product quality complaints
 * (e.g. "De proastă calitate", "Material prost", "Este o cârpă") that contain no profanity,
 * personal insults, threats, or fraud accusations.
 */
export function isProductComplaintNotAbuse(cleanText: string): boolean {
  if (!cleanText) return true;
  if (ABUSE_SIGNAL_PATTERNS.some((p) => p.test(cleanText))) {
    return false;
  }
  // If no abuse/insult/fraud pattern matched and text is a short product complaint with "prost/proastă/calitate/cârpă/retur"
  if (
    /\b(proast[aă]|prost|calitate|caliate|c[âîa]rp[aă]|material|cusut|sp[aă]lat|decolorat|rupt|defect|retur)\b/i.test(
      cleanText,
    ) &&
    !/\b(amenin[țt]|poli[țt]i[ea]|anpc|instan[țt][aă]|judecat[aă]|blestem|mori|cr[aă]pi)\b/i.test(cleanText)
  ) {
    return true;
  }
  return false;
}

export function isTrivialCleanReply(cleanBody: string, subject: string): boolean {
  const b = String(cleanBody || '').trim();
  if (!b) return !/(?:^|[^a-zA-Z0-9ăâîșțĂÂÎȘȚ])(dezabon|unsubscrib)/i.test(subject || '');
  if (b.length > 60) return false;
  if (UNSUBSCRIBE_SIGNAL_PATTERNS.some((p) => p.test(b))) return false;
  if (ABUSE_SIGNAL_PATTERNS.some((p) => p.test(b))) return false;
  return /^(?:mul[țt]umesc(?:\s+frumos|\s+mult)?|mersi|ok|da|confirm(?:\s+comanda)?|perfect|super|am\s+[îi]n[țt]eles|bun[aă]\s+ziua)[.!?\s]*$/i.test(
    b,
  );
}
