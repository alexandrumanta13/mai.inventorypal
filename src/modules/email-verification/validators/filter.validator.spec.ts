import { FilterValidator } from './filter.validator';

describe('FilterValidator typo detection', () => {
  let validator: FilterValidator;

  beforeEach(() => {
    validator = new FilterValidator();
  });

  it('suggests corrections for common provider domain typos', () => {
    expect(validator.validate('client@gamil.com')).toMatchObject({
      hasSuggestedCorrection: true,
      suggestedEmail: 'client@gmail.com',
    });

    expect(validator.validate('client@yahoo.con')).toMatchObject({
      hasSuggestedCorrection: true,
      suggestedEmail: 'client@yahoo.com',
    });

    expect(validator.validate('client@gmail.con')).toMatchObject({
      hasSuggestedCorrection: true,
      suggestedEmail: 'client@gmail.com',
    });
  });

  it('does not flag valid country-code domains as typo candidates', () => {
    expect(validator.validate('client@yahoo.it')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@hotmail.fr')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@proton.me')).toMatchObject({
      hasSuggestedCorrection: false,
    });
  });

  it('does not force arbitrary domains into common providers', () => {
    expect(validator.validate('client@jindouyun.cn')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@moldtelecom.md')).toMatchObject({
      hasSuggestedCorrection: false,
    });
  });

  it('does not flag legitimate alternate provider domains as typo candidates', () => {
    expect(validator.validate('client@ymail.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@me.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@email.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@onmail.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });
  });

  it('does not flag unrelated real domains as provider typos', () => {
    expect(validator.validate('client@foxmail.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@cov.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@my.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });

    expect(validator.validate('client@gma.com')).toMatchObject({
      hasSuggestedCorrection: false,
    });
  });

  it('suggests local-part corrections when customer name strongly matches', () => {
    expect(
      validator.suggestNameLocalPartCorrection('catalina.dmitru@gmail.com', {
        firstName: 'Catalina',
        lastName: 'Dumitru',
      }),
    ).toMatchObject({
      suggestedEmail: 'catalina.dumitru@gmail.com',
      confidence: 'high',
    });

    expect(
      validator.suggestNameLocalPartCorrection('catalinadmitru@gmail.com', {
        firstName: 'Catalina',
        lastName: 'Dumitru',
      }),
    ).toMatchObject({
      suggestedEmail: 'catalinadumitru@gmail.com',
    });
  });

  it('does not suggest local-part corrections for ambiguous customer names', () => {
    expect(
      validator.suggestNameLocalPartCorrection('catalina_frmusika@gmail.com', {
        firstName: 'Catalina',
        lastName: 'Dumitru',
      }),
    ).toBeNull();

    expect(
      validator.suggestNameLocalPartCorrection('frmusika@gmail.com', {
        firstName: 'Catalina',
        lastName: 'Dumitru',
      }),
    ).toBeNull();
  });

  it('blocks profane, fake, and spam-trap email addresses', () => {
    for (const bad of [
      'muie@muie.com',
      'savatraglamuie@yahoo.com',
      'savadau@lamuie.voua',
      'multa@muie.voua',
      'saimispugetipula@hotmail.com',
      'fututimortisorii@gmail.com',
      'stop.sending.spam@fuckyou.com',
      'pula.123@gmail.com',
      'nuam@gmail.com',
      'nuammail@yahoo.com',
      'faraemail@gmail.com',
      'spam@spam.com',
      'test@example.com',
      'test@test.ro',
      'test12@euplatesc.ro',
      'asdfgh@gmail.com',
    ]) {
      const res = validator.validate(bad);
      expect({ email: bad, isValid: res.isValid, blocked: res.isProfaneOrPlaceholder }).toEqual({
        email: bad,
        isValid: false,
        blocked: true,
      });
    }
  });

  it('never blocks legitimate Romanian customer names with lookalike syllable boundaries', () => {
    const realCustomers: Array<[string, { firstName: string; lastName: string }]> = [
      ['lupularisa@yahoo.com', { firstName: 'Larisa', lastName: 'Lupu' }],
      ['lupulatima@gmail.com', { firstName: 'Latima', lastName: 'Lupu' }],
      ['gruiasamuiel18@gmail.com', { firstName: 'Samuiel', lastName: 'Gruia' }],
      ['stoenicacatalineugen@yahoo.com', { firstName: 'Cătălin Eugen', lastName: 'Stoenică' }],
      ['ionicacatanoiu.06@gmail.com', { firstName: 'Ionică', lastName: 'Cătănoiu' }],
      ['pircacatalin551@gmail.com', { firstName: 'Cătălin', lastName: 'Pîrcă' }],
      ['monicacatrinoiu77@gmail.com', { firstName: 'Monica', lastName: 'Cătrinoiu' }],
    ];

    for (const [email, ctx] of realCustomers) {
      const res = validator.validate(email, ctx);
      expect({ email, isValid: res.isValid, blocked: res.isProfaneOrPlaceholder }).toEqual({
        email,
        isValid: true,
        blocked: false,
      });
    }
  });

  it('catches MX-active squatter/fat-finger provider domains, id.gle placeholders, and Romanian B2B role prefixes', () => {
    const typoCases: Array<[string, string]> = [
      ['ion@gmail.ro', 'ion@gmail.com'],
      ['maria@gmail.co', 'maria@gmail.com'],
      ['elena@gimeil.com', 'elena@gmail.com'],
      ['vasile@yahoo.co', 'vasile@yahoo.com'],
      ['ana@icloud.ro', 'ana@icloud.com'],
      ['dan@ucloud.com', 'dan@icloud.com'],
      ['alin@gmail.comi', 'alin@gmail.com'],
      ['radu@yahoo.comn', 'radu@yahoo.com'],
    ];
    for (const [bad, expected] of typoCases) {
      const res = validator.validate(bad);
      expect({ bad, suggested: res.suggestedEmail }).toEqual({ bad, suggested: expected });
    }

    expect(validator.validate('relay123@id.gle').isProfaneOrPlaceholder).toBe(true);
    expect(validator.validate('facturi@gmail.com').isRoleBased).toBe(true);
    expect(validator.validate('contabilitate@yahoo.com').isRoleBased).toBe(true);
  });
});
