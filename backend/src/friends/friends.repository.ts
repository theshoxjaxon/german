import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Database, type Row } from '@api/database/database.service';
import { isUniqueViolation, num, str } from '@api/common/db-util';
import { LIMITS } from './friends.rules';

/*
 * Every friends query. Pairs are ordered in SQL (LEAST/GREATEST), never in JavaScript, so the
 * database's own text ordering always agrees with the CHECK (user_a < user_b).
 * A user id never leaves the API: people are named by @username or an opaque request id.
 */

const PAIR = (a: string, b: string) => `user_a = LEAST(${a}::text, ${b}::text) AND user_b = GREATEST(${a}::text, ${b}::text)`;
const ACTIVE = `state IN ('pending', 'declined')`;

export interface Profile {
  username: string | null;
  usernameSetAt: number | null;
  find: 'all' | 'none';
  hideActivity: boolean;
  leagueOn: boolean;
  avatarColor: number;
}
export type ShadowReason = 'decline_bar' | 'cancel_wait' | 'rerequest_cap' | 'invite_throttle' | 'blocked' | 'inbox_full';
export interface Person { id: string; name: string; username: string; avatarColor: number }
export interface Friend extends Person { since: number; muted: boolean; hideActivity: boolean; leagueOn: boolean }
export interface SendContext {
  blocked: boolean; friends: boolean; myFriends: number; mine: string | null; theirs: string | null;
  outgoing: number; today: number; prior: number; incoming: number;
  declineCount: number; lastDeclineAt: number | null; lastCancelAt: number | null; allowed: boolean;
}

