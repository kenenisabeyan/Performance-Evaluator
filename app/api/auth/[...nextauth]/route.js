import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/authOptions';
import { checkDistributedRateLimit, getClientKey } from '@/lib/rateLimit';

const handler = NextAuth(authOptions);

export async function GET(request, context) {
  return handler(request, context);
}

export async function POST(request, context) {
  const urlPath = new URL(request.url).pathname;
  if (urlPath.endsWith('/callback/credentials')) {
    const key = getClientKey(request, 'auth:login');
    const rl = await checkDistributedRateLimit(key, {
      windowMs: 15 * 60 * 1000,
      max: Number(process.env.AUTH_LOGIN_MAX_ATTEMPTS || 20),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many sign-in attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rl.retryAfterSeconds) },
        }
      );
    }
  }
  return handler(request, context);
}
