/**
 * The friends layer on an in-memory Postgres: the real app (guards, filters, headers) driven with
 * supertest, and the service called directly where a test needs a fake clock (`now`).
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureApp, jsonBody } from '../app.setup';
import { AppModule } from '../app.module';
import { AuthRepository } from '../auth/auth.repository';
import { SESSION_COOKIE } from '../auth/session.service';
import { RateLimiter } from '../common/rate-limit.service';
import { floodLimit, securityHeaders } from '../common/security';
import { CheersRepository } from '../cheers/cheers.repository';
import { Database } from '../database/database.service';
import { setDatabase, type Db } from '../database/db';
import { UsersRepository, type UserRow } from '../users/users.repository';
import { FriendsRepository } from './friends.repository';
import { FriendsService } from './friends.service';
import { dayStartMs, levelFor, parseDisplayName, parseUsername, rankLeague, weekStart } from './friends.rules';

const DAY = 86_400_000;
let app: INestApplication;
let svc: FriendsService;
let repo: FriendsRepository;
let users: UsersRepository;
let limiter: RateLimiter;
let db: Db;
let close = async () => {};
let queries = 0;
let seq = 0;

beforeAll(async () => {
  const { PGlite, types } = await import('@electric-sql/pglite');
  const pg = await PGlite.create({ parsers: { [types.INT8]: Number, [types.NUMERIC]: Number } });
  close = () => pg.close();
  setDatabase({
    async query(text, params) {
      queries++;
      const r = params?.length ? await pg.query(text, params) : ((await pg.exec(text)).at(-1) as { rows: never[]; affectedRows?: number } | undefined);
      const rows = (r?.rows ?? []) as never[];
      return { rows, rowCount: Math.max(r?.affectedRows ?? 0, rows.length) };
    },
  });
  const ref = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = ref.createNestApplication({ bodyParser: false });
  app.use(securityHeaders, floodLimit(10_000), jsonBody());
  configureApp(app);
  await app.init();
  svc = app.get(FriendsService);
  repo = app.get(FriendsRepository);
  users = app.get(UsersRepository);
  limiter = app.get(RateLimiter);
  db = await app.get(Database).get();
}, 60_000);
afterAll(async () => {
  await app?.close();
  await close();
});
beforeEach(async () => {
  svc.floorMs = 0;
  for (const k of ['search:ip:local', 'pick:ip:local']) await limiter.reset(k);
});

const http = () => request(app.getHttpServer());
interface P { u: UserRow; cookie: string; label: string }

/** A verified, two-day-old account with a username (the label). */
async function mk(label: string, extra: { verified?: boolean; ageMs?: number; username?: string | null } = {}): Promise<P> {
  const l = `${label}${++seq}`.replace(/\d/g, (d) => 'abcdefghij'[Number(d)]); // letters only: usernames and names stay readable
  const now = Date.now() - (extra.ageMs ?? 2 * DAY);
  const u = await users.createUser({ email: `${l}@t.example`, displayName: l, passwordHash: '$2b$11$x', emailVerified: extra.verified ?? true }, now);
  if (u === 'taken') throw new Error('taken');
  if (extra.username !== null) await svc.setUsername(u, extra.username ?? l, Date.now());
  const { token } = await app.get(AuthRepository).createSession(u.id, 30 * DAY);
  return { u, cookie: `${SESSION_COOKIE}=${token}`, label: extra.username ?? l };
}
const api = (p: P, method: 'get' | 'post' | 'put' | 'delete' | 'patch', path: string, body?: object, ip?: string) => {
  const r = http()[method](`/api/friends${path}`).set('Cookie', p.cookie).set('X-Forwarded-For', ip ?? `10.0.0.${(seq % 250) + 1}`);
  return body ? r.send(body) : r;
};
const befriend = async (a: P, b: P, now = Date.now()) => {
  await svc.requestByUsername(a.u, b.label, now);
  const id = (await svc.requests(b.u, now)).received.find((r) => r.username === a.label)!.id;
  await svc.accept(b.u, id, now);
};
const friendNames = async (p: P) => (await svc.friends(p.u)).map((f) => f.username);
const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
/** n verified users, with usernames, straight in SQL (cheap) */
async function bulk(prefix: string, n: number): Promise<string[]> {
  const ids = Array.from({ length: n }, (_, i) => `${prefix}${i}`);
  await q(`INSERT INTO users (id, display_name, created_at, email_verified) SELECT x, 'Bulk ' || x, 1, true FROM unnest($1::text[]) x`, [ids]);
  await q(`INSERT INTO friend_profiles (user_id, username, username_lower) SELECT x, 'u' || x, 'u' || x FROM unnest($1::text[]) x`, [ids]);
  return ids;
}
const befriendBulk = (me: string, ids: string[], at = 1) =>
  q(`INSERT INTO friendships (user_a, user_b, created_at) SELECT LEAST($1::text, x), GREATEST($1::text, x), $3 FROM unnest($2::text[]) x`, [me, ids, at]);
const sameResponse = (a: request.Response, b: request.Response) => {
  const h = (r: request.Response) => Object.fromEntries(Object.entries(r.headers).filter(([k]) => !['date', 'etag', 'set-cookie'].includes(k)));
  expect([a.status, a.text, h(a)]).toEqual([b.status, b.text, h(b)]);
};

