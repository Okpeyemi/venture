import { type NextRequest, NextResponse } from 'next/server';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';
import { env } from '@/lib/env';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  const { response, user } = await updateSession(request);
  const { pathname } = request.nextUrl;

  const authorized = user && isAuthorizedEmail(user.email, env().ADMIN_EMAIL_WHITELIST);

  // Signed-in & whitelisted user landing on /login → bounce to dashboard.
  if (pathname === '/login' && authorized) {
    const url = request.nextUrl.clone();
    url.pathname = '/admin/dashboard';
    return NextResponse.redirect(url);
  }

  const isProtected = pathname.startsWith('/admin') || pathname === '/';
  if (!isProtected) return response;

  // Block protected routes if not signed in.
  if (!user) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  // Signed in but not whitelisted.
  if (!authorized) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('error', 'unauthorized');
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
