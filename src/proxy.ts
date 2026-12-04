import { NextResponse, type NextRequest } from 'next/server';
import { decideUserRoute, NOT_FOUND_HTML, PRIVATE_HEADERS, usernameFromPath } from '@/lib/friends';

const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const FLOOR_MS = 300; // /u/* answers take at least this long, friend or not (spec 7.4)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Redirects the proxy makes itself carry the private headers, so they never depend on next.config.ts. */
const redirect = (url: URL, status: 307 | 308 = 307) => NextResponse.redirect(url, { status, headers: PRIVATE_HEADERS });

/** One call to the API as the visitor (cookie forwarded, 2 s limit). Any failure is `null`. */
async function apiGet(path: string, req: NextRequest): Promise<Response | null> {
  try {
    return await fetch(`${API_URL}/api/friends${path}`, {
      headers: { cookie: req.headers.get('cookie') ?? '', 'x-forwarded-host': req.headers.get('host') ?? '', 'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '' },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    return null;
  }
}

/** /u/:username: decided before anything streams (spec 2.6 item 4). */
async function userRoute(req: NextRequest, session: boolean) {
  const t0 = Date.now();
  const target = usernameFromPath(req.nextUrl.pathname) ?? '';
  let own: string | null = null;
  let friend = false;
  if (session && target) {
    const [me, profile] = await Promise.all([apiGet('/me', req), apiGet(`/people/${encodeURIComponent(target)}`, req)]);
    if (me?.ok) own = ((await me.json().catch(() => ({}))) as { username?: string | null }).username ?? null;
    friend = !!profile?.ok;
  }
  const wait = FLOOR_MS - (Date.now() - t0);
  if (session && wait > 0) await sleep(wait);
  switch (decideUserRoute({ session, target, own, friend })) {
    case 'login': return redirect(new URL('/login', req.url)); // no query: the username never enters the URL
    case 'me': return redirect(new URL('/me', req.url));
    case 'next': return NextResponse.next();
    case 'not-found': return new NextResponse(NOT_FOUND_HTML, { status: 404, headers: { ...PRIVATE_HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

/**
 * Runs before the private pages (/admin, /account, /friends, /me, /u): visitors without a session
 * cookie go to /login (and come back after, except from /u/*). /u/:username is decided here (a real
 * 404 for anyone who is not a friend). This is only a fast first check: each page and every API route verifies the session for real.
 */
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const session = req.cookies.has('kk_session');
  if (path === '/u' || path.startsWith('/u/')) return userRoute(req, session); // bare /u (and /u/) too: same answers as any name that is not a friend
  if (session) return NextResponse.next();
  const url = new URL('/login', req.url);
  url.searchParams.set('next', path);
  return redirect(url);
}

export const config = {
  matcher: ['/admin/:path*', '/account', '/friends/:path*', '/me/:path*', '/u/:path*'],
};