describe('usernames and display names', () => {
  it('accepts real names, rejects bad shapes, matches reserved words whole-value only', () => {
    for (const ok of ['Umar', 'Muhammad', 'Mehmet', 'admin1', 'karteikasten_fan', 'a_b', 'Abc']) expect(parseUsername(ok), ok).not.toBeNull();
    for (const bad of ['ab', 'a'.repeat(21), '1abc', 'a__b', 'abc_', 'ümar', 'ab cd', '_abc', '', 'a-b']) expect(parseUsername(bad), bad).toBeNull();
    expect(parseUsername('@Ali')?.username).toBe('Ali');
    for (const ok of ['Umar', 'Muhammad', 'Mehmet', 'Admin Karimov', 'Oʻzbek Qizi', 'Anna-Maria', 'Ali_2']) expect(parseDisplayName(ok), ok).not.toBeNull();
    for (const bad of ['Admin', 'ADMIN', ' admin ', 'Karteikasten Team', 'a@b', 'see https://x.io', 'ali.com', 'a​b', 'a‮b', 'x'.repeat(31), '', '   ']) expect(parseDisplayName(bad), bad).toBeNull();
    expect(parseDisplayName('  Ali   Valiyev ')).toBe('Ali Valiyev');
    expect([1, 2, 3, 4, 5].map((l) => levelFor(50 * l * (l - 1)))).toEqual([1, 2, 3, 4, 5]);
    expect(levelFor(420)).toBe(3);
  });

  it('is case-insensitive unique; reserved and taken look the same; first set is free, the next waits 30 days', async () => {
    const a = await mk('anna', { username: null });
    const b = await mk('bella', { username: null });
    await expect(svc.setUsername(a.u, 'Nodir_7')).resolves.toEqual({ username: 'Nodir_7' });
    await expect(svc.setUsername(b.u, 'nodir_7')).rejects.toMatchObject({ status: 409 });
    const taken = await svc.usernameAvailable(b.u, 'NODIR_7');
    const reserved1 = await svc.usernameAvailable(b.u, 'admin');
    const reserved2 = await svc.usernameAvailable(b.u, 'ADMIN');
    expect(taken).toEqual({ available: false });
    expect(reserved1).toEqual(taken);
    expect(reserved2).toEqual(taken);
    await expect(svc.usernameAvailable(b.u, 'fresh_name')).resolves.toEqual({ available: true });
    await expect(svc.setUsername(b.u, 'Admin')).rejects.toMatchObject({ status: 409 });
    await expect(svc.setUsername(b.u, 'ab')).rejects.toMatchObject({ status: 400 });
    // change: once per 30 days, the old name stays reserved for 90
    const now = Date.now();
    await expect(svc.setUsername(a.u, 'Nodir_8', now + DAY)).rejects.toMatchObject({ status: 429 });
    await expect(svc.setUsername(a.u, 'nodir_7', now + DAY)).resolves.toBeTruthy(); // only capitals: fine
    await expect(svc.setUsername(a.u, 'Nodir_8', now + 31 * DAY)).resolves.toEqual({ username: 'Nodir_8' });
    await expect(svc.setUsername(b.u, 'Nodir_7', now + 40 * DAY)).rejects.toMatchObject({ status: 409 });
    await expect(svc.setUsername(b.u, 'Nodir_7', now + 31 * DAY + 91 * DAY)).resolves.toBeTruthy();
  });

  it('a later change needs a verified, 24h-old account; the picker works for a brand new one within its limits', async () => {
    const fresh = await mk('fresh', { ageMs: 1000, username: null });
    await expect(svc.setUsername(fresh.u, 'newbie_x')).resolves.toBeTruthy();
    await expect(svc.setUsername(fresh.u, 'newbie_y')).rejects.toMatchObject({ message: 'username.locked' });
    const p = await mk('picker', { username: null });
    for (let i = 0; i < 10; i++) await svc.usernameAvailable(p.u, `try_${'abcdefghij'[i]}`);
    await expect(svc.usernameAvailable(p.u, 'try_z')).rejects.toMatchObject({ status: 429, message: 'search.limit' });
  });

  it('limits display-name changes to 3 a day', async () => {
    const a = await mk('namer');
    for (const n of ['One', 'Two', 'Three']) expect((await svc.updateSettings(a.u, { displayName: n })).displayName).toBe(n);
    await expect(svc.updateSettings({ ...a.u, displayName: 'Three' }, { displayName: 'Four' })).rejects.toMatchObject({ status: 429, message: 'generic.error' });
    await expect(svc.updateSettings(a.u, { displayName: 'Admin' })).rejects.toMatchObject({ status: 400 });
    expect(await repo.displayName(a.u.id)).toBe('Three');
  });

  it('reserves a deleted account\'s username for 90 days', async () => {
    const a = await mk('goner');
    const b = await mk('taker', { username: null });
    await users.deleteUser(a.u.id);
    await expect(svc.setUsername(b.u, a.label, Date.now() + 31 * DAY)).rejects.toMatchObject({ status: 409 });
    expect((await q('SELECT 1 FROM friend_profiles WHERE username_lower = $1', [a.label.toLowerCase()])).length).toBe(0);
    await repo.purgeFeed(Date.now() + 100 * DAY);
    await expect(svc.setUsername(b.u, a.label, Date.now() + 100 * DAY)).resolves.toBeTruthy();
  });
});

describe('search', () => {
  it('finds an exact @username (any case) and nothing else; every no-result case is the same answer', async () => {
    const me = await mk('seeker');
    const target = await mk('target');
    const hidden = await mk('hidden');
    await svc.updateSettings(hidden.u, { find: 'none' });
    const blockedOne = await mk('blocked');
    await befriend(blockedOne, me);
    await svc.block(me.u, blockedOne.label);

    const hit = await api(me, 'post', '/search', { username: target.label.toUpperCase() });
    expect(hit.body).toEqual({ found: true, name: target.u.displayName, avatarColor: 0, relation: 'none' });
    expect(Object.keys(hit.body)).not.toContain('username');

    const misses = [
      await api(me, 'post', '/search', { username: 'nobody_here' }),
      await api(me, 'post', '/search', { username: hidden.label }),
      await api(me, 'post', '/search', { username: blockedOne.label }),
      await api(me, 'post', '/search', { username: 'admin' }),
      await api(me, 'post', '/search', { username: target.label.slice(0, 4) }), // prefix
      await api(me, 'post', '/search', { username: target.label.slice(1) }), // substring
      await api(me, 'post', '/search', { username: '%' }),
      await api(me, 'post', '/search', { username: 'tar%' }),
    ];
    for (const m of misses) {
      expect(m.status).toBe(200);
      expect(m.body).toEqual({ found: false });
      sameResponse(m, misses[0]);
    }
    expect((await api(me, 'post', '/search', { username: me.label })).body.relation).toBe('self');
  });

  it('is locked for unverified and under-24h accounts, and limited per account without locking the IP', async () => {
    const unverified = await mk('unver', { verified: false });
    const young = await mk('young', { ageMs: 3_600_000 });
    await expect(svc.search(unverified.u, 'x_abc')).rejects.toMatchObject({ status: 403, message: 'search.locked' });
    await expect(svc.search(young.u, 'x_abc')).rejects.toMatchObject({ message: 'search.locked' });
    const me = await mk('limited');
    for (let i = 0; i < 30; i++) await svc.search(me.u, 'nobody_here');
    await expect(svc.search(me.u, 'nobody_here')).rejects.toMatchObject({ status: 429, message: 'search.limit' });
    // a shared address past its free allowance is slowed, never refused
    const other = await mk('sameip');
    for (let i = 0; i < 105; i++) await limiter.count('search:ip:local', 3_600_000);
    await expect(svc.search(other.u, 'nobody_here')).resolves.toEqual({ found: false });
  });
});

