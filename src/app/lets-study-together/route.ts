import { NextResponse } from 'next/server';
import { api } from '@/lib/api';

/** Old short link. "Study together" is hidden (src/lib/student-class.ts): it opens your course's home. */
export async function GET(req: Request) {
  const r = await api<{ current: string | null }>('/courses').catch(() => null);
  return NextResponse.redirect(new URL(`/${(r?.ok && r.data.current) || 'german'}`, req.url), 303);
}
