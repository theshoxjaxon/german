import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { shiftDay, streakFrom } from '@/lib/stats';
import { fail, tooMany } from '@api/common/http-errors';
import { RateLimiter } from '@api/common/rate-limit.service';
import { RequestContext } from '@api/common/request-context.service';
import { TIMEZONE, todayKey } from '@api/common/db-util';
import type { UserRow } from '@api/users/users.repository';
import { FriendsRepository, newId, type Friend, type Profile, type SendContext, type ShadowReason } from './friends.repository';
import { compactLeft, DAY_MS, dayStartMs, declineBarMs, isReservedUsername, LIMITS, levelFor, parseDisplayName, parseUsername, rankLeague, weekStart } from './friends.rules';

const HOUR = 3_600_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const notFound = () => fail(404, 'not_found'); // the one shape every "not a friend / not found" answer uses
export const INVITE_COOKIE = 'kk_invite';
const DEVICE_COOKIE = 'kk_dev';

/**
 * HOOK for the next phase: an invisible proof-of-work challenge (CAPTCHA fallback) for a client that
 * has passed the free allowance of searches or username checks (spec 6.5). Phase 1 only slows such a
 * client down (see FriendsService.limits); this is where the challenge is verified and rejected
 * with a 428-style error when it is missing or wrong. `ipHits` is the count this hour, `scope` which endpoint.
 */
export async function requireProofOfWork(_scope: 'search' | 'pick', _ipHits: number): Promise<void> {}

export type RequestState = 'requested' | 'friends' | 'already' | 'self';

@Injectable()
export class FriendsService implements OnModuleInit {
  /** The least time a request/search handler takes, so timing never tells a real case from a shadow one (spec 7.4). */
  floorMs: number = LIMITS.handlerFloorMs;
  private secret?: string; // the settings-kept fallback secret, once read (never a failure)

  constructor(
    private readonly repo: FriendsRepository,
    private readonly limiter: RateLimiter,
    private readonly ctx: RequestContext,
  ) {}

  /** Without INVITE_SECRET the codes hang on a secret kept in the database: it works, but the env var is the real setting. */
  onModuleInit() {
    if (process.env.NODE_ENV === 'production' && !process.env.INVITE_SECRET) {
      new Logger('Friends').warn('INVITE_SECRET is not set: invite codes use a secret kept in the database. Set it (32+ random bytes, see .env.example).');
    }
  }