describe('the request state machine', () => {
  it('pending -> accept: each side sees what table 7.2 says', async () => {
    const a = await mk('ann');
    const b = await mk('bob');
    await expect(svc.requestByUsername(a.u, b.label)).resolves.toEqual({ state: 'requested' });
    const inbox = await svc.requests(b.u);
    expect(inbox.received).toHaveLength(1);
    expect(inbox.received[0]).toMatchObject({ name: a.u.displayName, username: a.label, via: 'search' });
    const outbox = await svc.requests(a.u);
    expect(outbox.sent).toHaveLength(1);
    expect(Object.keys(outbox.sent[0]).sort()).toEqual(['at', 'avatarColor', 'id', 'name', 'via']); // no @username, no user id
    expect((await api(a, 'post', '/search', { username: b.label })).body.relation).toBe('pending-out');
    expect((await api(b, 'post', '/search', { username: a.label })).body.relation).toBe('pending-in');
    await expect(svc.profile(b.u, a.label)).rejects.toMatchObject({ status: 404 }); // pending: not a profile yet
    await svc.accept(b.u, inbox.received[0].id);
    expect(await friendNames(a)).toEqual([b.label]);
    expect(await friendNames(b)).toEqual([a.label]);
    expect((await svc.requests(b.u)).received).toHaveLength(0);
    await expect(svc.accept(b.u, inbox.received[0].id)).rejects.toMatchObject({ status: 409, message: 'request.unavailable' });
  });

  it('crossing: a real request turns the other Add into a friendship; a shadow does not', async () => {
    const a = await mk('cross_a');
    const b = await mk('cross_b');
    await svc.requestByUsername(a.u, b.label);
    await expect(svc.requestByUsername(b.u, a.label)).resolves.toEqual({ state: 'friends' });
    expect(await friendNames(a)).toEqual([b.label]);

    // a shadow (b declined a, so a's next request is silent): b's Add makes a normal request, not a friendship
    const c = await mk('cross_c');
    const d = await mk('cross_d');
    const t0 = Date.now();
    await svc.requestByUsername(c.u, d.label, t0);
    await svc.decline(d.u, (await svc.requests(d.u, t0)).received[0].id, t0);
    await svc.requestByUsername(c.u, d.label, t0 + DAY); // shadow
    expect((await svc.requests(d.u, t0 + DAY)).received).toHaveLength(0);
    await expect(svc.requestByUsername(d.u, c.label, t0 + 2 * DAY)).resolves.toEqual({ state: 'requested' });
    expect(await friendNames(c)).toEqual([]);
    expect((await svc.requests(c.u, t0 + 2 * DAY)).received.map((r) => r.username)).toEqual([d.label]);
    expect((await q(`SELECT 1 FROM friend_requests WHERE sender = $1 AND shadow`, [c.u.id])).length).toBe(0); // the shadow was discarded
  });

  it('decline memory: 30 days, then 180, then for good; Allow or sending first lifts it', async () => {
    const a = await mk('dec_a');
    const b = await mk('dec_b');
    let t = Date.now();
    const send = async (at: number) => {
      await svc.requestByUsername(a.u, b.label, at);
      return (await svc.requests(b.u, at)).received;
    };
    const decline = async (at: number) => svc.decline(b.u, (await svc.requests(b.u, at)).received[0].id, at);

    expect(await send(t)).toHaveLength(1);
    await decline(t);
    expect((await svc.requests(a.u, t + DAY)).sent).toHaveLength(1); // a still sees "requested"
    expect(await send(t + 10 * DAY)).toHaveLength(0); // shadow inside 30 days
    expect(await send(t + 29 * DAY)).toHaveLength(0);
    t += 31 * DAY;
    expect(await send(t)).toHaveLength(1); // real again after 30 days
    await decline(t);
    expect(await send(t + 100 * DAY)).toHaveLength(0); // 2nd decline: 180 days
    t += 181 * DAY;
    expect(await send(t)).toHaveLength(1);
    await decline(t);
    expect(await send(t + 3650 * DAY)).toHaveLength(0); // 3rd: permanent
    expect((await svc.declined(b.u, t + 40 * DAY)).map((d) => d.username)).toEqual([a.label]);
    await svc.allow(b.u, a.label); // the receiver lifts it
    expect(await send(t + 3651 * DAY)).toHaveLength(1);
    await decline(t + 3651 * DAY); // declined again: barred again
    expect(await send(t + 3652 * DAY)).toHaveLength(0);
    await svc.requestByUsername(b.u, a.label, t + 3653 * DAY); // b sends first: lifts the bar (and a's request is real, so they become friends)
    expect(await friendNames(a)).toEqual([]);
  });

  it('cancel: a 24 hour wait (silent shadow), real again afterwards; cancelling a shadow looks like cancelling a real one', async () => {
    const a = await mk('can_a');
    const b = await mk('can_b');
    const t = Date.now();
    await svc.requestByUsername(a.u, b.label, t);
    const id = (await svc.requests(a.u, t)).sent[0].id;
    await expect(svc.cancel(a.u, id, t)).resolves.toEqual({ ok: true });
    expect((await svc.requests(b.u, t)).received).toHaveLength(0);
    expect((await api(a, 'post', '/search', { username: b.label })).body.relation).toBe('cooldown');
    await svc.requestByUsername(a.u, b.label, t + 3_600_000); // inside 24h: shadow
    expect((await svc.requests(b.u, t + 3_600_000)).received).toHaveLength(0);
    const shadowId = (await svc.requests(a.u, t + 3_600_000)).sent[0].id;
    await expect(svc.cancel(a.u, shadowId, t + 3_600_000)).resolves.toEqual({ ok: true }); // same answer as a real cancel
    await expect(svc.cancel(a.u, shadowId, t + 3_600_000)).rejects.toMatchObject({ message: 'request.unavailable' });
    await svc.requestByUsername(a.u, b.label, t + 2 * DAY);
    expect((await svc.requests(b.u, t + 2 * DAY)).received).toHaveLength(1);
  });

  it('first request + 3 re-requests are real, the 5th request is a shadow (spec 6.5); requests expire after 30 days', async () => {
    const a = await mk('re_a');
    const b = await mk('re_b');
    const t = Date.now();
    for (let i = 0; i < 4; i++) {
      await svc.requestByUsername(a.u, b.label, t + i * 2 * DAY);
      expect((await svc.requests(b.u, t + i * 2 * DAY)).received, `request ${i}`).toHaveLength(1);
      await svc.cancel(a.u, (await svc.requests(a.u, t + i * 2 * DAY)).sent[0].id, t + i * 2 * DAY);
    }
    await svc.requestByUsername(a.u, b.label, t + 9 * DAY); // spec 6.5: the 5th request in the window (the 4th re-request) is silent
    expect((await svc.requests(b.u, t + 9 * DAY)).received).toHaveLength(0);
    expect((await svc.requests(a.u, t + 9 * DAY)).sent).toHaveLength(1);
    // expiry: both lists lose the row, the caps recount
    const c = await mk('ex_a');
    const d = await mk('ex_b');
    await svc.requestByUsername(c.u, d.label, t);
    expect((await svc.runDaily(t + 31 * DAY)).expired).toBeGreaterThanOrEqual(1);
    expect((await svc.requests(d.u, t + 31 * DAY)).received).toHaveLength(0);
    expect((await svc.requests(c.u, t + 31 * DAY)).sent).toHaveLength(0);
  });

  it('caps: 100 friends, 20 pending out, 20 new a day, 200 incoming (shadow)', async () => {
    const full = await mk('full');
    await befriendBulk(full.u.id, await bulk('f1_', 100));
    const asker = await mk('asker');
    await svc.requestByUsername(asker.u, full.label);
    await expect(svc.accept(full.u, (await svc.requests(full.u)).received[0].id)).rejects.toMatchObject({ message: 'friends.full' });
    await expect(svc.requestByUsername(full.u, asker.label)).rejects.toMatchObject({ message: 'friends.full' });

    const busy = await mk('busy');
    const targets = await bulk('t1_', 20);
    await q(`INSERT INTO friend_requests (id, sender, receiver, via, created_at, expires_at) SELECT 'r_' || x, $1, x, 'search', 1, $2 FROM unnest($3::text[]) x`, [busy.u.id, Date.now() + DAY, targets]);
    await expect(svc.requestByUsername(busy.u, asker.label)).rejects.toMatchObject({ status: 429, message: 'request.pendingLimit' });

    const daily = await mk('daily');
    const old = await bulk('t2_', 20);
    await q(`INSERT INTO friend_requests (id, sender, receiver, state, via, created_at, expires_at) SELECT 'r_' || x, $1, x, 'cancelled', 'search', $2, $2 FROM unnest($3::text[]) x`, [daily.u.id, Date.now(), old]);
    await expect(svc.requestByUsername(daily.u, asker.label)).rejects.toMatchObject({ status: 429, message: 'request.limit' });

    const popular = await mk('popular');
    const crowd = await bulk('t3_', 200);
    await q(`INSERT INTO friend_requests (id, sender, receiver, via, created_at, expires_at) SELECT 'r_' || x, x, $1, 'search', 1, $2 FROM unnest($3::text[]) x`, [popular.u.id, Date.now() + DAY, crowd]);
    const late = await mk('late');
    await expect(svc.requestByUsername(late.u, popular.label)).resolves.toEqual({ state: 'requested' });
    const inbox = await svc.requests(popular.u);
    expect(inbox.incomingCount).toBe(200);
    expect(inbox.incomingFull).toBe(true);
    expect(inbox.received.some((r) => r.username === late.label)).toBe(false);
    expect((await svc.requests(late.u)).sent).toHaveLength(1);
  });

  it('Allow lifts only a decline bar: the shadow oracle (cancel + re-request) stays shut', async () => {
    const t0 = Date.now();
    // the exact QA repro: A requests B, cancels, re-requests within 24h (shadow); B never declined A
    const a = await mk('or_a');
    const b = await mk('or_b');
    await svc.requestByUsername(a.u, b.label, t0);
    await svc.cancel(a.u, (await svc.requests(a.u, t0)).sent[0].id, t0);
    await svc.requestByUsername(a.u, b.label, t0 + 3_600_000);
    expect((await q(`SELECT shadow_reason FROM friend_requests WHERE sender = $1 AND state = 'pending'`, [a.u.id]))[0].shadow_reason).toBe('cancel_wait');
    const allowHttp = (p: P, name: string) => api(p, 'post', '/declined/allow', { username: name });
    const unknown = await allowHttp(b, 'nobody_here');
    queries = 0;
    const onShadow = await allowHttp(b, a.label);
    const shadowCost = queries;
    queries = 0;
    await allowHttp(b, 'nobody_here');
    expect(shadowCost).toBe(queries); // same query count as an unknown name
    sameResponse(onShadow, unknown);
    expect((await svc.requests(b.u, t0 + 3_600_000)).received).toHaveLength(0); // nothing surfaced
    expect((await q(`SELECT shadow FROM friend_requests WHERE sender = $1 AND state = 'pending'`, [a.u.id]))[0].shadow).toBe(true);

    // a sender B never declined and never heard of
    const stranger = await mk('or_s');
    sameResponse(await allowHttp(b, stranger.label), unknown);

    // another shadow reason (blocked) has no effect either
    const blocked = await mk('or_k');
    await befriend(blocked, b);
    await svc.block(b.u, blocked.label);
    await svc.requestByUsername(blocked.u, b.label, t0);
    sameResponse(await allowHttp(b, blocked.label), unknown);
    expect((await svc.requests(b.u, t0)).received.map((r) => r.username)).not.toContain(blocked.label);
    expect((await q(`SELECT shadow_reason FROM friend_requests WHERE sender = $1 AND state = 'pending'`, [blocked.u.id]))[0].shadow_reason).toBe('blocked');
  });

  it('Allow promotes a request that a decline bar silenced', async () => {
    const a = await mk('al_a');
    const b = await mk('al_b');
    const t = Date.now();
    await svc.requestByUsername(a.u, b.label, t);
    await svc.decline(b.u, (await svc.requests(b.u, t)).received[0].id, t);
    // the declined row expires in 30 days but the bar lasts 30 days from the decline: put the expiry just before it
    await q(`UPDATE friend_requests SET expires_at = $2 WHERE sender = $1`, [a.u.id, t + 10 * DAY]);
    await svc.requestByUsername(a.u, b.label, t + 20 * DAY); // inside the bar: silent
    expect((await q(`SELECT shadow_reason FROM friend_requests WHERE sender = $1 AND state = 'pending'`, [a.u.id]))[0].shadow_reason).toBe('decline_bar');
    expect((await svc.requests(b.u, t + 20 * DAY)).received).toHaveLength(0);
    await svc.allow(b.u, a.label, t + 20 * DAY);
    expect((await svc.requests(b.u, t + 20 * DAY)).received.map((r) => r.username)).toEqual([a.label]);
  });

  it('crossing when the other side is full stores my request as a normal pending one', async () => {
    const full = await mk('cf_full');
    const me = await mk('cf_me');
    await svc.requestByUsername(full.u, me.label); // full's real request to me
    await befriendBulk(full.u.id, await bulk('cf1_', 100)); // ...then full reaches 100 friends
    await expect(svc.requestByUsername(me.u, full.label)).resolves.toEqual({ state: 'requested' });
    expect(await friendNames(me)).toEqual([]);
    expect((await svc.requests(me.u)).sent).toHaveLength(1);
    expect((await q(`SELECT shadow FROM friend_requests WHERE sender = $1`, [me.u.id])).map((r) => r.shadow)).toEqual([false]);
  });

  it('caps hold under parallel requests', async () => {
    const popular = await mk('cc_pop');
    const crowd = await bulk('cc1_', 199);
    await q(`INSERT INTO friend_requests (id, sender, receiver, via, created_at, expires_at) SELECT 'r_' || x, x, $1, 'search', 1, $2 FROM unnest($3::text[]) x`, [popular.u.id, Date.now() + DAY, crowd]);
    const late = await Promise.all(Array.from({ length: 5 }, (_, i) => mk(`cc_l${i}`)));
    await Promise.all(late.map((p) => svc.requestByUsername(p.u, popular.label)));
    expect((await svc.requests(popular.u)).incomingCount).toBe(200); // never 204
    // pglite runs one query at a time, so this proves the function's cap logic, not the locks themselves
    const asker = await mk('cc_ask');
    const targets = await Promise.all(Array.from({ length: 22 }, (_, i) => mk(`cc_t${i}`)));
    const res = await Promise.allSettled(targets.map((t) => svc.requestByUsername(asker.u, t.label)));
    expect((await svc.requests(asker.u)).sent).toHaveLength(20);
    expect(res.filter((r) => r.status === 'rejected')).toHaveLength(2);
  });

  it('real and shadow requests give byte-identical responses and cost the same queries', async () => {
    const target = await mk('same_t');
    const real = await mk('same_r');
    const blockedMe = await mk('same_b');
    await befriend(target, blockedMe);
    await svc.block(target.u, blockedMe.label); // target blocked this one
    const sendHttp = (p: P) => api(p, 'post', '/requests', { username: target.label });
    const r1 = await sendHttp(real);
    const r2 = await sendHttp(blockedMe);
    sameResponse(r1, r2);
    expect(r1.body).toEqual({ state: 'requested' });
    const inbox = (await svc.requests(target.u)).received;
    expect(inbox.map((r) => r.username)).toEqual([real.label]); // only the real one reached the target

    // the same number of queries, real or shadow
    const q1 = await mk('same_q1');
    const q2 = await mk('same_q2');
    const other = await mk('same_o');
    await befriend(q2, other);
    await svc.block(other.u, q2.label);
    const cost = async (p: P) => { queries = 0; await svc.requestByUsername(p.u, other.label); return queries; };
    const realCost = await cost(q1);
    expect(await cost(q2)).toBe(realCost);

    // a nonexistent name answers the same too
    const none = await api(real, 'post', '/requests', { username: 'nobody_here' });
    sameResponse(none, r1);
  });

  it('holds request, accept, decline, cancel and search to a 300 ms floor, errors included', async () => {
    svc.floorMs = 300;
    const a = await mk('slow_a');
    const b = await mk('slow_b');
    const timed = async (fn: () => Promise<unknown>) => { const t = performance.now(); await fn().catch(() => undefined); return performance.now() - t; };
    expect(await timed(() => svc.requestByUsername(a.u, b.label))).toBeGreaterThanOrEqual(295);
    expect(await timed(() => svc.requestByUsername(a.u, 'nobody_here'))).toBeGreaterThanOrEqual(295);
    expect(await timed(() => svc.accept(a.u, 'no_such_request'))).toBeGreaterThanOrEqual(295);
    expect(await timed(() => svc.decline(a.u, 'no_such_request'))).toBeGreaterThanOrEqual(295);
    expect(await timed(() => svc.cancel(a.u, 'no_such_request'))).toBeGreaterThanOrEqual(295);
    expect(await timed(() => svc.search(a.u, 'nobody_here'))).toBeGreaterThanOrEqual(295);
    expect(await timed(() => svc.profile(a.u, 'nobody_here'))).toBeGreaterThanOrEqual(295);
  });

  it('accept, decline and cancel answer identically for an unknown id, a decided request and a stranger\'s', async () => {
    const a = await mk('ud_a');
    const b = await mk('ud_b');
    const c = await mk('ud_c');
    await svc.requestByUsername(a.u, b.label);
    const id = (await svc.requests(b.u)).received[0].id;
    const unknown = await api(b, 'post', '/requests/none_such/accept');
    const stranger = await api(c, 'post', `/requests/${id}/accept`);
    sameResponse(unknown, stranger);
    expect(unknown.status).toBe(409);
    expect(unknown.body).toEqual({ error: 'request.unavailable' });
    expect((await api(b, 'post', `/requests/${id}/decline`)).status).toBe(200);
    sameResponse(await api(b, 'post', `/requests/${id}/decline`), unknown);
    sameResponse(await api(c, 'post', `/requests/${id}/cancel`), unknown);
  });
});

