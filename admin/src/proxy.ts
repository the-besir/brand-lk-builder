import { NextResponse, type NextRequest } from 'next/server';
import { hasSession } from '@the-besir/web/bff';

/** 로그인하지 않았으면 로그인 화면으로 */
export function proxy(req: NextRequest) {
  if (hasSession(req, 'lk_admin')) return NextResponse.next();
  const url = new URL('/login', req.url);
  if (req.nextUrl.pathname !== '/') url.searchParams.set('next', req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!login|api|_next|favicon|icon-|apple-touch-icon|logo|manifest|oidn|models|textures).*)'],
};
