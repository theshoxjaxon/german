/**
 * The browser's way to the friends API (/api/friends/*, through the same-origin rewrite in
 * next.config.ts) plus a tiny shared store for "me" and the Friends badge.
 * Nothing here is cached beyond memory; every answer is `private, no-store`.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

export class FriendsError extends Error {
  constructor(public status: number, public key: string) {
    super(key);
  }
}

const TIMEOUT_MS = 15_000;

export async function fapi<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/friends${path}`, {
      method: init.method ?? 'GET',
      headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new FriendsError(0, 'network'); // offline, or no answer within 15 s
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new FriendsError(res.status, String(data.error ?? ''));
  return data as T;
}

export interface FriendsMe {
  displayName: string;
  username: string | null;
  find: 'all' | 'none';
  hideActivity: boolean;
  leagueOn: boolean;
  avatarColor: number;
  usernameChangeableAt: number | null;
  eligible: boolean;
  eligibility: 'ok' | 'verify' | 'wait';
}
export interface RequestRowData { id: string; name: string; username?: string; avatarColor: number; via: 'search' | 'link'; at: number }
export interface RequestsData { received: RequestRowData[]; sent: RequestRowData[]; incomingCount: number; incomingFull: boolean }
export interface FriendData { username: string; name: string; avatarColor: number; since: number; muted: boolean; streak?: number }
export interface FeedItemData {
  type: 'lesson' | 'lessons' | 'streak' | 'level' | 'cheered';
  count: number; at: number; day: string; payload: Record<string, unknown>;
  actor: { username: string; name: string; avatarColor: number } | null;
  cheered?: boolean;
}
export interface LeagueData {
  endsIn: string; hiddenSelf: boolean; alone: boolean;
  leader: { kind: 'leading' | 'last' | 'none'; names: string[] };
  rows: { rank: number | null; name: string; username: string; avatarColor: number; xp: number; me: boolean }[];
}

/* ---------- "me" and the badge, shared by every component ---------- */
interface Snap { status: 'idle' | 'loading' | 'ready' | 'guest' | 'error'; me: FriendsMe | null; badge: number }
let snap: Snap = { status: 'idle', me: null, badge: 0 };
const subs = new Set<() => void>();
const set = (s: Partial<Snap>) => {
  snap = { ...snap, ...s };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
const SERVER: Snap = { status: 'idle', me: null, badge: 0 };

export const useFriendsMe = () => useSyncExternalStore(subscribe, () => snap, () => SERVER);

/** Empties the store (login page, 401): the next person never sees the last one's `me`. Any answer still on its way is ignored. */
export function resetFriends(): void {
  seq++;
  snap = { status: 'idle', me: null, badge: 0 };
  subs.forEach((f) => f());
}

/** Only the newest request of each kind may write: an older answer that arrives late is dropped. */
let seq = 0;
let meSeq = 0;
let badgeSeq = 0;

export async function refreshMe(): Promise<void> {
  const mine = ++meSeq;
  const epoch = seq;
  if (snap.status === 'idle') set({ status: 'loading' });
  try {
    const me = await fapi<FriendsMe>('/me');
    if (mine === meSeq && epoch === seq) set({ me, status: 'ready' });
  } catch (e) {
    if (mine !== meSeq || epoch !== seq) return;
    if (e instanceof FriendsError && e.status === 401) set({ status: 'guest', me: null, badge: 0 });
    else set({ status: 'error' });
  }
}

/** The Friends badge: real requests waiting. Called on load, on focus and after a request is decided, never on a timer. */
export async function refreshBadge(): Promise<void> {
  const mine = ++badgeSeq;
  const epoch = seq;
  try {
    const badge = (await fapi<{ incoming: number }>('/badge')).incoming;
    if (mine === badgeSeq && epoch === seq) set({ badge });
  } catch (e) {
    if (mine === badgeSeq && epoch === seq && e instanceof FriendsError && (e.key === 'username.gate' || e.status === 401)) set({ badge: 0 });
  }
}

export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

/**
 * GET a friends endpoint into state; `reload()` fetches again. When the latest try fails, `data` is
 * dropped and `error` is true, so callers show the error line (with Retry) instead of old data posing as fresh. (The setState calls sit in promise callbacks, not in the effect body.)
 */
export function useFetched<T>(path: string) {
  const [state, setState] = useState<{ data: T | null; error: boolean }>({ data: null, error: false });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fapi<T>(path).then((data) => live && setState({ data, error: false })).catch(() => live && setState({ data: null, error: true }));
    return () => { live = false; };
  }, [path, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}
