import {
  ABUSE_SIGNAL_PATTERNS,
  extractCustomerWrittenText,
  hasHardcoreProfanity,
  isExplicitStandaloneUnsubscribe,
  isOrderOrSupportNotUnsubscribe,
  isProductComplaintNotAbuse,
  isTrivialCleanReply,
  UNSUBSCRIBE_SIGNAL_PATTERNS,
} from './email-signal-classification';

describe('email-signal-classification (quote stripping + 3-tier policy)', () => {
  it('strips collapsed Romanian Gmail quote headers and store unsubscribe footers', () => {
    const raw =
      'mulțumesc vin., 20 nov. 2026, 15:26 depozituldeasternuturi <suport@depozituldeasternuturi.ro> a scris:\n' +
      'Comanda #7373 a fost anulată. Pentru dezabonare apasă Unsubscribe aici.';
    const clean = extractCustomerWrittenText(raw);
    expect(clean).toBe('mulțumesc');
    expect(isTrivialCleanReply(clean, 'Re: Comanda #7373 a fost anulată')).toBe(true);
    expect(isOrderOrSupportNotUnsubscribe('Re: Comanda #7373 a fost anulată', clean)).toBe(true);
  });

  it('strips HTML blockquotes, gmail_quote containers, and mobile signatures', () => {
    const html = `
      <div>Nu mai vreau</div>
      <div>Yahoo Mail: Căutare, organizare, reușită</div>
      <div class="gmail_quote">
        <div>mie., 15 iul. 2026, 18:18 depozituldeasternuturi a scris:</div>
        <blockquote>Dacă nu mai dorești oferte: <a href="https://x/u">Dezabonare</a></blockquote>
      </div>
    `;
    const clean = extractCustomerWrittenText(html);
    expect(clean).toBe('Nu mai vreau');
    expect(isOrderOrSupportNotUnsubscribe('Re: Comanda #1407 a fost confirmată', clean)).toBe(true);
  });

  it('never classifies order cancellations or product refusals as marketing unsubscribes', () => {
    expect(
      isOrderOrSupportNotUnsubscribe('Rugaminte', 'Imi pare rau.nu mai doresc lenjeria'),
    ).toBe(true);
    expect(
      isOrderOrSupportNotUnsubscribe('Re: Comanda #1407 a fost confirmată', 'Nu mai vreau'),
    ).toBe(true);
    expect(
      isOrderOrSupportNotUnsubscribe('Comanda 243100', 'Vreau sa anulez comanda, va rog'),
    ).toBe(true);
  });

  it('detects explicit Romanian/English marketing unsubscribes and hostile brand opt-outs (Tier 2)', () => {
    for (const [subj, body] of [
      ['Dezabonare', ''],
      ['Re: Oferta de Craciun', 'Va rog sa ma dezabonati de la newsletter'],
      ['Buna ziua', 'Scoateti-ma din lista de emailuri promotionale'],
      ['Stop', 'Nu mai trimiteti oferte si reclame pe mail'],
      ['Re: Poate merg bine împreună', 'Nu mai cumpăr în veci de la voi!'],
    ]) {
      expect(
        UNSUBSCRIBE_SIGNAL_PATTERNS.some((p) => p.test(`${subj}\n${body}`)) ||
          isExplicitStandaloneUnsubscribe(subj, body),
      ).toBe(true);
      expect(isOrderOrSupportNotUnsubscribe(subj, body)).toBe(false);
    }
  });

  it('keeps normal product quality complaints ("proastă calitate", "material prost") as clean (Tier 3), not abuse', () => {
    for (const complaint of [
      'Am primit. De proastă caliate',
      'Material foarte prost, vreau sa fac retur',
      'Am scris prost numarul de telefon la comanda',
      'S-a cusut prost cearsaf-ul',
    ]) {
      expect(ABUSE_SIGNAL_PATTERNS.some((p) => p.test(complaint))).toBe(false);
      expect(isProductComplaintNotAbuse(complaint)).toBe(true);
    }
  });

  it('flags hardcore profanity, direct insults, and fraud accusations as abuse (Tier 1)', () => {
    expect(hasHardcoreProfanity('Futu-ti mortii ma-tii de magazin')).toBe(true);
    expect(hasHardcoreProfanity('Sa va dau muie')).toBe(true);
    expect(ABUSE_SIGNAL_PATTERNS.some((p) => p.test('Sunteti niste tepari si escroci ordinari!'))).toBe(true);
    expect(ABUSE_SIGNAL_PATTERNS.some((p) => p.test('Doar înșelați oamenii, nesimțiților!'))).toBe(true);
    expect(isProductComplaintNotAbuse('Sunteti niste tepari si escroci ordinari!')).toBe(false);
  });
});
