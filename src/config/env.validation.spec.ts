import { validateEnv } from './env.validation';

describe('environment validation', () => {
  const base = {
    NODE_ENV: 'development',
    DB_HOST: 'localhost',
    DB_PORT: '3306',
    DB_USERNAME: 'root',
    DB_DATABASE: 'inventorypal_email',
    JWT_SECRET: 'test-secret',
  };

  it('accepts the explicit disabled SES flag', () => {
    expect(validateEnv({ ...base, MARKETING_SES_SEND_ENABLED: 'false' }))
      .toEqual(expect.objectContaining({ MARKETING_SES_SEND_ENABLED: 'false' }));
  });

  it('refuses application startup when SES sending is enabled prematurely', () => {
    expect(() => validateEnv({ ...base, MARKETING_SES_SEND_ENABLED: 'true' }))
      .toThrow('MARKETING_SES_SEND_ENABLED cannot be true while the SES adapter is send-disabled');
  });
});