const person = (r: Row): Person => ({ id: str(r.id), name: str(r.display_name), username: str(r.username), avatarColor: num(r.avatar_color) });
export const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString('base64url')}`;

@Injectable()
export class FriendsRepository {
  constructor(private readonly database: Database) {}

  private async q(text: string, params: unknown[] = []) {
    return (await this.database.get()).query(text, params);
  }

  /* ---------- profile, username, invite ---------- */

  async profile(userId: string): Promise<Profile> {
    const r = (await this.q('SELECT * FROM friend_profiles WHERE user_id = $1', [userId])).rows[0];
    return {
      username: r?.username == null ? null : str(r.username),
      usernameSetAt: r?.username_set_at == null ? null : num(r.username_set_at),
      find: r?.find_mode === 'none' ? 'none' : 'all',
      hideActivity: r?.hide_activity === true,
      leagueOn: r ? r.league_on === true : true,
      avatarColor: r ? num(r.avatar_color) : 0,
    };
  }

  /** The person behind a username (internal: the id never goes to a client). */
  async byHandle(lower: string): Promise<(Person & { find: 'all' | 'none' }) | null> {
    const r = (await this.q(
      `SELECT u.id, u.display_name, p.username, p.avatar_color, p.find_mode FROM friend_profiles p JOIN users u ON u.id = p.user_id WHERE p.username_lower = $1`, [lower],
    )).rows[0];
    return r ? { ...person(r), find: r.find_mode === 'none' ? 'none' : 'all' } : null;
  }

  /** The fallback secret the invite codes are derived from, when INVITE_SECRET is unset: a random one kept in settings (made once). */
  async inviteSecret(candidate: string): Promise<string> {
    const r = await this.q(
      `WITH ins AS (INSERT INTO settings (key, value) VALUES ('invite_secret', $1) ON CONFLICT (key) DO NOTHING RETURNING value)
       SELECT value FROM ins UNION ALL SELECT value FROM settings WHERE key = 'invite_secret'`, [candidate],
    );
    return str(r.rows[0].value);
  }

  /** Taken = in use, or reserved for 90 days for someone else (a former owner may take it back). */
  async usernameTaken(lower: string, me: string, now: number): Promise<boolean> {
    const r = await this.q(
      `SELECT EXISTS (SELECT 1 FROM friend_profiles WHERE username_lower = $1)
           OR EXISTS (SELECT 1 FROM username_reservations WHERE name_lower = $1 AND reserved_until > $3 AND former_owner IS DISTINCT FROM $2) AS taken`,
      [lower, me, now],
    );
    return r.rows[0]?.taken === true;
  }

  /** Set or change the username. The old one is reserved for its owner for 90 days. 'taken' on a lost race. */
  async setUsername(userId: string, username: string, lower: string, now: number): Promise<'ok' | 'taken'> {
    try {
      await this.q(
        `WITH old AS (SELECT username_lower FROM friend_profiles WHERE user_id = $1),
         reserve AS (
           INSERT INTO username_reservations (name_lower, former_owner, reserved_until)
           SELECT username_lower, $1, $5 FROM old WHERE username_lower IS NOT NULL AND username_lower <> $3
           ON CONFLICT (name_lower) DO UPDATE SET former_owner = excluded.former_owner, reserved_until = excluded.reserved_until
         ), release AS (DELETE FROM username_reservations WHERE name_lower = $3 AND former_owner = $1)
         INSERT INTO friend_profiles (user_id, username, username_lower, username_set_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET username = excluded.username, username_lower = excluded.username_lower,
           username_set_at = CASE WHEN friend_profiles.username_lower = excluded.username_lower THEN friend_profiles.username_set_at ELSE excluded.username_set_at END`,
        [userId, username, lower, now, now + LIMITS.usernameReserveMs],
      );
      return 'ok';
    } catch (e) {
      if (isUniqueViolation(e)) return 'taken';
      throw e;
    }
  }

  async updateSettings(userId: string, s: { find?: 'all' | 'none'; hideActivity?: boolean; leagueOn?: boolean; avatarColor?: number }): Promise<void> {
    await this.q(
      `INSERT INTO friend_profiles (user_id, find_mode, hide_activity, league_on, avatar_color)
       VALUES ($1, coalesce($2, 'all'), coalesce($3, false), coalesce($4, true), coalesce($5, 0))
       ON CONFLICT (user_id) DO UPDATE SET find_mode = coalesce($2, friend_profiles.find_mode), hide_activity = coalesce($3, friend_profiles.hide_activity),
         league_on = coalesce($4, friend_profiles.league_on), avatar_color = coalesce($5, friend_profiles.avatar_color)`,
      [userId, s.find ?? null, s.hideActivity ?? null, s.leagueOn ?? null, s.avatarColor ?? null],
    );
  }

  async displayName(userId: string): Promise<string> {
    return str((await this.q('SELECT display_name FROM users WHERE id = $1', [userId])).rows[0]?.display_name);
  }
  async setDisplayName(userId: string, name: string, now: number): Promise<void> {
    await this.q('UPDATE users SET display_name = $2, updated_at = $3 WHERE id = $1', [userId, name, now]);
  }

  /** The invite nonce, created on first use. The first writer wins a race (nonce and hash always come from the same writer). */
  async ensureInvite(userId: string, nonce: string, hash: string, now: number): Promise<{ nonce: string; hash: string }> {
    const r = await this.q(
      `INSERT INTO friend_profiles (user_id, invite_nonce, invite_hash, invite_regenerated_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET invite_nonce = coalesce(friend_profiles.invite_nonce, excluded.invite_nonce),
         invite_hash = coalesce(friend_profiles.invite_hash, excluded.invite_hash),
         invite_regenerated_at = coalesce(friend_profiles.invite_regenerated_at, excluded.invite_regenerated_at)
       RETURNING invite_nonce, invite_hash`,
      [userId, nonce, hash, now],
    );
    return { nonce: str(r.rows[0].invite_nonce), hash: str(r.rows[0].invite_hash) };
  }

  /** Replace a stored code that no longer matches the secret (it was rotated). Null when someone else already did. */
  async rotateInvite(userId: string, oldHash: string, nonce: string, hash: string, now: number): Promise<{ nonce: string; hash: string } | null> {
    const r = await this.q(
      `UPDATE friend_profiles SET invite_nonce = $3, invite_hash = $4, invite_regenerated_at = $5 WHERE user_id = $1 AND invite_hash = $2 RETURNING invite_nonce, invite_hash`,
      [userId, oldHash, nonce, hash, now],
    );
    return r.rows[0] ? { nonce: str(r.rows[0].invite_nonce), hash: str(r.rows[0].invite_hash) } : null;
  }

  /** Swap in a new code; returns the old hash so its throttle counters can be cleared. */
  async regenerateInvite(userId: string, nonce: string, hash: string, now: number): Promise<string | null> {
    const r = await this.q(
      `WITH old AS (SELECT invite_hash FROM friend_profiles WHERE user_id = $1),
       up AS (
         INSERT INTO friend_profiles (user_id, invite_nonce, invite_hash, invite_regenerated_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET invite_nonce = excluded.invite_nonce, invite_hash = excluded.invite_hash, invite_regenerated_at = excluded.invite_regenerated_at
       ) SELECT invite_hash FROM old`,
      [userId, nonce, hash, now],
    );
    return r.rows[0]?.invite_hash == null ? null : str(r.rows[0].invite_hash);
  }

  async inviterByHash(hash: string): Promise<(Person & { hash: string }) | null> {
    const r = (await this.q(
      `SELECT u.id, u.display_name, coalesce(p.username, '') AS username, p.avatar_color, p.invite_hash AS hash
       FROM friend_profiles p JOIN users u ON u.id = p.user_id WHERE p.invite_hash = $1`, [hash],
    )).rows[0];
    return r ? { ...person(r), hash: str(r.hash) } : null;
  }

  /* ---------- requests ---------- */

  /** Everything the send decision needs, in one round trip: the same query for every outcome. */
  async sendContext(me: string, target: string, now: number, dayStart: number): Promise<SendContext> {
    const r = (await this.q(
      `SELECT
         EXISTS (SELECT 1 FROM friend_blocks WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1)) AS blocked,
         EXISTS (SELECT 1 FROM friendships WHERE ${PAIR('$1', '$2')}) AS friends,
         (SELECT count(*) FROM friendships WHERE user_a = $1 OR user_b = $1)::int AS my_friends,
         (SELECT id FROM friend_requests WHERE sender = $1 AND receiver = $2 AND ${ACTIVE} AND expires_at > $3) AS mine,
         (SELECT id FROM friend_requests WHERE sender = $2 AND receiver = $1 AND state = 'pending' AND NOT shadow AND expires_at > $3) AS theirs,
         (SELECT count(*) FROM friend_requests WHERE sender = $1 AND ${ACTIVE} AND expires_at > $3)::int AS outgoing,
         (SELECT count(*) FROM friend_requests WHERE sender = $1 AND created_at >= $4)::int AS today,
         (SELECT count(*) FROM friend_requests WHERE sender = $1 AND receiver = $2 AND created_at > $5)::int AS prior,
         (SELECT count(*) FROM friend_requests WHERE receiver = $2 AND state = 'pending' AND NOT shadow AND expires_at > $3)::int AS incoming,
         m.decline_count, m.last_decline_at, m.last_cancel_at, m.allowed
       FROM (SELECT 1) x LEFT JOIN friend_memory m ON m.sender = $1 AND m.receiver = $2`,
      [me, target, now, dayStart, now - LIMITS.requestLifeMs],
    )).rows[0];
    return {
      blocked: r.blocked === true, friends: r.friends === true, myFriends: num(r.my_friends),
      mine: r.mine == null ? null : str(r.mine), theirs: r.theirs == null ? null : str(r.theirs),
      outgoing: num(r.outgoing), today: num(r.today), prior: num(r.prior), incoming: num(r.incoming),
      declineCount: num(r.decline_count), lastDeclineAt: r.last_decline_at == null ? null : num(r.last_decline_at),
      lastCancelAt: r.last_cancel_at == null ? null : num(r.last_cancel_at), allowed: r.allowed === true,
    };
  }

  /** A request that ran out of time stops being active, so the pair can ask again. Only this pair. */
  async expirePair(sender: string, receiver: string, now: number): Promise<void> {
    await this.q(`UPDATE friend_requests SET state = 'expired', decided_at = expires_at WHERE sender = $1 AND receiver = $2 AND ${ACTIVE} AND expires_at <= $3`, [sender, receiver, now]);
  }

  /**
   * The one write of a send. Always runs, `ok` false makes it a no-op, so a real request, a shadow
   * and a refused one cost the same. Sending first lifts a decline bar the target's person had set,
   * and discards the target's own shadow request to me (the crossing rules). The caps are checked
   * under locks in SQL (friend_add_request): 'outgoing' means the sender hit the 20 limit in a race.
   */
  async insertRequest(p: { ok: boolean; id: string; sender: string; receiver: string; shadow: ShadowReason | null; via: 'search' | 'link'; now: number }): Promise<'ok' | 'outgoing'> {
    const r = await this.q(
      `SELECT friend_add_request($1, $2, $3, $4, $5, $6, $7, $8, $9) AS r`,
      [p.id, p.sender, p.receiver, p.shadow !== null, p.shadow, p.via, p.now, p.now + LIMITS.requestLifeMs, p.ok],
    );
    return r.rows[0]?.r === 'outgoing' ? 'outgoing' : 'ok';
  }

  /** Accept someone's real pending request to me. 'ok', 'unavailable' (any reason) or 'full' (I have 100 friends). */
  async accept(requestId: string, me: string, now: number): Promise<'ok' | 'unavailable' | 'full'> {
    // A sender who is full is reported as unavailable, like any request that can no longer be accepted
    const r = await this.q(`SELECT friend_accept($1, $2, $3, $4) AS r`, [requestId, me, now, LIMITS.friends]);
    const v = r.rows[0]?.r;
    return v === 'ok' || v === 'full' ? v : 'unavailable';
  }

  async decline(requestId: string, me: string, now: number): Promise<'ok' | 'unavailable'> {
    const r = await this.q(
      `WITH r AS (UPDATE friend_requests SET state = 'declined', decided_at = $3 WHERE id = $1 AND receiver = $2 AND state = 'pending' AND NOT shadow AND expires_at > $3 RETURNING sender),
       m AS (
         INSERT INTO friend_memory (sender, receiver, decline_count, last_decline_at) SELECT sender, $2, 1, $3 FROM r
         ON CONFLICT (sender, receiver) DO UPDATE SET decline_count = friend_memory.decline_count + 1, last_decline_at = $3, allowed = false
       ) SELECT count(*)::int AS n FROM r`,
      [requestId, me, now],
    );
    return num(r.rows[0]?.n) ? 'ok' : 'unavailable';
  }

  /** Cancel my own request: a real one and a shadow behave identically. */
  async cancel(requestId: string, me: string, now: number): Promise<'ok' | 'unavailable'> {
    const r = await this.q(
      `WITH r AS (UPDATE friend_requests SET state = 'cancelled', decided_at = $3 WHERE id = $1 AND sender = $2 AND ${ACTIVE} AND expires_at > $3 RETURNING receiver),
       m AS (
         INSERT INTO friend_memory (sender, receiver, last_cancel_at) SELECT $2, receiver, $3 FROM r
         ON CONFLICT (sender, receiver) DO UPDATE SET last_cancel_at = $3
       ) SELECT count(*)::int AS n FROM r`,
      [requestId, me, now],
    );
    return num(r.rows[0]?.n) ? 'ok' : 'unavailable';
  }

  /** Real pending requests to me, newest first. Name and @username only: the sender chose to send. */
  async received(me: string, now: number): Promise<(Person & { requestId: string; via: string; at: number })[]> {
    const r = await this.q(
      `SELECT q.id AS request_id, q.via, q.created_at, u.id, u.display_name, p.username, p.avatar_color
       FROM friend_requests q JOIN users u ON u.id = q.sender JOIN friend_profiles p ON p.user_id = q.sender
       WHERE q.receiver = $1 AND q.state = 'pending' AND NOT q.shadow AND q.expires_at > $2 ORDER BY q.created_at DESC LIMIT ${LIMITS.incoming}`,
      [me, now],
    );
    return r.rows.map((x) => ({ ...person(x), requestId: str(x.request_id), via: str(x.via), at: num(x.created_at) }));
  }

  /** How many real requests wait for me (the tab badge). */
  async incomingCount(me: string, now: number): Promise<number> {
    const r = await this.q(`SELECT count(*)::int AS n FROM friend_requests WHERE receiver = $1 AND state = 'pending' AND NOT shadow AND expires_at > $2`, [me, now]);
    return num(r.rows[0]?.n);
  }

  /** My outgoing requests, real, shadow and declined alike (all look "requested"): name and avatar only. */
  async sent(me: string, now: number): Promise<{ requestId: string; via: string; at: number; name: string; avatarColor: number }[]> {
    const r = await this.q(
      `SELECT q.id, q.via, q.created_at, u.display_name, coalesce(p.avatar_color, 0) AS avatar_color
       FROM friend_requests q JOIN users u ON u.id = q.receiver LEFT JOIN friend_profiles p ON p.user_id = q.receiver
       WHERE q.sender = $1 AND ${ACTIVE.replace('state', 'q.state')} AND q.expires_at > $2 ORDER BY q.created_at DESC`,
      [me, now],
    );
    return r.rows.map((x) => ({ requestId: str(x.id), via: str(x.via), at: num(x.created_at), name: str(x.display_name), avatarColor: num(x.avatar_color) }));
  }

  /** How I stand with one person, for a search result. */
  async relation(me: string, target: string, now: number): Promise<'friend' | 'pending-out' | 'pending-in' | 'cooldown' | 'blocked' | 'none'> {
    const r = (await this.q(
      `SELECT EXISTS (SELECT 1 FROM friendships WHERE ${PAIR('$1', '$2')}) AS friend,
         EXISTS (SELECT 1 FROM friend_requests WHERE sender = $1 AND receiver = $2 AND ${ACTIVE} AND expires_at > $3) AS out,
         EXISTS (SELECT 1 FROM friend_requests WHERE sender = $2 AND receiver = $1 AND state = 'pending' AND NOT shadow AND expires_at > $3) AS inb,
         (SELECT last_cancel_at FROM friend_memory WHERE sender = $1 AND receiver = $2) AS cancelled,
         EXISTS (SELECT 1 FROM friend_blocks WHERE blocker = $1 AND blocked = $2) AS i_blocked`,
      [me, target, now],
    )).rows[0];
    if (r.i_blocked === true) return 'blocked';
    if (r.friend) return 'friend';
    if (r.inb) return 'pending-in';
    if (r.out) return 'pending-out';
    return r.cancelled != null && now - num(r.cancelled) < LIMITS.cancelWaitMs ? 'cooldown' : 'none';
  }

  /** Requests past their 30 days stop being active, then old decided rows go. Hook: see FriendsService.runDaily. */
  async expireRequests(now: number): Promise<number> {
    const r = await this.q(`WITH e AS (UPDATE friend_requests SET state = 'expired', decided_at = expires_at WHERE ${ACTIVE} AND expires_at <= $1 RETURNING 1) SELECT count(*)::int AS n FROM e`, [now]);
    await this.q(`DELETE FROM friend_requests WHERE state IN ('cancelled', 'expired', 'accepted') AND created_at < $1`, [now - 2 * LIMITS.requestLifeMs]);
    return num(r.rows[0]?.n);
  }

  /* ---------- friends, blocks, mutes ---------- */

  async friends(me: string): Promise<Friend[]> {
    const r = await this.q(
      `SELECT u.id, u.display_name, p.username, p.avatar_color, p.hide_activity, p.league_on, f.created_at,
         CASE WHEN f.user_a = $1 THEN f.mute_a ELSE f.mute_b END AS muted
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
       JOIN friend_profiles p ON p.user_id = u.id
       WHERE f.user_a = $1 OR f.user_b = $1 ORDER BY lower(u.display_name), p.username_lower`,
      [me],
    );
    return r.rows.map((x) => ({ ...person(x), since: num(x.created_at), muted: x.muted === true, hideActivity: x.hide_activity === true, leagueOn: x.league_on === true }));
  }

  /** A friend by @username; null for everyone else, whatever the reason. */
  async friendByHandle(me: string, lower: string): Promise<Friend | null> {
    const r = (await this.q(
      `SELECT u.id, u.display_name, p.username, p.avatar_color, p.hide_activity, p.league_on, f.created_at,
         CASE WHEN f.user_a = $1 THEN f.mute_a ELSE f.mute_b END AS muted
       FROM friend_profiles p JOIN users u ON u.id = p.user_id
       JOIN friendships f ON f.user_a = LEAST(p.user_id, $1::text) AND f.user_b = GREATEST(p.user_id, $1::text)
       WHERE p.username_lower = $2`,
      [me, lower],
    )).rows[0];
    return r ? { ...person(r), since: num(r.created_at), muted: r.muted === true, hideActivity: r.hide_activity === true, leagueOn: r.league_on === true } : null;
  }

  /** Someone I can block: a friend, or a person with a real request to me (pending, or one I declined: it still shows as sent to them). */
  async blockable(me: string, lower: string, now: number): Promise<string | null> {
    const r = (await this.q(
      `SELECT p.user_id FROM friend_profiles p WHERE p.username_lower = $2 AND (
         EXISTS (SELECT 1 FROM friendships WHERE ${PAIR('p.user_id', '$1')})
         OR EXISTS (SELECT 1 FROM friend_requests q WHERE q.sender = p.user_id AND q.receiver = $1 AND q.state IN ('pending', 'declined') AND NOT q.shadow AND q.expires_at > $3))`,
      [me, lower, now],
    )).rows[0];
    return r ? str(r.user_id) : null;
  }

  /** Drop the friendship, the cheers between the two and the cheered feed entries. */
  async removeFriend(me: string, other: string): Promise<void> {
    await this.q(
      `WITH f AS (DELETE FROM friendships WHERE ${PAIR('$1', '$2')}),
       c AS (DELETE FROM friend_cheers WHERE (from_user = $1 AND to_user = $2) OR (from_user = $2 AND to_user = $1))
       DELETE FROM feed_events WHERE type = 'cheered' AND ((actor = $1 AND target_user = $2) OR (actor = $2 AND target_user = $1))`,
      [me, other],
    );
  }

  /**
   * Block: everything between the two goes. My own request to them is deleted. Their request to me
   * stays for them as a shadow, so they still see "requested" and nothing tells them about the block.
   */
  async block(me: string, other: string, now: number): Promise<void> {
    await this.q(
      `WITH b AS (INSERT INTO friend_blocks (blocker, blocked, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING),
       f AS (DELETE FROM friendships WHERE ${PAIR('$1', '$2')}),
       c AS (DELETE FROM friend_cheers WHERE (from_user = $1 AND to_user = $2) OR (from_user = $2 AND to_user = $1)),
       e AS (DELETE FROM feed_events WHERE type = 'cheered' AND ((actor = $1 AND target_user = $2) OR (actor = $2 AND target_user = $1))),
       mine AS (DELETE FROM friend_requests WHERE sender = $1 AND receiver = $2 AND ${ACTIVE})
       UPDATE friend_requests SET shadow = true, shadow_reason = 'blocked' WHERE sender = $2 AND receiver = $1 AND ${ACTIVE}`,
      [me, other, now],
    );
  }

  async unblock(me: string, lower: string): Promise<void> {
    await this.q(`DELETE FROM friend_blocks WHERE blocker = $1 AND blocked = (SELECT user_id FROM friend_profiles WHERE username_lower = $2)`, [me, lower]);
  }

  async blocks(me: string): Promise<{ name: string; username: string; avatarColor: number }[]> {
    const r = await this.q(
      `SELECT u.display_name, coalesce(p.username, '') AS username, coalesce(p.avatar_color, 0) AS avatar_color FROM friend_blocks b
       JOIN users u ON u.id = b.blocked LEFT JOIN friend_profiles p ON p.user_id = b.blocked WHERE b.blocker = $1 ORDER BY b.created_at DESC`, [me],
    );
    return r.rows.map((x) => ({ name: str(x.display_name), username: str(x.username), avatarColor: num(x.avatar_color) }));
  }

  async setMute(me: string, other: string, muted: boolean): Promise<void> {
    await this.q(
      `UPDATE friendships SET mute_a = CASE WHEN user_a = $1 THEN $3::boolean ELSE mute_a END, mute_b = CASE WHEN user_b = $1 THEN $3::boolean ELSE mute_b END WHERE ${PAIR('$1', '$2')}`,
      [me, other, muted],
    );
  }

  /** People I declined whose bar is still on (the caller applies the dates), for Settings. */
  async declined(me: string): Promise<(Person & { count: number; lastAt: number })[]> {
    const r = await this.q(
      `SELECT u.id, u.display_name, p.username, p.avatar_color, m.decline_count, m.last_decline_at FROM friend_memory m
       JOIN users u ON u.id = m.sender JOIN friend_profiles p ON p.user_id = m.sender
       WHERE m.receiver = $1 AND m.decline_count > 0 AND NOT m.allowed ORDER BY m.last_decline_at DESC`, [me],
    );
    return r.rows.map((x) => ({ ...person(x), count: num(x.decline_count), lastAt: num(x.last_decline_at) }));
  }

  /**
   * Lift the bar I set by declining. Only a silent request held back by that bar ('decline_bar') becomes
   * real, and only when I really declined this sender; for anyone else (unknown name, never declined,
   * a shadow kept silent for another reason) it changes nothing, with the same single query and answer.
   * Never promoted: blocked pairs, or when my inbox is full.
   */
  async allow(me: string, lower: string, now: number): Promise<void> {
    await this.q(
      `WITH s AS (SELECT user_id FROM friend_profiles WHERE username_lower = $2),
       m AS (UPDATE friend_memory SET allowed = true WHERE receiver = $1 AND decline_count > 0 AND sender IN (SELECT user_id FROM s))
       UPDATE friend_requests r SET shadow = false, shadow_reason = NULL
       WHERE r.receiver = $1 AND r.sender IN (SELECT user_id FROM s) AND r.shadow AND r.shadow_reason = 'decline_bar' AND r.state = 'pending' AND r.expires_at > $3
         AND EXISTS (SELECT 1 FROM friend_memory d WHERE d.sender = r.sender AND d.receiver = $1 AND d.decline_count > 0)
         AND NOT EXISTS (SELECT 1 FROM friend_blocks WHERE (blocker = $1 AND blocked = r.sender) OR (blocker = r.sender AND blocked = $1))
         AND (SELECT count(*) FROM friend_requests WHERE receiver = $1 AND state = 'pending' AND NOT shadow AND expires_at > $3) < ${LIMITS.incoming}`,
      [me, lower, now],
    );
  }

  /* ---------- cheers, feed, xp, league ---------- */

  /** 'limit' at 20 current cheers today; 'ok' also when the cheer already stood (nothing doubles). */
  async cheer(me: string, other: string, day: string, now: number): Promise<'ok' | 'limit'> {
    const r = await this.q(
      `WITH quota AS (SELECT count(*) AS n FROM friend_cheers WHERE from_user = $1 AND day = $3),
       c AS (
         INSERT INTO friend_cheers (from_user, to_user, day, created_at) SELECT $1, $2, $3, $4 FROM quota WHERE n < $5
         ON CONFLICT DO NOTHING RETURNING 1
       ), e AS (
         INSERT INTO feed_events (actor, type, day, target_user, created_at) SELECT $1, 'cheered', $3, $2, $4 FROM c
         ON CONFLICT (actor, target_user, day) WHERE type = 'cheered' DO NOTHING
       ) SELECT (SELECT n FROM quota)::int AS n, EXISTS (SELECT 1 FROM c) AS added,
                EXISTS (SELECT 1 FROM friend_cheers WHERE from_user = $1 AND to_user = $2 AND day = $3) AS stood`,
      [me, other, day, now, LIMITS.cheersPerDay],
    );
    const x = r.rows[0];
    return x.added === true || x.stood === true ? 'ok' : 'limit';
  }

  /** Take today's cheer back: it frees the quota and removes the entry the friend received. */
  async uncheer(me: string, other: string, day: string): Promise<void> {
    await this.q(
      `WITH c AS (DELETE FROM friend_cheers WHERE from_user = $1 AND to_user = $2 AND day = $3)
       DELETE FROM feed_events WHERE type = 'cheered' AND actor = $1 AND target_user = $2 AND day = $3`,
      [me, other, day],
    );
  }

  /** Whom I have cheered today, among `ids`. */
  async cheeredToday(me: string, day: string): Promise<Set<string>> {
    const r = await this.q('SELECT to_user FROM friend_cheers WHERE from_user = $1 AND day = $2', [me, day]);
    return new Set(r.rows.map((x) => str(x.to_user)));
  }

  /** Used when something happens worth telling friends (phase 2 calls it from lessons). */
  async addFeedEvent(actor: string, type: 'lesson' | 'lessons' | 'streak' | 'level', payload: object, day: string, now: number): Promise<void> {
    await this.q(`INSERT INTO feed_events (actor, type, payload, day, created_at) VALUES ($1, $2, $3::jsonb, $4, $5)`, [actor, type, JSON.stringify(payload), day, now]);
  }

  /** Daily job: events older than 30 days, and name reservations that have run out. */
  async purgeFeed(now: number): Promise<void> {
    await this.q('DELETE FROM feed_events WHERE created_at <= $1', [now - LIMITS.feedKeepMs]);
    await this.q('DELETE FROM username_reservations WHERE reserved_until <= $1', [now]);
  }

  /**
   * One page of my feed, newest first. Friends' events (their Hide off, my Mute off, created after our
   * friendship began, newer than 30 days) collapse to one item per friend, type and day; cheers I
   * received collapse to one per day. `cursor` is the "at.id" of the last item of the previous page.
   */
  async feed(me: string, now: number, cursor: { at: number; id: number } | null, limit: number) {
    const r = await this.q(
      `SELECT e.type, e.day, count(*)::int AS n, max(e.created_at) AS at, max(e.id) AS last_id,
         CASE WHEN e.type <> 'cheered' OR count(*) = 1 THEN max(e.actor) END AS actor,
         (array_agg(e.payload ORDER BY e.created_at DESC, e.id DESC))[1] AS payload
       FROM feed_events e
       JOIN friendships f ON f.user_a = LEAST(e.actor, $1::text) AND f.user_b = GREATEST(e.actor, $1::text)
       JOIN friend_profiles p ON p.user_id = e.actor
       WHERE e.actor <> $1 AND e.created_at > $2 AND e.created_at >= f.created_at
         AND NOT (CASE WHEN f.user_a = $1 THEN f.mute_a ELSE f.mute_b END)
         AND ((e.type = 'cheered' AND e.target_user = $1) OR (e.type <> 'cheered' AND NOT p.hide_activity))
       GROUP BY e.type, e.day, CASE WHEN e.type = 'cheered' THEN '' ELSE e.actor END
       HAVING $3::bigint IS NULL OR (max(e.created_at), max(e.id)) < ($3::bigint, $4::bigint)
       ORDER BY at DESC, last_id DESC LIMIT $5`,
      [me, now - LIMITS.feedKeepMs, cursor?.at ?? null, cursor?.id ?? null, limit],
    );
    return r.rows.map((x) => ({
      type: str(x.type), day: str(x.day), count: num(x.n), at: num(x.at), lastId: num(x.last_id),
      actorId: x.actor == null ? null : str(x.actor), payload: (x.payload ?? {}) as Record<string, unknown>,
    }));
  }

  /** Add XP to a day (a day never exceeds 300). Phase 2 calls it from lessons. Returns what was actually added. */
  async addXp(userId: string, day: string, xp: number, now: number): Promise<number> {
    const r = await this.q(
      `WITH old AS (SELECT xp FROM xp_days WHERE user_id = $1 AND day = $2),
       up AS (
         INSERT INTO xp_days (user_id, day, xp, updated_at) VALUES ($1, $2, LEAST($3::int, 300), $4)
         ON CONFLICT (user_id, day) DO UPDATE SET xp = LEAST(300, xp_days.xp + $3::int), updated_at = $4 RETURNING xp
       ) SELECT (SELECT xp FROM up) - coalesce((SELECT xp FROM old), 0) AS added`,
      [userId, day, Math.max(0, Math.floor(xp)), now],
    );
    return num(r.rows[0]?.added);
  }

  /** XP per user between two days, inclusive. */
  async xpBetween(ids: string[], from: string, to: string): Promise<Map<string, number>> {
    const r = await this.q('SELECT user_id, sum(xp)::int AS xp FROM xp_days WHERE user_id = ANY($1::text[]) AND day BETWEEN $2 AND $3 GROUP BY user_id', [ids, from, to]);
    return new Map(r.rows.map((x) => [str(x.user_id), num(x.xp)]));
  }
  async totalXp(userId: string): Promise<number> {
    return num((await this.q('SELECT coalesce(sum(xp), 0)::int AS xp FROM xp_days WHERE user_id = $1', [userId])).rows[0]?.xp);
  }

  /** Days with at least one answer (the existing activity table), for streaks. */
  async studyDays(ids: string[], since: string): Promise<Map<string, Set<string>>> {
    const r = await this.q('SELECT user_id, day FROM activity WHERE user_id = ANY($1::text[]) AND day >= $2 AND answers > 0', [ids, since]);
    const out = new Map<string, Set<string>>();
    for (const x of r.rows) (out.get(str(x.user_id)) ?? out.set(str(x.user_id), new Set()).get(str(x.user_id))!).add(str(x.day));
    return out;
  }

  /** People by id for display (feed actors): name, @username, avatar. */
  async people(ids: string[]): Promise<Map<string, Person>> {
    const r = await this.q(
      `SELECT u.id, u.display_name, p.username, p.avatar_color FROM users u JOIN friend_profiles p ON p.user_id = u.id WHERE u.id = ANY($1::text[])`, [ids],
    );
    return new Map(r.rows.map((x) => [str(x.id), person(x)]));
  }
}
