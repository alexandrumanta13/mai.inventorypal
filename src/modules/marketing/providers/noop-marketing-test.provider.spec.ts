import { NoopMarketingTestProvider } from './noop-marketing-test.provider';

describe('NoopMarketingTestProvider', () => {
  it('returns a deterministic simulated message without delivery', async () => {
    const provider = new NoopMarketingTestProvider();
    const input = {
      recipient: 'admin@example.com',
      subject: 'Test',
      html: '<html></html>',
      idempotencyKey: 'marketing-test:1:checksum',
    };

    const first = await provider.send(input);
    const second = await provider.send(input);

    expect(first).toEqual(second);
    expect(first.status).toBe('simulated');
    expect(first.provider).toBe('noop');
    expect(first.metadata).toEqual({ delivered: false });
  });
});
