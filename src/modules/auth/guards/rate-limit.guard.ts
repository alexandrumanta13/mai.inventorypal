import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Type,
} from '@nestjs/common';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface IpRateLimitOptions {
  keyPrefix: string;
  maxRequests: number;
  windowMs: number;
}

export function extractClientIp(request: any): string {
  const forwarded = request?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = request?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return request?.ip || request?.raw?.socket?.remoteAddress || 'unknown';
}

export function createIpRateLimitGuard(options: IpRateLimitOptions): Type<CanActivate> {
  const buckets = new Map<string, RateLimitBucket>();

  @Injectable()
  class IpRateLimitGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const request = context.switchToHttp().getRequest();
      const now = Date.now();

      if (buckets.size > 2000) {
        for (const [key, bucket] of buckets.entries()) {
          if (bucket.resetAt <= now) {
            buckets.delete(key);
          }
        }
      }

      const ip = extractClientIp(request);
      const bucketKey = `${options.keyPrefix}:${ip}`;
      const existing = buckets.get(bucketKey);

      if (!existing || existing.resetAt <= now) {
        buckets.set(bucketKey, {
          count: 1,
          resetAt: now + options.windowMs,
        });
        return true;
      }

      if (existing.count >= options.maxRequests) {
        throw new HttpException(
          'Too many requests, please try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      existing.count += 1;
      return true;
    }
  }

  return IpRateLimitGuard;
}

export const AuthRateLimitGuard = createIpRateLimitGuard({
  keyPrefix: 'auth',
  maxRequests: 10,
  windowMs: 60_000,
});

export const UnsubscribeRateLimitGuard = createIpRateLimitGuard({
  keyPrefix: 'unsubscribe',
  maxRequests: 30,
  windowMs: 60_000,
});
