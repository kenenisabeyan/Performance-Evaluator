import { withAuth } from 'next-auth/middleware';
import { NextResponse } from 'next/server';

export default withAuth(
  function middleware(req) {
    const { pathname } = req.nextUrl;
    const { token } = req.nextauth;
    const isAuthenticated = Boolean(token && !token.invalidated);

    // Handle API routes first
    if (pathname.startsWith('/api')) {
      if (pathname.startsWith('/api/auth') || pathname === '/api/health') {
        return NextResponse.next();
      }

      if (!isAuthenticated) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      return NextResponse.next();
    }

    if (!isAuthenticated) {
      return NextResponse.redirect(new URL('/auth/login', req.url));
    }

    if (pathname.startsWith('/admin') && token.role !== 'admin') {
      return NextResponse.redirect(new URL('/unauthorized', req.url));
    }

    if (pathname.startsWith('/team-leader') && !['admin', 'team-leader'].includes(token.role)) {
      return NextResponse.redirect(new URL('/unauthorized', req.url));
    }

    if (pathname.startsWith('/employee') && !['admin', 'team-leader', 'employee'].includes(token.role)) {
      return NextResponse.redirect(new URL('/unauthorized', req.url));
    }

    if (pathname.startsWith('/profile') || pathname.startsWith('/report') || pathname.startsWith('/department') || pathname.startsWith('/evaluations')) {
      return NextResponse.next();
    }

    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: () => true,
    },
  }
);

export const config = {
  matcher: [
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
