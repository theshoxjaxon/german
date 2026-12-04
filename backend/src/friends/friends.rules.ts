/** Pure rules of the friends layer (spec 6.5, 7.1, 5.6, 6.2): no database, no clock of their own. */
import { shiftDay } from '@/lib/stats';

const HOUR = 3_600_000;
export const DAY_MS = 24 * HOUR;

export const LIMITS = {
  friends: 100,
  incoming: 200, // real pending requests a person can hold; beyond it new ones become shadows
  outgoing: 20, // active requests (a declined one counts until it expires)
  perDay: 20, // new requests per Tashkent day
  reRequests: 3, // to the same person per 30 days: the first request and 3 re-requests are real, the next is a shadow (spec 6.5)
  cheersPerDay: 20,
  requestLifeMs: 30 * DAY_MS,
  cancelWaitMs: DAY_MS,
  usernameChangeMs: 30 * DAY_MS,
  usernameReserveMs: 90 * DAY_MS,
  feedKeepMs: 30 * DAY_MS,
  nameChangesPerDay: 3,
  searchPerHour: 30,
  searchIpFree: 100,
  pickPerHour: 10, // first username: per account and per device
  pickIpFree: 20,
  ipCeiling: 5000, // per IP per hour: only a runaway script gets here; a school or CGNAT never does
  inviteHour: 10,
  inviteDay: 30,
  handlerFloorMs: 300,
} as const;

/** How long a decline bars the same sender: 30 days, then 180, then for good. */
export function declineBarMs(count: number): number {
  return count <= 0 ? 0 : count === 1 ? 30 * DAY_MS : count === 2 ? 180 * DAY_MS : Infinity;
}

/* ---------- usernames and display names ---------- */

const RESERVED_USERNAMES = new Set(
  ('admin administrator karteikasten support help staff teacher moderator system official root null me u c s friends invite learn app practice api settings login signup account classic german english ' +
    'security team owner mod telegram google anonymous deleted unknown everyone').split(' '),
);
const RESERVED_NAMES = [...RESERVED_USERNAMES, 'karteikasten team', 'karteikasten support', 'support team', 'admin team'];

/** Whole-value only, so "admin1" and "karteikasten_fan" pass. */
export const isReservedUsername = (lower: string) => RESERVED_USERNAMES.has(lower);

/** 3-20 ASCII letters, digits, underscore; starts with a letter; no `__`; no trailing `_`. */
export function parseUsername(raw: unknown): { username: string; lower: string } | null {
  if (typeof raw !== 'string') return null;
  const username = raw.trim().replace(/^@/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(username) || username.includes('__') || username.endsWith('_')) return null;
  return { username, lower: username.toLowerCase() };
}

const fold = (s: string) => s.normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** The cleaned display name, or null when it breaks the rules. (No "not another user's @username" rule: it leaks usernames.) */
export function parseDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  const length = [...name].length;
  if (length < 1 || length > 30) return null;
  // Letters (Latin, Cyrillic, Uzbek ʻ ʼ), marks, digits, space and . - ' _ ’ ‘ only: no @, controls, zero-width or bidi characters
  if (!/^[\p{L}\p{M}\p{Nd} .\-'’‘_]+$/u.test(name)) return null;
  if (/(https?:|www\.|[\p{L}\d-]+\.(com|org|net|uz|ru|io|me|app|link|ly|co|dev)\b)/iu.test(name)) return null;
  if (RESERVED_NAMES.includes(fold(name))) return null;
  return name;
}

/* ---------- levels and weeks ---------- */

/** Cumulative XP to reach level L is 50 x L x (L - 1) (spec 6.2). */
export function levelFor(totalXp: number): number {
  let level = 1;
  while (50 * (level + 1) * level <= totalXp) level++;
  return level;
}

/** The Monday of the week a day ('YYYY-MM-DD') is in. */
export function weekStart(day: string): string {
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  return shiftDay(day, -dow);
}

/** Milliseconds since 1970 of 00:00 on `day` in `timeZone`. */
export function dayStartMs(day: string, timeZone: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const midnightUtc = Date.UTC(y, m - 1, d);
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const offset = (t: number) => {
    const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  };
  let t = midnightUtc;
  for (let i = 0; i < 2; i++) t = midnightUtc - offset(t); // twice: the offset depends on the answer
  return t;
}

/** "2d 4h", or "5h 10m" under a day. */
export function compactLeft(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m % 60}m`;
}

/** Weekly XP descending; ties share a rank (1, 1, 3) and sort by name A-Z, then id. All at 0 XP: no ranks. */
export function rankLeague<T extends { xp: number; name: string; id: string }>(rows: T[]): (T & { rank: number | null })[] {
  const sorted = [...rows].sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const top = sorted[0]?.xp ?? 0;
  return sorted.map((r) => ({ ...r, rank: top === 0 ? null : 1 + sorted.filter((o) => o.xp > r.xp).length }));
}
