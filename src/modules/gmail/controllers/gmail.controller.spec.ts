import { UnauthorizedException } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../../auth/decorators/public.decorator';
import { GmailController } from './gmail.controller';

describe('GmailController security hardening', () => {
  const createController = () => {
    const gmailService = {
      getAuthUrl: jest.fn((state?: string) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`),
      getTokenFromCode: jest.fn().mockResolvedValue({
        access_token: 'ya29.test',
        refresh_token: '1//super-secret-refresh-token',
      }),
      getOAuthStatus: jest.fn().mockReturnValue({ configured: true, hasRefreshToken: true }),
    };
    const scanProgressService = {
      getProgress: jest.fn().mockReturnValue({ isScanning: false, phase: 'idle', totalScanned: 0 }),
      getPercentage: jest.fn().mockReturnValue(0),
    };
    const configService = {
      get: jest.fn((key: string) => (key === 'JWT_SECRET' ? 'unit-test-jwt-secret-key-32-chars' : undefined)),
    };
    const controller = new GmailController(
      gmailService as any,
      {} as any,
      scanProgressService as any,
      {} as any,
      configService as any,
    );
    return { controller, gmailService };
  };

  it('keeps status, auth-url, and scan progress endpoints protected by JWT while only oauth2callback is public', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, GmailController.prototype.getAuthUrl)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, GmailController.prototype.getStatus)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, GmailController.prototype.streamScanProgress)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, GmailController.prototype.getScanProgressSnapshot)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, GmailController.prototype.oauth2Callback)).toBe(true);
  });

  it('requires a valid signed HMAC state on oauth2callback and never returns refreshToken in body', async () => {
    const { controller, gmailService } = createController();

    await expect(controller.oauth2Callback('auth-code-1', undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.oauth2Callback('auth-code-1', '123.bad.sig')).rejects.toThrow(
      UnauthorizedException,
    );

    const { authUrl } = controller.getAuthUrl();
    const state = new URL(authUrl).searchParams.get('state') || undefined;
    const response = await controller.oauth2Callback('auth-code-1', state) as Record<string, unknown>;

    expect(gmailService.getTokenFromCode).toHaveBeenCalledWith('auth-code-1');
    expect(response).toEqual({
      message: 'Authorization successful. Gmail credentials updated in memory for this session.',
      hasRefreshToken: true,
    });
    expect(response.refreshToken).toBeUndefined();
    expect(JSON.stringify(response)).not.toContain('1//super-secret-refresh-token');
  });
});
