import { MarketingTemplateContentService } from './marketing-template-content.service';

describe('MarketingTemplateContentService', () => {
  const service = new MarketingTemplateContentService();
  const validContent = {
    subject: 'Salut, {{first_name}}',
    preheader: 'Noutatile pregatite pentru tine',
    mjmlSource: `
      <mjml>
        <mj-body>
          <mj-section>
            <mj-column>
              <mj-text>Salut, {{first_name}}</mj-text>
              <mj-text><a href="{{unsubscribe_url}}">Dezabonare</a></mj-text>
            </mj-column>
          </mj-section>
        </mj-body>
      </mjml>
    `,
  };

  it('exposes a unique catalog containing the required unsubscribe token', () => {
    const catalog = service.catalog();
    const keys = catalog.map((tag) => tag.key);

    expect(new Set(keys).size).toBe(keys.length);
    expect(catalog).toContainEqual(
      expect.objectContaining({
        key: 'unsubscribe_url',
        token: '{{unsubscribe_url}}',
        required: true,
      }),
    );
  });

  it('accepts known tags and records the variables used by the template', () => {
    const result = service.validate(validContent);

    expect(result.valid).toBe(true);
    expect(result.errors).toBe(0);
    expect(result.usedTags).toEqual(['first_name', 'unsubscribe_url']);
    expect(service.schemaFor(validContent)).toEqual({
      first_name: {
        type: 'string',
        required: false,
        sample: 'Alex',
      },
      unsubscribe_url: {
        type: 'url',
        required: true,
        sample: 'https://inventorypal.ro/unsubscribe/preview-token',
      },
    });
  });

  it('blocks unknown tags and content without an unsubscribe link', () => {
    const result = service.validate({
      ...validContent,
      mjmlSource: '<mjml><mj-body><mj-text>{{mystery}}</mj-text></mj-body></mjml>',
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'unknown_merge_tag', token: '{{mystery}}' }),
        expect.objectContaining({
          code: 'unsubscribe_link_required',
          token: '{{unsubscribe_url}}',
        }),
      ]),
    );
  });

  it('renders known tags with catalog samples or explicit overrides', () => {
    expect(
      service.render('Salut, {{first_name}}. Comenzi: {{total_orders}}.', {
        first_name: 'Maria',
      }),
    ).toBe('Salut, Maria. Comenzi: 4.');
  });

  it('does not accept an unsubscribe token outside a content link', () => {
    const result = service.validate({
      subject: 'Opt out: {{unsubscribe_url}}',
      preheader: 'Preview',
      mjmlSource: '<mjml><mj-body><mj-text>{{unsubscribe_url}}</mj-text></mj-body></mjml>',
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'unsubscribe_link_required', field: 'content' }),
    );
  });

  it('reports an unknown tag against its actual field', () => {
    const result = service.validate({
      ...validContent,
      subject: 'Salut, {{unknown_subject_value}}',
    });

    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'unknown_merge_tag', field: 'subject' }),
    );
  });

  it('cleans up missing or generic "Client" first_name without leaving stray commas or spaces', () => {
    expect(
      service.render('{{first_name}}, 4 modele din bumbac finet în stoc', {
        first_name: '',
      }),
    ).toBe('4 modele din bumbac finet în stoc');

    expect(
      service.render('{{first_name}}, lenjerii noi pentru tine', {
        first_name: 'Client',
      }),
    ).toBe('Lenjerii noi pentru tine');

    expect(
      service.render('Salut, {{first_name}}! Am pregătit o ofertă.', {
        first_name: null,
      }),
    ).toBe('Salut! Am pregătit o ofertă.');

    expect(
      service.render('Bună {{first_name}}, vezi colecția', {
        first_name: '',
      }),
    ).toBe('Bună, vezi colecția');

    expect(
      service.render('<mj-text>{{first_name}}, am pregătit modele noi</mj-text>', {
        first_name: '',
      }),
    ).toBe('<mj-text>Am pregătit modele noi</mj-text>');
  });

  it('blocks unfinished [completează: ...] placeholders in subject, preheader, or content', () => {
    const result = service.validate({
      subject: '[completează: subiectul]',
      preheader: 'Valabil până la [completează: data]',
      mjmlSource: validContent.mjmlSource,
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'unfinished_placeholder', field: 'subject' }),
        expect.objectContaining({ code: 'unfinished_placeholder', field: 'preheader' }),
      ]),
    );
  });
});
