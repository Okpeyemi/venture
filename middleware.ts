import { type NextRequest, NextResponse } from 'next/server';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';
import { env } from '@/lib/env';
import { updateSession } from '@/lib/supabase/middleware';

const PUBLIC_PATHS = ['/login', '/auth/callback'];

export async function middleware(request: NextRequest) {
  const { response, user } = await updateSession(request);

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  const isAdmin = pathname.startsWith('/admin') || pathname === '/';

  if (!isAdmin) return response;

  // Block access to admin routes if not signed in or not whitelisted.
  if (!user) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  if (!isAuthorizedEmail(user.email, env().ADMIN_EMAIL_WHITELIST)) {
    // Signed in with a non-whitelisted email → force sign out path.
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('error', 'unauthorized');
    return NextResponse.redirect(url);
  }

  // Signed-in user landing on /login → bounce to dashboard.
  if (isPublic && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/admin/dashboard';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
