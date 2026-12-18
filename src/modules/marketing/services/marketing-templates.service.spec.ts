import { BadRequestException, ConflictException } from '@nestjs/common';
import { MarketingTemplateContentService } from './marketing-template-content.service';
import { MarketingTemplatesService } from './marketing-templates.service';

describe('MarketingTemplatesService', () => {
  const service = new MarketingTemplatesService(
    null,
    null,
    null,
    new MarketingTemplateContentService(),
  );

  it('compiles valid MJML into an HTML document', async () => {
    const result = await service.compile(`
      <mjml>
        <mj-body>
          <mj-section>
            <mj-column><mj-text>Hello</mj-text></mj-column>
          </mj-section>
        </mj-body>
      </mjml>
    `);

    expect(result.html).toContain('<!doctype html>');
    expect(result.html).toContain('Hello');
  });

  it('rejects invalid MJML with a client-safe validation error', async () => {
    await expect(service.compile(`
      <mjml>
        <mj-body>
          <mj-text>Text outside a column</mj-text>
        </mj-body>
      </mjml>
    `)).rejects.toThrow(BadRequestException);
  });

  it('rejects an update created from a stale template revision', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue({ id: 7, revision: 4 }),
      save: jest.fn(),
    };
    const dataSource = {
      transaction: (callback: (manager: any) => unknown) => callback({
        getRepository: () => repository,
      }),
    };
    const revisionService = new MarketingTemplatesService(
      null,
      null,
      dataSource as any,
      new MarketingTemplateContentService(),
    );

    await expect(revisionService.update(7, {
      revision: 3,
      subject: 'Stale update',
    })).rejects.toThrow(ConflictException);
    expect(repository.save).not.toHaveBeenCalled();
  });
});
