'use server';

import { cookies } from 'next/headers';

/** "Not now": the cookie is HttpOnly, so only the server can remove it. */
export async function dismissInvite(): Promise<void> {
  (await cookies()).delete('kk_invite');
}
