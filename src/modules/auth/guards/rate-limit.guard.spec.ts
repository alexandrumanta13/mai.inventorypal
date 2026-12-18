import { HttpException, HttpStatus } from '@nestjs/common';
import { createIpRateLimitGuard } from './rate-limit.guard';

describe('createIpRateLimitGuard', () => {
  const makeContext = (ip: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-forwarded-for': `${ip}, 127.0.0.1` },
          ip: '127.0.0.1',
        }),
      }),
    }) as any;

  it('allows requests up to maxRequests and rejects excess with 429 until window expires', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00:00Z'));
    try {
      const GuardClass = createIpRateLimitGuard({
        keyPrefix: 'test-login',
        maxRequests: 2,
        windowMs: 60_000,
      });
      const guard = new GuardClass();

      expect(guard.canActivate(makeContext('203.0.113.10'))).toBe(true);
      expect(guard.canActivate(makeContext('203.0.113.10'))).toBe(true);

      expect(() => guard.canActivate(makeContext('203.0.113.10'))).toThrow(
        new HttpException(
          'Too many requests, please try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        ),
      );

      // Different IP is unaffected
      expect(guard.canActivate(makeContext('203.0.113.11'))).toBe(true);

      // After window resets, original IP is allowed again
      jest.advanceTimersByTime(60_001);
      expect(guard.canActivate(makeContext('203.0.113.10'))).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