describe('blocks, removal, mutes', () => {
  it('block removes everything both ways, shows the blocked person a normal Add that goes nowhere', async () => {
    const a = await mk('blk_a');
    const b = await mk('blk_b');
    await befriend(a, b);
    await svc.cheer(a.u, b.label);
    await svc.cheer(b.u, a.label);
    await svc.block(a.u, b.label);
    expect(await friendNames(a)).toEqual([]);
    expect(await friendNames(b)).toEqual([]);
    expect(await q('SELECT 1 FROM friend_cheers')).toEqual([]);
    expect(await q(`SELECT 1 FROM feed_events WHERE type = 'cheered'`)).toEqual([]);
    expect((await api(a, 'post', '/search', { username: b.label })).body).toEqual({ found: false });
    expect((await api(b, 'post', '/search', { username: a.label })).body.found).toBe(true); // normal result
    await expect(svc.requestByUsername(b.u, a.label)).resolves.toEqual({ state: 'requested' });
    expect((await svc.requests(a.u)).received).toHaveLength(0);
    expect((await svc.requests(b.u)).sent).toHaveLength(1);
    await expect(svc.profile(b.u, a.label)).rejects.toMatchObject({ status: 404 });
    expect((await svc.blocks(a.u)).map((x) => x.username)).toEqual([b.label]);
    await svc.unblock(a.u, b.label);
    expect(await svc.blocks(a.u)).toEqual([]);
    expect(await friendNames(a)).toEqual([]); // unblock restores nothing
  });

  it('a block that lands after the send looked still makes the request a shadow (re-checked under the locks)', async () => {
    const a = await mk('rc_a');
    const b = await mk('rc_b');
    await q(`INSERT INTO friend_blocks (blocker, blocked, created_at) VALUES ($1, $2, 1)`, [b.u.id, a.u.id]);
    // what requestTo would have sent if the block had not been there yet when it looked
    await repo.insertRequest({ ok: true, id: 'fr_race', sender: a.u.id, receiver: b.u.id, shadow: null, via: 'search', now: Date.now() });
    expect(await q(`SELECT shadow, shadow_reason FROM friend_requests WHERE id = 'fr_race'`)).toEqual([{ shadow: true, shadow_reason: 'blocked' }]);
    expect((await svc.requests(b.u)).received).toHaveLength(0);
  });

  it('blocking a pending sender hides the row but the sender still sees "requested"', async () => {
    const a = await mk('bp_a');
    const b = await mk('bp_b');
    await svc.requestByUsername(a.u, b.label);
    await svc.block(b.u, a.label);
    expect((await svc.requests(b.u)).received).toHaveLength(0);
    expect((await svc.requests(a.u)).sent).toHaveLength(1);
    await expect(svc.block(b.u, 'nobody_here')).rejects.toMatchObject({ status: 404 });
  });

  it('remove drops the friendship and cheers; a renewed friendship shows no older events; mute is one-sided', async () => {
    const a = await mk('rm_a');
    const b = await mk('rm_b');
    const t = Date.now();
    await befriend(a, b, t);
    await repo.addFeedEvent(b.u.id, 'lesson', { lesson: 3 }, '2026-01-01', t + 1000);
    expect((await svc.feed(a.u, undefined, t + 2000)).items).toHaveLength(1);
    await svc.setMute(a.u, b.label, true);
    expect((await svc.feed(a.u, undefined, t + 2000)).items).toHaveLength(0);
    expect((await svc.friends(a.u))[0].muted).toBe(true);
    await svc.setMute(a.u, b.label, false);
    await svc.cheer(a.u, b.label);
    await svc.removeFriend(a.u, b.label);
    expect(await friendNames(b)).toEqual([]);
    expect(await q('SELECT 1 FROM friend_cheers')).toEqual([]);
    await befriend(a, b, t + 5000);
    expect((await svc.feed(a.u, undefined, t + 6000)).items).toHaveLength(0); // the old lesson event stays hidden
    await repo.addFeedEvent(b.u.id, 'lesson', { lesson: 4 }, '2026-01-01', t + 7000);
    expect((await svc.feed(a.u, undefined, t + 8000)).items).toHaveLength(1);
  });
});