  /** Run a handler and hold its answer (success or error) to the floor. */
  private async paced<T>(fn: () => Promise<T>): Promise<T> {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      const left = this.floorMs - (performance.now() - t0);
      if (left > 0) await sleep(left);
    }
  }

  private eligible = (u: UserRow, now: number) => u.emailVerified && now - u.createdAt >= DAY_MS;
  /** Why not, for the UI: the email first, then the 24 hour wait. */
  private eligibility = (u: UserRow, now: number): 'ok' | 'verify' | 'wait' => (!u.emailVerified ? 'verify' : now - u.createdAt < DAY_MS ? 'wait' : 'ok');

  /** Friends features wait for a username (the one-time picker). */
  private async gate(user: UserRow): Promise<Profile & { username: string }> {
    const p = await this.repo.profile(user.id);
    if (!p.username) throw fail(403, 'username.gate');
    return p as Profile & { username: string };
  }

  /* ---------- limits ---------- */

  /**
   * Per account and (for the first-username picker) per device, hard; per IP soft: a shared address
   * (a school, a mobile carrier's CGNAT) is slowed after its free allowance and refused only at a
   * ceiling no real group reaches. There is no global counter.
   */
  private async limits(user: UserRow, kind: 'search' | 'pick', now: number): Promise<void> {
    const perHour = kind === 'pick' ? LIMITS.pickPerHour : LIMITS.searchPerHour;
    if (!(await this.limiter.hit(`${kind}:acct:${user.id}`, perHour, HOUR, now))) throw tooMany('search.limit');
    if (kind === 'pick' && !this.ctx.none) {
      let device = this.ctx.cookie(DEVICE_COOKIE);
      if (!device) {
        device = randomBytes(16).toString('base64url');
        this.ctx.setCookie(DEVICE_COOKIE, device, { maxAgeSeconds: 365 * 86_400 });
      }
      if (!(await this.limiter.hit(`pick:dev:${device}`, LIMITS.pickPerHour, HOUR, now))) throw tooMany('search.limit');
    }
    const free = kind === 'pick' ? LIMITS.pickIpFree : LIMITS.searchIpFree;
    // The IP key is the same value the rest of the app uses (X-Forwarded-For, forgeable unless the proxy overwrites it).
    // The delay below only ever holds back the request that is being made now (never a stored penalty on that
    // address) and is capped at 2 s. Residual: someone who forges another address bumps that address's hourly
    // counter, so its real users may meet a short delay (at most 2 s) once the count passes the free allowance;
    // each forged hit still costs the forger one of their own per-account hits, and the ceiling is far above real use.
    const hits = await this.limiter.count(`${kind}:ip:${this.ctx.clientIp()}`, HOUR, now);
    if (hits > LIMITS.ipCeiling) throw tooMany('search.limit');
    if (hits > free) {
      await requireProofOfWork(kind === 'pick' ? 'pick' : 'search', hits);
      await sleep(Math.min(2000, (hits - free) * 20));
    }
  }

  /* ---------- profile, username ---------- */

  async me(user: UserRow, now = Date.now()) {
    const p = await this.repo.profile(user.id);
    return {
      displayName: user.displayName, username: p.username, find: p.find, hideActivity: p.hideActivity, leagueOn: p.leagueOn, avatarColor: p.avatarColor,
      usernameChangeableAt: p.usernameSetAt ? p.usernameSetAt + LIMITS.usernameChangeMs : null,
      eligible: this.eligible(user, now), eligibility: this.eligibility(user, now),
    };
  }

  /** The Friends tab badge: real requests waiting. */
  async badge(user: UserRow, now = Date.now()) {
    await this.gate(user);
    return { incoming: await this.repo.incomingCount(user.id, now) };
  }

  async updateSettings(user: UserRow, s: { find?: 'all' | 'none'; hideActivity?: boolean; leagueOn?: boolean; avatarColor?: number; displayName?: string }, now = Date.now()) {
    if (s.displayName !== undefined) {
      const name = parseDisplayName(s.displayName);
      if (!name) throw fail(400, 'name.invalid');
      if (name !== user.displayName) {
        if (!(await this.limiter.hit(`dn:${user.id}:${todayKey(now)}`, LIMITS.nameChangesPerDay, DAY_MS, now))) throw tooMany('generic.error');
        await this.repo.setDisplayName(user.id, name, now);
      }
    }
    await this.repo.updateSettings(user.id, s);
    return this.me({ ...user, displayName: await this.repo.displayName(user.id) }, now);
  }

  /** Taken for every reason alike (in use, reserved word, cooling down, "No one"): one answer. */
  private async taken(lower: string, me: string, now: number): Promise<boolean> {
    const used = await this.repo.usernameTaken(lower, me, now);
    return used || isReservedUsername(lower);
  }

  async usernameAvailable(user: UserRow, raw: unknown, now = Date.now()) {
    return this.paced(async () => {
      const prof = await this.repo.profile(user.id);
      if (prof.username && !this.eligible(user, now)) throw fail(403, 'username.locked');
      await this.limits(user, prof.username ? 'search' : 'pick', now);
      const v = parseUsername(raw);
      if (!v) throw fail(400, 'username.invalid');
      return { available: !(await this.taken(v.lower, user.id, now)) };
    });
  }

  async setUsername(user: UserRow, raw: unknown, now = Date.now()) {
    return this.paced(async () => {
      const prof = await this.repo.profile(user.id);
      if (prof.username && !this.eligible(user, now)) throw fail(403, 'username.locked');
      await this.limits(user, prof.username ? 'search' : 'pick', now);
      const v = parseUsername(raw);
      if (!v) throw fail(400, 'username.invalid');
      const same = prof.username?.toLowerCase() === v.lower; // only the capitals change: always fine
      if (!same) {
        if (prof.username && prof.usernameSetAt && now - prof.usernameSetAt < LIMITS.usernameChangeMs) throw tooMany('username.changeLimit');
        if (await this.taken(v.lower, user.id, now)) throw fail(409, 'username.taken');
      }
      if ((await this.repo.setUsername(user.id, v.username, v.lower, now)) === 'taken') throw fail(409, 'username.taken');
      return { username: v.username };
    });
  }

  /* ---------- search and requests ---------- */

  /** Exact @username only. Every case that must not be told apart answers `{ found: false }`. */
  async search(user: UserRow, raw: unknown, now = Date.now()) {
    return this.paced(async () => {
      await this.gate(user);
      if (!this.eligible(user, now)) throw fail(403, 'search.locked');
      await this.limits(user, 'search', now);
      const v = parseUsername(raw);
      const target = v ? await this.repo.byHandle(v.lower) : null;
      const rel = await this.repo.relation(user.id, target?.id ?? '', now); // always asked, hit or miss
      if (!target) return { found: false as const };
      if (target.id === user.id) return { found: true as const, name: target.name, avatarColor: target.avatarColor, relation: 'self' as const };
      const known = rel === 'friend' || rel === 'pending-in' || rel === 'pending-out';
      if (rel === 'blocked' || (target.find === 'none' && !known)) return { found: false as const };
      return { found: true as const, name: target.name, avatarColor: target.avatarColor, relation: rel };
    });
  }

  private barActive(c: SendContext, now: number): boolean {
    return !c.allowed && c.lastDeclineAt != null && now - c.lastDeclineAt < declineBarMs(c.declineCount);
  }

  /**
   * The state machine for a request from `user` to `target` (null: nobody to ask). Whatever happens to
   * a new request (stored for real, stored as a shadow, or dropped) runs the same three queries and
   * answers the same `requested`. Errors depend on the sender alone. The crossing rules of 7.2 live here.
   */
  private async requestTo(user: UserRow, target: { id: string } | null, via: 'search' | 'link', forceShadow: boolean, now: number): Promise<RequestState> {
    const targetId = target?.id ?? '';
    if (targetId === user.id) return 'self';
    await this.repo.expirePair(user.id, targetId, now);
    const c = await this.repo.sendContext(user.id, targetId, now, dayStartMs(todayKey(now), TIMEZONE));
    let state: RequestState = 'requested';
    let ok = false;
    let shadow: ShadowReason | null = null;
    if (targetId && c.friends) state = 'already';
    else if (targetId && c.mine) state = 'requested'; // asked already: nothing to add
    else {
      let crossed = false;
      if (targetId && c.theirs) {
        // Crossing: their real request to me is open, so both become friends at once
        const r = await this.repo.accept(c.theirs, user.id, now);
        if (r === 'full') throw fail(409, 'friends.full');
        if (r === 'ok') { state = 'friends'; crossed = true; }
        // else their side is full or the request just went: mine is stored as a normal pending request below,
        // so the Sent list shows it and the answer stays "requested"
      }
      if (!crossed) {
        if (c.myFriends >= LIMITS.friends) throw fail(409, 'friends.full');
        if (c.outgoing >= LIMITS.outgoing) throw tooMany('request.pendingLimit');
        if (c.today >= LIMITS.perDay) throw tooMany('request.limit');
        ok = targetId !== '';
        // The reason is kept so that Allow can lift only a silence the receiver's own decline caused. Order = precedence.
        if (c.blocked) shadow = 'blocked';
        else if (forceShadow) shadow = 'invite_throttle';
        else if (c.incoming >= LIMITS.incoming) shadow = 'inbox_full';
        else if (c.prior > LIMITS.reRequests) shadow = 'rerequest_cap'; // spec 6.5: the first request and 3 re-requests are real; the next is silent
        else if (c.lastCancelAt != null && now - c.lastCancelAt < LIMITS.cancelWaitMs) shadow = 'cancel_wait';
        else if (this.barActive(c, now)) shadow = 'decline_bar';
        if (c.theirs) shadow = null; // crossing against a full or vanished request: a normal one
      }
    }
    if (state !== 'friends' && (await this.repo.insertRequest({ ok, id: newId('fr'), sender: user.id, receiver: targetId, shadow, via, now })) === 'outgoing') throw tooMany('request.pendingLimit');
    return state;
  }

  async requestByUsername(user: UserRow, raw: unknown, now = Date.now()) {
    return this.paced(async () => {
      await this.gate(user);
      if (!user.emailVerified) throw fail(403, 'request.verify');
      if (!this.eligible(user, now)) throw fail(403, 'search.locked');
      const v = parseUsername(raw);
      const found = v ? await this.repo.byHandle(v.lower) : null;
      // "No one" hides a person from this path too: it behaves as an unknown name, not as a refusal
      const target = found && (found.find === 'all' || found.id === user.id) ? found : null;
      return { state: await this.requestTo(user, target, 'search', false, now) };
    });
  }

  /** Add through an invite link: normal request, whatever the inviter's find setting; throttled per link (shadow beyond it). */
  async requestByInvite(user: UserRow, rawCode: unknown, now = Date.now()) {
    return this.paced(async () => {
      await this.gate(user);
      if (!user.emailVerified) throw fail(403, 'request.verify');
      if (!this.eligible(user, now)) throw fail(403, 'invite.wait');
      const code = typeof rawCode === 'string' && rawCode ? rawCode.slice(0, 64) : (this.ctx.cookie(INVITE_COOKIE) ?? '').slice(0, 64);
      const hash = sha256(code);
      const inviter = await this.repo.inviterByHash(hash);
      if (!inviter || !safeEqual(inviter.hash, hash)) throw fail(404, 'invite.bad');
      const hour = await this.limiter.count(`invite:h:${hash}`, HOUR, now);
      const day = await this.limiter.count(`invite:d:${hash}`, DAY_MS, now);
      const state = await this.requestTo(user, inviter, 'link', hour > LIMITS.inviteHour || day > LIMITS.inviteDay, now);
      if (state !== 'self' && !this.ctx.none) this.ctx.clearCookie(INVITE_COOKIE);
      return { state, inviter: { name: inviter.name, avatarColor: inviter.avatarColor } };
    });
  }

  async requests(user: UserRow, now = Date.now()) {
    await this.gate(user);
    const [received, sent] = await Promise.all([this.repo.received(user.id, now), this.repo.sent(user.id, now)]);
    return {
      received: received.map((r) => ({ id: r.requestId, name: r.name, username: r.username, avatarColor: r.avatarColor, via: r.via, at: r.at })),
      sent: sent.map((r) => ({ id: r.requestId, name: r.name, avatarColor: r.avatarColor, via: r.via, at: r.at })),
      incomingCount: received.length,
      incomingFull: received.length >= LIMITS.incoming,
    };
  }

  /** Accept, decline and cancel answer the same way for an unknown id, a decided one and a shadow. */
  private async decide(user: UserRow, run: () => Promise<'ok' | 'unavailable' | 'full'>) {
    return this.paced(async () => {
      await this.gate(user);
      const r = await run();
      if (r === 'full') throw fail(409, 'friends.full');
      if (r === 'unavailable') throw fail(409, 'request.unavailable');
      return { ok: true };
    });
  }
  accept = (user: UserRow, id: string, now = Date.now()) => this.decide(user, () => this.repo.accept(id, user.id, now));
  decline = (user: UserRow, id: string, now = Date.now()) => this.decide(user, () => this.repo.decline(id, user.id, now));
  cancel = (user: UserRow, id: string, now = Date.now()) => this.decide(user, () => this.repo.cancel(id, user.id, now));

  /* ---------- friends, blocks, mutes, declined ---------- */

  async friends(user: UserRow, now = Date.now()) {
    await this.gate(user);
    const list = await this.repo.friends(user.id);
    const today = todayKey(now);
    const days = await this.repo.studyDays(list.filter((f) => !f.hideActivity).map((f) => f.id), shiftDay(today, -400));
    // ponytail: a streak is counted over the last 400 days; longer ones show as 400
    return list.map((f) => ({
      username: f.username, name: f.name, avatarColor: f.avatarColor, since: f.since, muted: f.muted,
      ...(f.hideActivity ? {} : { streak: streakFrom(days.get(f.id) ?? new Set(), today) }),
    }));
  }

  private async friend(user: UserRow, raw: unknown): Promise<Friend> {
    await this.gate(user);
    const v = parseUsername(raw);
    const f = await this.repo.friendByHandle(user.id, v?.lower ?? '');
    if (!f) throw notFound();
    return f;
  }

  /** A friend's profile. Anyone who is not an accepted friend, for any reason, gets the one identical 404. */
  async profile(user: UserRow, raw: unknown, now = Date.now()) {
    return this.paced(async () => {
      const f = await this.friend(user, raw);
      const today = todayKey(now);
      const start = weekStart(today);
      const [total, week, days, cheered] = await Promise.all([
        this.repo.totalXp(f.id), this.repo.xpBetween([f.id], start, shiftDay(start, 6)), this.repo.studyDays([f.id], shiftDay(today, -400)),
        this.repo.cheeredToday(user.id, today),
      ]);
      return {
        username: f.username, name: f.name, avatarColor: f.avatarColor, since: f.since, muted: f.muted,
        level: levelFor(total), totalXp: total, cheered: cheered.has(f.id),
        ...(f.hideActivity ? {} : { streak: streakFrom(days.get(f.id) ?? new Set(), today) }),
        ...(f.leagueOn ? { weeklyXp: week.get(f.id) ?? 0 } : {}),
        achievements: [] as string[], // phase 2: needs lesson progress
      };
    });
  }

  async removeFriend(user: UserRow, raw: unknown) {
    await this.repo.removeFriend(user.id, (await this.friend(user, raw)).id);
  }
  async setMute(user: UserRow, raw: unknown, muted: boolean) {
    await this.repo.setMute(user.id, (await this.friend(user, raw)).id, muted);
  }

  async block(user: UserRow, raw: unknown, now = Date.now()) {
    await this.gate(user);
    const v = parseUsername(raw);
    const id = v ? await this.repo.blockable(user.id, v.lower, now) : null;
    if (!id) throw notFound();
    await this.repo.block(user.id, id, now);
  }
  async unblock(user: UserRow, raw: unknown) {
    const v = parseUsername(raw);
    if (v) await this.repo.unblock(user.id, v.lower); // answers the same whether or not there was a block
  }
  blocks = (user: UserRow) => this.repo.blocks(user.id);

  async declined(user: UserRow, now = Date.now()) {
    await this.gate(user);
    return (await this.repo.declined(user.id))
      .filter((d) => now - d.lastAt < declineBarMs(d.count))
      .map((d) => ({ username: d.username, name: d.name, avatarColor: d.avatarColor }));
  }
  async allow(user: UserRow, raw: unknown, now = Date.now()) {
    await this.gate(user);
    const v = parseUsername(raw);
    if (v) await this.repo.allow(user.id, v.lower, now);
  }

  /* ---------- cheers, feed, league ---------- */

  async cheer(user: UserRow, raw: unknown, now = Date.now()) {
    const f = await this.friend(user, raw);
    if ((await this.repo.cheer(user.id, f.id, todayKey(now), now)) === 'limit') throw tooMany('cheer.limit');
    return { cheered: true };
  }
  async uncheer(user: UserRow, raw: unknown, now = Date.now()) {
    await this.repo.uncheer(user.id, (await this.friend(user, raw)).id, todayKey(now));
    return { cheered: false };
  }

  async feed(user: UserRow, cursor: string | undefined, now = Date.now(), pageSize = 20) {
    await this.gate(user);
    const m = cursor ? /^(\d+)\.(\d+)$/.exec(cursor) : null;
    if (cursor && !m) throw fail(400, 'bad_request');
    const rows = await this.repo.feed(user.id, now, m ? { at: Number(m[1]), id: Number(m[2]) } : null, pageSize + 1);
    const page = rows.slice(0, pageSize);
    const ids = [...new Set(page.flatMap((r) => (r.actorId ? [r.actorId] : [])))];
    const [people, cheered] = await Promise.all([this.repo.people(ids), this.repo.cheeredToday(user.id, todayKey(now))]);
    const last = page.at(-1);
    return {
      items: page.map((r) => {
        const a = r.actorId ? people.get(r.actorId) : undefined;
        return {
          type: r.type, count: r.count, at: r.at, day: r.day, payload: r.type === 'cheered' ? {} : r.payload,
          actor: a ? { username: a.username, name: a.name, avatarColor: a.avatarColor } : null,
          ...(a && r.actorId ? { cheered: cheered.has(r.actorId) } : {}),
        };
      }),
      next: rows.length > pageSize && last ? `${last.at}.${last.lastId}` : null,
    };
  }

  /** Me and the friends who show in the league, this Tashkent week (Mon-Sun), ties sharing a rank. */
  async league(user: UserRow, now = Date.now()) {
    const me = await this.gate(user);
    const today = todayKey(now);
    const start = weekStart(today);
    const friends = (await this.repo.friends(user.id)).filter((f) => f.leagueOn);
    const ids = [user.id, ...friends.map((f) => f.id)];
    const xp = await this.repo.xpBetween(ids, start, shiftDay(start, 6));
    const rows = [
      { id: user.id, name: user.displayName, username: me.username, avatarColor: me.avatarColor, xp: xp.get(user.id) ?? 0, me: true },
      ...friends.map((f) => ({ id: f.id, name: f.name, username: f.username, avatarColor: f.avatarColor, xp: xp.get(f.id) ?? 0, me: false })),
    ];
    const ranked = rankLeague(rows);
    const list = ranked.slice(0, 30);
    const mine = ranked.find((r) => r.me)!;
    if (!list.includes(mine)) list.push(mine); // pinned below the top 30 with its true rank
    const strip = ({ id: _id, ...r }: (typeof ranked)[number]) => r;

    const names = (rs: typeof ranked) => rs.filter((r) => r.rank === 1).slice(0, 3).map((r) => r.name);
    let leader: { kind: 'leading' | 'last' | 'none'; names: string[] } = { kind: 'none', names: [] };
    if ((ranked[0]?.xp ?? 0) > 0) leader = { kind: 'leading', names: names(ranked) };
    else if (today === start) {
      // Monday, nobody has XP yet: last week's winner among those then in the league
      const prevStart = shiftDay(start, -7);
      const prev = await this.repo.xpBetween(ids, prevStart, shiftDay(start, -1));
      const lastRanked = rankLeague(rows.filter((r) => !r.me || me.leagueOn).map((r) => ({ ...r, xp: prev.get(r.id) ?? 0 })));
      if ((lastRanked[0]?.xp ?? 0) > 0) leader = { kind: 'last', names: names(lastRanked) };
    }
    const endsAt = dayStartMs(shiftDay(start, 7), TIMEZONE);
    return { weekStart: start, endsAt, endsIn: compactLeft(endsAt - now), leader, hiddenSelf: !me.leagueOn, alone: rows.length === 1, rows: list.map(strip) };
  }

  /* ---------- invite ---------- */

  private codeFor(secret: string, userId: string, nonce: string) {
    return createHmac('sha256', secret).update(`${userId}:${nonce}`).digest().subarray(0, 16).toString('base64url'); // 128 bits, 22 chars
  }
  /**
   * INVITE_SECRET (mandatory in production: 32+ random bytes, e.g. `openssl rand -base64 48`; see .env.example).
   * Without it a random secret kept in the settings table is used. Only a success is remembered.
   */
  private async inviteSecret(): Promise<string> {
    if (process.env.INVITE_SECRET) return process.env.INVITE_SECRET;
    return (this.secret ??= await this.repo.inviteSecret(randomBytes(32).toString('hex')));
  }

  /**
   * The personal invite code. It is never stored: the database keeps a random nonce and the SHA-256 of
   * the code, and the code is re-derived with the server secret. If the secret was rotated, the stored
   * hash no longer matches the derived code, so a new nonce is stored and the shown link stays live.
   */
  async invite(user: UserRow, regenerate = false, now = Date.now()) {
    const secret = await this.inviteSecret();
    const nonce = randomBytes(12).toString('base64url');
    const fresh = sha256(this.codeFor(secret, user.id, nonce));
    if (regenerate) {
      const old = await this.repo.regenerateInvite(user.id, nonce, fresh, now);
      if (old) await this.resetInviteCounters(old);
      return { code: this.codeFor(secret, user.id, nonce) };
    }
    let cur = await this.repo.ensureInvite(user.id, nonce, fresh, now);
    if (sha256(this.codeFor(secret, user.id, cur.nonce)) !== cur.hash) {
      const old = cur.hash;
      cur = (await this.repo.rotateInvite(user.id, old, nonce, fresh, now)) ?? (await this.repo.ensureInvite(user.id, nonce, fresh, now)); // null: another request rotated it first
      await this.resetInviteCounters(old);
    }
    return { code: this.codeFor(secret, user.id, cur.nonce) };
  }
  private resetInviteCounters = (hash: string) => Promise.all([this.limiter.reset(`invite:h:${hash}`), this.limiter.reset(`invite:d:${hash}`)]);

  /** Is this code a live link? Says nothing about who owns it. */
  async resolveInvite(user: UserRow, rawCode: unknown, now = Date.now()) {
    if (!(await this.limiter.hit(`invite:resolve:${user.id}`, 60, HOUR, now))) throw tooMany('search.limit');
    const hash = sha256(typeof rawCode === 'string' ? rawCode.slice(0, 64) : '');
    const inviter = await this.repo.inviterByHash(hash);
    return { valid: !!inviter && safeEqual(inviter.hash, hash) };
  }

  /**
   * The daily job (CronController.daily calls it, catching any failure). Expires requests past 30 days, drops feed events past 30 days and lapsed name reservations.
   */
  async runDaily(now = Date.now()): Promise<{ expired: number }> {
    const expired = await this.repo.expireRequests(now);
    await this.repo.purgeFeed(now);
    return { expired };
  }
}

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
