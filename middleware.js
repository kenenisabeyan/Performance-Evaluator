import { withAuth } from 'next-auth/middleware';
import { NextResponse } from 'next/server';

function withRuntimeSecurityHeaders(response) {
  if (String(process.env.ENABLE_HSTS || '').trim().toLowerCase() === 'true') {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return response;
}

export default withAuth(
  function middleware(req) {
    const { pathname } = req.nextUrl;
    const { token } = req.nextauth;
    const isAuthenticated = Boolean(token && !token.invalidated);

    // Public non-protected UI routes still receive runtime security headers (e.g., HSTS)
    if (
      pathname === '/' ||
      pathname.startsWith('/auth') ||
      pathname === '/about' ||
      pathname === '/contact' ||
      pathname === '/privacy' ||
      pathname === '/unauthorized'
    ) {
      return withRuntimeSecurityHeaders(NextResponse.next());
    }

    // Handle API routes
    if (pathname.startsWith('/api')) {
      if (pathname.startsWith('/api/auth') || pathname === '/api/health') {
        return withRuntimeSecurityHeaders(NextResponse.next());
      }

      if (!isAuthenticated) {
        return withRuntimeSecurityHeaders(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
      }

      return withRuntimeSecurityHeaders(NextResponse.next());
    }

    if (!isAuthenticated) {
      return withRuntimeSecurityHeaders(NextResponse.redirect(new URL('/auth/login', req.url)));
    }

    if (pathname.startsWith('/admin') && token.role !== 'admin') {
      return withRuntimeSecurityHeaders(NextResponse.redirect(new URL('/unauthorized', req.url)));
    }

    if (pathname.startsWith('/team-leader') && !['admin', 'team-leader'].includes(token.role)) {
      return withRuntimeSecurityHeaders(NextResponse.redirect(new URL('/unauthorized', req.url)));
    }

    if (pathname.startsWith('/employee') && !['admin', 'team-leader', 'employee'].includes(token.role)) {
      return withRuntimeSecurityHeaders(NextResponse.redirect(new URL('/unauthorized', req.url)));
    }

    if (pathname.startsWith('/profile') || pathname.startsWith('/report') || pathname.startsWith('/department') || pathname.startsWith('/evaluations')) {
      return withRuntimeSecurityHeaders(NextResponse.next());
    }

    return withRuntimeSecurityHeaders(NextResponse.next());
  },
  {
    callbacks: {
      authorized: () => true,
    },
  }
);

export const config = {
  matcher: [
    '/',
    '/auth/:path*',
    '/about',
    '/contact',
    '/privacy',
    '/unauthorized',
    '/admin/:path*',
    '/team-leader/:path*',
    '/employee/:path*',
    '/profile/:path*',
    '/report/:path*',
    '/department/:path*',
    '/evaluations/:path*',
    '/api/:path*',
  ],
};