describe('friend profile', () => {
  it('is the same 404 for non-friend, pending, blocked, removed, unknown, malformed, former name, deleted and self', async () => {
    const me = await mk('pr_me');
    const stranger = await mk('pr_stranger');
    const pending = await mk('pr_pending');
    const blocked = await mk('pr_blocked');
    const removed = await mk('pr_removed');
    const renamed = await mk('pr_old');
    const deleted = await mk('pr_deleted');
    await svc.requestByUsername(pending.u, me.label);
    await befriend(blocked, me);
    await svc.block(me.u, blocked.label);
    await befriend(removed, me);
    await svc.removeFriend(me.u, removed.label);
    await befriend(renamed, me);
    const oldName = renamed.label;
    await svc.setUsername(renamed.u, 'pr_new_name', Date.now() + 40 * DAY);
    await svc.removeFriend(me.u, 'pr_new_name');
    await befriend(deleted, me);
    await users.deleteUser(deleted.u.id);
    const friend = await mk('pr_friend');
    await befriend(friend, me);

    const shapes = [];
    for (const n of [stranger.label, pending.label, blocked.label, removed.label, 'nobody_here', '%%', oldName, deleted.label, me.label]) {
      const r = await api(me, 'get', `/people/${encodeURIComponent(n)}`);
      expect(r.status, n).toBe(404);
      shapes.push(r);
    }
    for (const r of shapes) sameResponse(r, shapes[0]);
    expect(shapes[0].body).toEqual({ error: 'not_found' });
    const ok = await api(me, 'get', `/people/${friend.label}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ username: friend.label, name: friend.u.displayName, level: 1, totalXp: 0, streak: 0, weeklyXp: 0 });
    expect(JSON.stringify(ok.body)).not.toContain(friend.u.id);
  });

  it('follows the visibility table: Hide hides the streak, League off hides weekly XP, level and XP stay', async () => {
    const me = await mk('vis_me');
    const f = await mk('vis_f');
    await befriend(f, me);
    await repo.addXp(f.u.id, '2026-01-01', 120, Date.now());
    await svc.updateSettings(f.u, { hideActivity: true, leagueOn: false });
    const p = await svc.profile(me.u, f.label);
    expect(p).toMatchObject({ level: 2, totalXp: 120 });
    expect(p).not.toHaveProperty('streak');
    expect(p).not.toHaveProperty('weeklyXp');
    expect(p).not.toHaveProperty('email');
    expect((await svc.friends(me.u))[0]).not.toHaveProperty('streak');
  });
});

describe('cheers and feed', () => {
  it('one cheer per friend per day, 20 a day, removable until midnight, one received entry per day', async () => {
    const me = await mk('ch_me');
    const f = await mk('ch_f');
    await befriend(me, f);
    expect(await svc.profile(me.u, f.label)).toMatchObject({ cheered: false });
    await svc.cheer(me.u, f.label);
    expect(await svc.profile(me.u, f.label)).toMatchObject({ cheered: true }); // the profile button reflects today's cheer
    await svc.cheer(me.u, f.label); // same cheer: nothing doubles
    expect(await q('SELECT 1 FROM friend_cheers')).toHaveLength(1);
    expect((await svc.feed(f.u, undefined)).items.map((i) => [i.type, i.count])).toEqual([['cheered', 1]]);
    await svc.uncheer(me.u, f.label);
    expect(await q('SELECT 1 FROM friend_cheers')).toHaveLength(0);
    expect((await svc.feed(f.u, undefined)).items).toHaveLength(0);
    await svc.cheer(me.u, f.label);
    await svc.uncheer(me.u, f.label);
    await svc.cheer(me.u, f.label);
    expect(await q(`SELECT 1 FROM feed_events WHERE type = 'cheered'`)).toHaveLength(1);

    const many = await mk('ch_many');
    const ids = await bulk('ch_', 20);
    await befriendBulk(many.u.id, ids);
    await q(`INSERT INTO friend_cheers (from_user, to_user, day, created_at) SELECT $1, x, $2, 1 FROM unnest($3::text[]) x`, [many.u.id, (await import('@api/common/db-util')).todayKey(), ids]);
    const extra = await mk('ch_extra');
    await befriend(many, extra);
    await expect(svc.cheer(many.u, extra.label)).rejects.toMatchObject({ status: 429, message: 'cheer.limit' });
    await svc.uncheer(many.u, `u${ids[0]}`); // frees one
    await expect(svc.cheer(many.u, extra.label)).resolves.toEqual({ cheered: true });
    await expect(svc.cheer(many.u, 'nobody_here')).rejects.toMatchObject({ status: 404 });
  });

  it('drops events past 30 days, collapses per friend/type/day, hides Hide friends, pages by 20 with a cursor', async () => {
    const me = await mk('fd_me');
    const f = await mk('fd_f');
    const g = await mk('fd_g');
    await befriend(f, me);
    await befriend(g, me);
    await q('UPDATE friendships SET created_at = 1');
    const now = Date.now();
    await repo.addFeedEvent(f.u.id, 'lesson', { n: 1 }, '2026-01-01', now - 31 * DAY);
    await repo.addFeedEvent(f.u.id, 'lesson', { n: 2 }, '2026-01-02', now - 29 * DAY);
    await repo.addFeedEvent(f.u.id, 'lesson', { n: 3 }, '2026-01-02', now - 29 * DAY + 1000);
    const items = (await svc.feed(me.u, undefined, now)).items;
    expect(items).toHaveLength(1); // the 31-day-old one is dropped, the two same-day lessons collapse
    expect(items[0]).toMatchObject({ type: 'lesson', count: 2, actor: { username: f.label }, cheered: false });
    await svc.updateSettings(f.u, { hideActivity: true });
    expect((await svc.feed(me.u, undefined, now)).items).toHaveLength(0);
    await svc.updateSettings(f.u, { hideActivity: false });
    for (let i = 0; i < 25; i++) await repo.addFeedEvent(g.u.id, 'lesson', { n: i }, `2026-02-${String(i + 1).padStart(2, '0')}`, now - i * 1000 - 1000);
    const p1 = await svc.feed(me.u, undefined, now);
    expect(p1.items).toHaveLength(20);
    expect(p1.next).toBeTruthy();
    const p2 = await svc.feed(me.u, p1.next!, now);
    expect(p2.items).toHaveLength(6); // 5 left of g + f's collapsed one
    expect(p2.next).toBeNull();
    expect(new Set([...p1.items, ...p2.items].map((i) => i.at)).size).toBe(26);
    await repo.purgeFeed(now);
    expect((await q('SELECT 1 FROM feed_events WHERE created_at <= $1', [now - 30 * DAY])).length).toBe(0);
    await expect(svc.feed(me.u, 'garbage', now)).rejects.toMatchObject({ status: 400 });
  });
});

describe('league', () => {
  it('week is Monday-Sunday in Asia/Tashkent, whatever the device zone', () => {
    expect(weekStart('2026-01-04')).toBe('2025-12-29'); // a Sunday
    expect(weekStart('2026-01-05')).toBe('2026-01-05'); // a Monday
    expect(dayStartMs('2026-01-05', 'Asia/Tashkent')).toBe(Date.parse('2026-01-04T19:00:00Z'));
  });

  it('ranks me and my league friends: ties share a rank, A-Z within a tie, week boundary exact, League off hides me from them', async () => {
    const me = await mk('lg_me');
    const x = await mk('lg_x');
    const y = await mk('lg_y');
    const z = await mk('lg_z');
    await Promise.all([befriend(x, me), befriend(y, me), befriend(z, me)]);
    const sunday = Date.parse('2026-01-04T18:59:59Z'); // Sunday 23:59:59 in Tashkent
    const monday = Date.parse('2026-01-04T19:00:00Z');
    await repo.addXp(x.u.id, '2025-12-29', 50, sunday); // Monday of the week
    await repo.addXp(y.u.id, '2026-01-04', 50, sunday); // its Sunday
    await repo.addXp(z.u.id, '2026-01-05', 20, monday); // next week
    await repo.addXp(me.u.id, '2026-01-02', 80, sunday);
    const lg = await svc.league(me.u, sunday);
    expect(lg.weekStart).toBe('2025-12-29');
    expect(lg.rows.map((r) => [r.username, r.xp, r.rank])).toEqual([[me.label, 80, 1], [x.label, 50, 2], [y.label, 50, 2], [z.label, 0, 4]]);
    expect(lg.leader).toEqual({ kind: 'leading', names: [me.u.displayName] });
    expect(lg.endsAt).toBe(monday);
    expect(lg.endsIn).toBe('0h 0m');
    // one second later it is next week: only z has XP, and I had the last winner... no: z leads
    const next = await svc.league(me.u, monday);
    expect(next.weekStart).toBe('2026-01-05');
    expect(next.rows[0]).toMatchObject({ username: z.label, xp: 20, rank: 1 });
    // Monday, nobody has XP this week: last week's winner
    const monday2 = Date.parse('2026-01-11T19:00:00Z');
    const quiet = await svc.league(me.u, monday2);
    expect(quiet.leader.kind).toBe('last');
    expect(quiet.rows.every((r) => r.rank === null)).toBe(true);
    expect((await svc.league(me.u, Date.parse('2026-01-14T10:00:00Z'))).leader).toEqual({ kind: 'none', names: [] });

    await svc.updateSettings(y.u, { leagueOn: false });
    expect((await svc.league(me.u, sunday)).rows.map((r) => r.username)).not.toContain(y.label);
    const own = await svc.league(y.u, sunday);
    expect(own.hiddenSelf).toBe(true);
    expect(own.rows.map((r) => r.username)).toContain(y.label);
  });

  it('ties use name A-Z then id; pins my row beyond the top 30; all-zero has no ranks', async () => {
    expect(rankLeague([{ id: 'b', name: 'Zed', xp: 5 }, { id: 'a', name: 'Amy', xp: 5 }, { id: 'c', name: 'Bob', xp: 1 }]).map((r) => [r.name, r.rank])).toEqual([['Amy', 1], ['Zed', 1], ['Bob', 3]]);
    expect(rankLeague([{ id: 'b', name: 'Zed', xp: 0 }]).map((r) => r.rank)).toEqual([null]);
    const me = await mk('pin_me');
    const ids = await bulk('pin_', 35);
    await befriendBulk(me.u.id, ids);
    const today = (await import('@api/common/db-util')).todayKey();
    await q(`INSERT INTO xp_days (user_id, day, xp, updated_at) SELECT x, $2, 10, 1 FROM unnest($1::text[]) x`, [ids, today]);
    const lg = await svc.league(me.u);
    expect(lg.rows).toHaveLength(31);
    expect(lg.rows.at(-1)).toMatchObject({ me: true, rank: 36 });
  });

  it('caps a day at 300 XP', async () => {
    const a = await mk('cap_a');
    expect(await repo.addXp(a.u.id, '2026-03-01', 250, 1)).toBe(250);
    expect(await repo.addXp(a.u.id, '2026-03-01', 250, 2)).toBe(50);
    expect(await repo.addXp(a.u.id, '2026-03-01', 10, 3)).toBe(0);
  });
});

describe('invite link', () => {
  it('has a 128-bit code that is never stored; resolves, throttles, resets', async () => {
    const owner = await mk('inv_o');
    const { code } = await svc.invite(owner.u);
    expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect((await svc.invite(owner.u)).code).toBe(code); // one reusable link
    const stored = JSON.stringify(await q('SELECT * FROM friend_profiles WHERE user_id = $1', [owner.u.id]));
    expect(stored).not.toContain(code);
    expect((await q('SELECT invite_hash FROM friend_profiles WHERE user_id = $1', [owner.u.id]))[0].invite_hash).toMatch(/^[0-9a-f]{64}$/);

    const visitor = await mk('inv_v');
    expect(await svc.resolveInvite(visitor.u, code)).toEqual({ valid: true });
    const typo = code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A');
    expect(await svc.resolveInvite(visitor.u, typo)).toEqual({ valid: false });
    await expect(svc.requestByInvite(visitor.u, typo)).rejects.toMatchObject({ status: 404, message: 'invite.bad' });

    expect(await svc.requestByInvite(visitor.u, code)).toEqual({ state: 'requested', inviter: { name: owner.u.displayName, avatarColor: 0 } });
    expect((await svc.requests(owner.u)).received[0]).toMatchObject({ username: visitor.label, via: 'link' });
    expect(await friendNames(owner)).toEqual([]); // nothing is accepted until the inviter accepts
    await expect(svc.requestByInvite(owner.u, code)).resolves.toMatchObject({ state: 'self' });

    // blocked visitor: same answer, nothing for the inviter
    const bl = await mk('inv_b');
    await befriend(bl, owner);
    await svc.block(owner.u, bl.label);
    await expect(svc.requestByInvite(bl.u, code)).resolves.toEqual({ state: 'requested', inviter: { name: owner.u.displayName, avatarColor: 0 } });
    expect((await svc.requests(owner.u)).received.map((r) => r.username)).toEqual([visitor.label]);

    // 10 an hour: the 11th (and later) Add is silently dropped
    for (let i = 0; i < 12; i++) await svc.requestByInvite((await mk(`inv_t${i}`)).u, code);
    // attempts 1-10 count (visitor, the owner's own, the blocked one, then 7 more); the rest reach nobody
    expect((await svc.requests(owner.u)).received).toHaveLength(8);
    await svc.requestByInvite((await mk('inv_late')).u, code);
    expect((await svc.requests(owner.u)).received).toHaveLength(8);

    // reset: old code dies at once, counters clear, the new link works
    const fresh = (await svc.invite(owner.u, true)).code;
    expect(fresh).not.toBe(code);
    expect(await svc.resolveInvite(visitor.u, code)).toEqual({ valid: false });
    expect(await svc.resolveInvite(visitor.u, fresh)).toEqual({ valid: true });
    const next = await mk('inv_after');
    await svc.requestByInvite(next.u, fresh);
    expect((await svc.requests(owner.u)).received.map((r) => r.username)).toContain(next.label);
  });

  it('survives a rotated INVITE_SECRET: the shown link is re-issued and works', async () => {
    const owner = await mk('rot_o');
    const { code } = await svc.invite(owner.u);
    process.env.INVITE_SECRET = 'rotated-secret-for-the-test-0123456789abcdef';
    try {
      const next = (await svc.invite(owner.u)).code;
      expect(next).not.toBe(code);
      expect((await svc.invite(owner.u)).code).toBe(next); // stable afterwards
      const v = await mk('rot_v');
      expect(await svc.resolveInvite(v.u, next)).toEqual({ valid: true });
      expect(await svc.resolveInvite(v.u, code)).toEqual({ valid: false });
    } finally {
      delete process.env.INVITE_SECRET;
    }
  });

  it('a failed secret lookup is not cached', async () => {
    const real = repo.inviteSecret.bind(repo);
    (svc as unknown as { secret?: string }).secret = undefined;
    repo.inviteSecret = async () => { throw new Error('db down'); };
    const owner = await mk('nc_o');
    await expect(svc.invite(owner.u)).rejects.toThrow('db down');
    repo.inviteSecret = real;
    await expect(svc.invite(owner.u)).resolves.toHaveProperty('code');
  });

  it('reports edge cases and eligibility', async () => {
    const owner = await mk('ie_o');
    const { code } = await svc.invite(owner.u);
    const friend = await mk('ie_f');
    await befriend(friend, owner);
    await expect(svc.requestByInvite(friend.u, code)).resolves.toMatchObject({ state: 'already' });
    await expect(svc.requestByInvite((await mk('ie_u', { verified: false })).u, code)).rejects.toMatchObject({ message: 'request.verify' });
    await expect(svc.requestByInvite((await mk('ie_y', { ageMs: 1000 })).u, code)).rejects.toMatchObject({ message: 'invite.wait' });
    const hidden = await mk('ie_h');
    await svc.updateSettings(hidden.u, { find: 'none' });
    const hc = (await svc.invite(hidden.u)).code;
    await svc.requestByInvite(await mk('ie_x').then((p) => p.u), hc);
    expect((await svc.requests(hidden.u)).received).toHaveLength(1); // "No one" does not stop an invite Add
    // a deleted inviter's link is dead
    const gone = await mk('ie_g');
    const gc = (await svc.invite(gone.u)).code;
    await users.deleteUser(gone.u.id);
    expect(await svc.resolveInvite(owner.u, gc)).toEqual({ valid: false });
  });
});

describe('the HTTP surface', () => {
  it('needs a session and sends private, no-store on every answer', async () => {
    const me = await mk('hd_me');
    const stranger = await mk('hd_s');
    const noAuth = await http().get('/api/friends/me');
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers['cache-control']).toBe('private, no-store');
    const calls = [
      await api(me, 'get', '/me'), await api(me, 'get', '/people'), await api(me, 'get', '/feed'), await api(me, 'get', '/league'),
      await api(me, 'get', '/requests'), await api(me, 'get', '/invite'), await api(me, 'get', `/people/${stranger.label}`),
      await api(me, 'post', '/search', { username: 'nobody_here' }), await api(me, 'post', '/search', {}), await api(me, 'post', '/username/check', { username: 'free_name' }),
    ];
    expect(calls.map((c) => c.status)).toEqual([200, 200, 200, 200, 200, 200, 404, 200, 400, 200]);
    for (const c of calls) expect(c.headers['cache-control']).toBe('private, no-store');
    expect((await http().get('/api/state')).headers['cache-control']).toBe('no-store'); // the rest of the API is unchanged
  });

  it('reports why a person is not eligible, counts the badge, and keeps the daily cron alive when friends fail', async () => {
    const ok = await mk('el_ok');
    const unverified = await mk('el_v', { verified: false });
    const young = await mk('el_y', { ageMs: 1000 });
    const e = async (p: P) => (await api(p, 'get', '/me')).body;
    expect(await e(ok)).toMatchObject({ eligible: true, eligibility: 'ok' });
    expect(await e(unverified)).toMatchObject({ eligible: false, eligibility: 'verify' });
    expect(await e(young)).toMatchObject({ eligible: false, eligibility: 'wait' });

    await svc.requestByUsername(ok.u, young.label).catch(() => undefined);
    const friend = await mk('el_f');
    await svc.requestByUsername(friend.u, ok.label);
    const badge = await api(ok, 'get', '/badge');
    expect(badge.body).toEqual({ incoming: 1 });
    expect(badge.headers['cache-control']).toBe('private, no-store');
    expect((await http().get('/api/friends/badge')).status).toBe(401);

    process.env.CRON_SECRET = 'cron-test';
    const real = svc.runDaily.bind(svc);
    svc.runDaily = async () => { throw new Error('boom'); };
    try {
      const r = await http().get('/api/cron/daily').set('Authorization', 'Bearer cron-test');
      expect(r.status).toBe(200);
      expect(r.body.friends ?? r.body.data?.friends).toMatchObject({ error: 'boom' });
    } finally {
      svc.runDaily = real;
      delete process.env.CRON_SECRET;
    }
  });

  it('gates the friends features behind a username', async () => {
    const nameless = await mk('gate', { username: null });
    expect((await api(nameless, 'get', '/people')).body).toEqual({ error: 'username.gate' });
    expect((await api(nameless, 'get', '/me')).status).toBe(200);
  });

  it('a user with no friends never receives another person\'s data; new endpoints never carry class members or old cheers', async () => {
    const loner = await mk('lone');
    const others = [await mk('oth_a'), await mk('oth_b'), await mk('oth_c')];
    await befriend(others[0], others[1]);
    await svc.requestByUsername(others[2].u, others[0].label);
    await repo.addXp(others[0].u.id, '2026-01-01', 99, Date.now());
    await repo.addFeedEvent(others[0].u.id, 'lesson', {}, '2026-01-01', Date.now());
    await app.get(CheersRepository).sendCheer(others[1].u.id, loner.u.id, 'keep_going' as never, loner.u.courseId).catch(() => undefined); // the old class cheer
    await q(`INSERT INTO cheers (id, from_user, to_user, kind, day, created_at) VALUES ('old1', $1, $2, 'x', '2026-01-01', 1) ON CONFLICT DO NOTHING`, [others[1].u.id, loner.u.id]);

    const secrets = others.flatMap((o) => [o.label, o.u.displayName, o.u.id, o.u.email]);
    const paths = ['/me', '/people', '/requests', '/feed', '/league', '/declined', '/blocks', '/invite'];
    for (const p of paths) {
      const r = await api(loner, 'get', p);
      expect(r.status, p).toBe(200);
      for (const s of secrets) expect(r.text, `${p} leaks ${s}`).not.toContain(s);
      expect(r.text, p).not.toMatch(/"(members|cheers|classLesson|inClass)"/);
    }
    for (const o of others) {
      expect((await api(loner, 'get', `/people/${o.label}`)).status).toBe(404);
      expect((await api(loner, 'put', `/people/${o.label}/cheer`)).status).toBe(404);
      expect((await api(loner, 'delete', `/people/${o.label}`)).status).toBe(404);
      expect((await api(loner, 'post', '/blocks', { username: o.label })).status).toBe(404);
    }
    expect((await api(loner, 'get', '/league')).body.rows).toHaveLength(1);
  });

  it('a deleted account vanishes from every list and its invite link dies', async () => {
    const me = await mk('del_me');
    const f = await mk('del_f');
    const p = await mk('del_p');
    await befriend(f, me);
    await svc.requestByUsername(p.u, me.label);
    await repo.addXp(f.u.id, '2026-01-01', 10, Date.now());
    const { code } = await svc.invite(f.u);
    await users.deleteUser(f.u.id);
    await users.deleteUser(p.u.id);
    expect(await friendNames(me)).toEqual([]);
    expect((await svc.requests(me.u)).received).toHaveLength(0);
    expect((await svc.league(me.u)).rows).toHaveLength(1);
    expect(await svc.resolveInvite(me.u, code)).toEqual({ valid: false });
  });
});
