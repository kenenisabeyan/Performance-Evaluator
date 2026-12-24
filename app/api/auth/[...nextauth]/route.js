import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/authOptions';
import {
  checkDistributedRateLimit,
  getAccountRateLimitKey,
  getClientKey,
  resolveRateLimitMax,
} from '@/lib/rateLimit';

const handler = NextAuth(authOptions);

async function extractNormalizedCredentialsEmail(request) {
  try {
    const contentType = String(request.headers.get('content-type') || '').toLowerCase();
    const cloned = request.clone();
    const raw = await cloned.text();
    if (!raw) return '';

    if (contentType.includes('application/json')) {
      const parsed = JSON.parse(raw);
      return String(parsed?.email || '').trim().toLowerCase();
    }

    const params = new URLSearchParams(raw);
    const emailParam = params.get('email');
    if (emailParam) {
      return String(emailParam).trim().toLowerCase();
    }

    // Fallback when content-type header is omitted in direct callers/tests
    if (raw.trim().startsWith('{')) {
      const parsed = JSON.parse(raw);
      return String(parsed?.email || '').trim().toLowerCase();
    }
    return '';
  } catch {
    return '';
  }
}

export async function GET(request, context) {
  return handler(request, context);
}

export async function POST(request, context) {
  const urlPath = new URL(request.url).pathname;
  if (urlPath.endsWith('/callback/credentials')) {
    const ipKey = getClientKey(request, 'auth:login');
    const ipRl = await checkDistributedRateLimit(ipKey, {
      windowMs: 15 * 60 * 1000,
      max: resolveRateLimitMax(
        process.env.AUTH_LOGIN_IP_MAX_ATTEMPTS ?? process.env.AUTH_LOGIN_MAX_ATTEMPTS,
        60
      ),
    });

    let acctRl = null;
    const normalizedEmail = await extractNormalizedCredentialsEmail(request);
    if (normalizedEmail) {
      const accountKey = getAccountRateLimitKey('auth:login', normalizedEmail);
      acctRl = await checkDistributedRateLimit(accountKey, {
        windowMs: 15 * 60 * 1000,
        max: resolveRateLimitMax(
          process.env.AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS ?? process.env.AUTH_LOGIN_MAX_ATTEMPTS,
          10
        ),
      });
    }

    if (!ipRl.allowed || (acctRl && !acctRl.allowed)) {
      const retryAfterSeconds = Math.max(
        !ipRl.allowed ? ipRl.retryAfterSeconds : 1,
        acctRl && !acctRl.allowed ? acctRl.retryAfterSeconds : 1
      );
      return NextResponse.json(
        { error: 'Too many sign-in attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(retryAfterSeconds) },
        }
      );
    }
  }
  return handler(request, context);
}
