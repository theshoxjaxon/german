/**
 * Pure rules of the friends screens (no React, no fetch): shared by the proxy, the pages and the tests.
 * The server rules live in backend/src/friends/friends.rules.ts; these only decide what to show.
 */

/** The headers every friend, profile, invite and me page carries (spec 2.5/2.6). Used by next.config.ts and by the proxy's own answers. */
export const PRIVATE_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

/** Route prefixes kept out of crawlers, the sitemap and Metrica (robots.ts, metrica.ts). */
export const PRIVATE_PREFIXES = ['/invite', '/u', '/friends', '/me'] as const;

/** 3-20 ASCII letters, digits, underscore; starts with a letter; no `__`; no trailing `_` (spec 7.1). `@` in front is tolerated. */
export function cleanUsername(raw: string): string | null {
  const v = raw.trim().replace(/^@/, '');
  return /^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(v) && !v.includes('__') && !v.endsWith('_') ? v : null;
}

/** The (English, translated at render) copy for an API error key (spec 11); anything unknown is the generic error. */
const ERROR_COPY: Record<string, string> = {
  'username.invalid': 'Usernames use 3-20 letters, numbers and underscores, and start with a letter.',
  'username.taken': 'That username is taken. Try another.',
  'username.changeLimit': 'You can change your username again on {date}.',
  'username.locked': 'Changing your username needs a verified email and an account 24 hours old.',
  'username.gate': 'Pick a username to use Friends.',
  'search.locked': 'Search opens once your account is 24 hours old and your email is verified.',
  'search.limit': 'Too many tries. Try again in an hour.',
  'request.verify': 'Verify your email to add friends.',
  'request.limit': "You've sent a lot of requests today. Try again tomorrow.",
  'request.pendingLimit': 'You have 20 requests waiting. Cancel one to send another.',
  'request.unavailable': 'This request is no longer available.',
  'invite.wait': 'You can add friends 24 hours after signing up. Open this link again then.',
  'invite.bad': 'This invite link no longer works. Ask your friend for a new one.',
  'friends.full': 'You have 100 friends, the limit. Remove one to add or accept more.',
  'cheer.limit': "You've cheered a lot today. Try again tomorrow.",
};
/** Where focus goes when a sheet closes: the element that opened it, or the fallback when that one is gone from the page. */
export const restoreTarget = <T extends { isConnected: boolean }>(opener: T | null, fallback: T | null): T | null => (opener?.isConnected ? opener : fallback);

/** The page heading first, then <main>: one combined selector would return <main> first (document order). */
export const headingFallback = <T>(doc: { querySelector(sel: string): T | null }): T | null => doc.querySelector('main h1') ?? doc.querySelector('main');

/** The change-limit message needs a date; without one it falls back to the plain rule instead of "again on .". */
export const noDateCopy = (msg: string, hasDate: boolean): string => (!hasDate && msg.includes('{date}') ? 'You can change your username once every 30 days.' : msg);

export const GENERIC_ERROR = 'Something went wrong. Try again.';
export function errorCopy(status: number, key: string): string {
  if (status === 429 && !ERROR_COPY[key]) return ERROR_COPY['search.limit'];
  return ERROR_COPY[key] ?? GENERIC_ERROR;
}

/** What one exact-search result offers (spec 5.7). */
export type Relation = 'none' | 'pending-out' | 'pending-in' | 'friend' | 'self' | 'cooldown';
export interface ResultUi { action: 'add' | 'requested' | 'accept' | 'none'; label: string; caption?: string; disabled?: boolean }
export function resultUi(relation: Relation): ResultUi {
  switch (relation) {
    case 'none': return { action: 'add', label: 'Add' };
    case 'pending-out': return { action: 'requested', label: 'Requested', disabled: true };
    case 'pending-in': return { action: 'accept', label: 'Accept' };
    case 'cooldown': return { action: 'add', label: 'Add', disabled: true, caption: 'You can ask this person again in 24 hours.' };
    case 'friend': return { action: 'none', label: 'Friends' };
    case 'self': return { action: 'none', label: "That's you." };
  }
}

export type UserRouteDecision = 'login' | 'me' | 'next' | 'not-found';
/**
 * What the proxy does for /u/:username (spec 2.6 item 4). A guest goes to /login; the viewer's own
 * name (any case) goes to /me; an accepted friend continues; everything else, errors included, is the one 404.
 */
export function decideUserRoute(i: { session: boolean; target: string; own: string | null; friend: boolean }): UserRouteDecision {
  if (!i.session) return 'login';
  if (i.own && i.own.toLowerCase() === i.target.toLowerCase()) return 'me';
  return i.friend ? 'next' : 'not-found';
}

/** The username part of "/u/<name>[/...]", decoded; null when there is none or it is malformed. */
export function usernameFromPath(path: string): string | null {
  const m = /^\/u\/([^/]+)/.exec(path);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** A page of the Friends tab: three segments, and the `#requests` anchor on Add. */
export const FRIENDS_SEGMENTS = [
  { id: 'feed', href: '/friends', label: 'Feed' },
  { id: 'league', href: '/friends/league', label: 'League' },
  { id: 'people', href: '/friends/people', label: 'Friends' },
] as const;
export type FriendsSegment = (typeof FRIENDS_SEGMENTS)[number]['id'];

/** The username row on Learn stays hidden for 7 days after "Later" (spec 7.1). */
export const USERNAME_LATER_MS = 7 * 86_400_000;
export const usernameRowHidden = (laterAt: number | null, now: number) => laterAt != null && now - laterAt < USERNAME_LATER_MS;

/**
 * The one body every non-friend /u/<name> gets (spec 5.8): fixed bytes, no data. The installed Next
 * ignores the status of NextResponse.rewrite (a rewrite answered 200), so the proxy sends this
 * directly with status 404 (the spec's fallback). Both interface languages, since the proxy cannot know the visitor's.
 */
export const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="light dark"><title>Karteikasten</title><style>body{font:16px/24px system-ui,sans-serif;margin:0;padding:24px;max-width:620px;margin-inline:auto}h1{font:700 30px/33px Georgia,serif;margin:24px 0 8px}p{margin:0 0 16px}a{display:inline-block;min-height:44px;line-height:44px;padding:0 16px;border:1px solid currentColor;border-radius:12px;color:inherit;font-weight:600;text-decoration:none}</style></head><body><main><h1>We couldn't find that page.</h1><p lang="uz">Bu sahifa topilmadi.</p><a href="/friends">Back / Orqaga</a></main></body></html>`;
