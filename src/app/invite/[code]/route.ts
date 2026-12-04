import { NextResponse } from 'next/server';
import { PRIVATE_HEADERS } from '@/lib/friends';

/**
 * /invite/:code (spec 2.6 item 5). For any code, good or bad, it does the same thing and calls no API:
 * it keeps the code in an HttpOnly cookie (so it leaves the address bar, history and referrers) and
 * answers 307 to /invite. A bad code and a good one are byte-identical, so this route is no oracle.
 */
export async function GET(req: Request, ctx: RouteContext<'/invite/[code]'>) {
  const { code } = await ctx.params;
  const res = NextResponse.redirect(new URL('/invite', req.url), { status: 307, headers: PRIVATE_HEADERS });
  res.cookies.set('kk_invite', code.slice(0, 64), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 24 * 60 * 60 });
  return res;
}
