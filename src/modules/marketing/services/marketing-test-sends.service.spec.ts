import { ForbiddenException } from '@nestjs/common';
import { MarketingTemplateContentService } from './marketing-template-content.service';
import { MarketingTestSendsService } from './marketing-test-sends.service';

describe('MarketingTestSendsService', () => {
  const template = {
    id: 9,
    revision: 3,
    currentVersion: 1,
    subject: 'Salut, {{first_name}}',
    preheader: 'Preview',
    mjmlSource: `
      <mjml><mj-body><mj-section><mj-column>
        <mj-text>Salut, {{first_name}}</mj-text>
        <mj-text><a href="{{unsubscribe_url}}">Dezabonare</a></mj-text>
      </mj-column></mj-section></mj-body></mjml>
    `,
  };

  function setup() {
    let id = 0;
    const repository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => {
        if (!value.id) value.id = ++id;
        return value;
      }),
      find: jest.fn(),
    };
    const config = {
      get: jest.fn((key: string, fallback: string) => {
        if (key === 'NODE_ENV') return 'development';
        if (key === 'MARKETING_TEST_RECIPIENT_ALLOWLIST') return '';
        return fallback;
      }),
    };
    const templates = {
      findOne: jest.fn().mockResolvedValue(template),
      compile: jest.fn().mockResolvedValue({ html: '<html>Alex</html>', errors: [] }),
    };
    const provider = {
      send: jest.fn().mockResolvedValue({
        status: 'simulated',
        provider: 'noop',
        providerMessageId: 'noop-1',
        metadata: { delivered: false },
      }),
    };
    const service = new MarketingTestSendsService(
      repository as any,
      config as any,
      templates as any,
      new MarketingTemplateContentService(),
      provider,
    );

    return { service, repository, provider };
  }

  it('simulates a test only for the current user when development has no allowlist', async () => {
    const { service, provider } = setup();
    const result = await service.create(
      template.id,
      { recipient: 'admin@example.com' },
      'admin@example.com',
    );

    expect(result.status).toBe('simulated');
    expect(result.contentChecksum).toHaveLength(64);
    expect(provider.send).toHaveBeenCalledTimes(1);
  });

  it('audits and rejects a recipient outside the development fallback allowlist', async () => {
    const { service, repository, provider } = setup();

    await expect(service.create(
      template.id,
      { recipient: 'outside@example.com' },
      'admin@example.com',
    )).rejects.toThrow(ForbiddenException);
    expect(provider.send).not.toHaveBeenCalled();
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
      status: 'blocked',
      errorMessage: 'recipient_not_allowlisted',
    }));
  });
});
