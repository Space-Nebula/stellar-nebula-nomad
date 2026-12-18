import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

export interface AuthenticatedRequest extends Request {
  userRole?: string;
  adminId?: string;
}

const DEV_FALLBACK_KEY = 'stellar-admin-secret-2026';

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export const requireAdminRole = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void => {
  const isProd = process.env.NODE_ENV === 'production';
  const expectedKey = process.env.ADMIN_SECRET_KEY || (isProd ? '' : DEV_FALLBACK_KEY);

  if (!expectedKey) {
    res.status(503).json({
      error: 'Analytics authentication misconfigured: ADMIN_SECRET_KEY must be set in production',
    });
    return;
  }

  const rawAuthHeader = req.headers.authorization;
  const rawAdminKey = req.headers['x-admin-key'];
  const adminKeyHeader = typeof rawAdminKey === 'string' ? rawAdminKey : '';
  const bearerToken =
    typeof rawAuthHeader === 'string' && rawAuthHeader.startsWith('Bearer ')
      ? rawAuthHeader.slice('Bearer '.length)
      : '';

  if (
    (adminKeyHeader.length > 0 && constantTimeEquals(adminKeyHeader, expectedKey)) ||
    (bearerToken.length > 0 && constantTimeEquals(bearerToken, expectedKey))
  ) {
    req.userRole = 'admin';
    req.adminId = 'admin-operator';
    return next();
  }

  res.status(403).json({
    error: 'Access denied: Admin role required to access analytics telemetry',
  });
};
