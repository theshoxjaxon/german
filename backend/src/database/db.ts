/**
 * Database connection and schema: PostgreSQL (Supabase in production).
 *
 * Set DATABASE_URL to your Supabase connection string (see README → "Supabase"). The tables
 * are created on first start, so there is nothing to run by hand.
 *
 * Speed:
 * - One connection pool per server process, kept on globalThis because Next.js may load this
 *   module more than once (one copy per route bundle, plus hot reloads in dev).
 * - Every query the app runs is served by a primary key or an index below.
 * - A cold start costs one small query: the schema is only (re)built when its version changes.
 */
import pg from 'pg';
import { packWords, SEED_COURSES, SEED_PACKS } from '@/lib/seed';
import { safeTimeZone } from '@/lib/stats';
import { hashPassword } from '@api/common/password';

export type Row = Record<string, unknown>;

/** The one method the app needs: a statement with $1…$n parameters (or, without parameters, a script). */
export interface Db {
  query<R extends Row = Row>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number }>;
}

/** Bump when the schema or the built-in word lists change: every database then runs migrate() once more. */
const SCHEMA_VERSION = '24'; // 24: friends hardening (shadow_reason, feed type check, block re-check, function privileges); 23: friends (friend_* tables, xp_days, feed_events); 22: Lektion 17–18 (Momente A1.2, Lektion 5–6); 21: Lektion 14–16

/*
 * Times are milliseconds since 1970 (JavaScript's Date.now()) in BIGINT columns; days are
 * 'YYYY-MM-DD' text in the center's time zone (APP_TIMEZONE). Deleting a user removes
 * everything that belongs to them (ON DELETE CASCADE).
 */
const SCHEMA = `
BEGIN;
SELECT pg_advisory_xact_lock(727274); -- two servers starting at once take turns

CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            text PRIMARY KEY,
  username      text UNIQUE,            -- profiles made before schema 6 only: sign-in is by email now
  display_name  text NOT NULL,
  password_hash text,                   -- bcrypt: a one-way hash, never the password. NULL: Google only.
  role          text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  created_at    bigint NOT NULL,
  last_seen_at  bigint
);

CREATE TABLE IF NOT EXISTS sessions (
  id         text PRIMARY KEY,          -- SHA-256 of the cookie token; the token itself is never stored
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS words (
  id         text PRIMARY KEY,
  owner_id   text REFERENCES users (id) ON DELETE CASCADE, -- NULL: a shared lesson word; else that person's own word
  data       jsonb NOT NULL,            -- term, meaning, example, memory hook, deck, …
  updated_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS words_owner_idx ON words (owner_id);

CREATE TABLE IF NOT EXISTS cards (
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  word_id    text NOT NULL REFERENCES words (id) ON DELETE CASCADE,
  data       jsonb NOT NULL,            -- this person's progress on one word (SM-2 state, recent answers)
  started    smallint NOT NULL DEFAULT 0,
  mature     smallint NOT NULL DEFAULT 0,
  updated_at bigint NOT NULL,
  PRIMARY KEY (user_id, word_id)
);
CREATE INDEX IF NOT EXISTS cards_word_idx ON cards (word_id);

CREATE TABLE IF NOT EXISTS prefs (
  user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  data    jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
  user_id   text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day       text NOT NULL,
  answers   integer NOT NULL DEFAULT 0,
  new_cards integer NOT NULL DEFAULT 0,
  visits    integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS activity_day_idx ON activity (day);

CREATE TABLE IF NOT EXISTS cheers (
  id         text PRIMARY KEY,
  from_user  text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_user    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL,
  day        text NOT NULL,
  created_at bigint NOT NULL,
  seen_at    bigint,
  UNIQUE (from_user, to_user, day)      -- one cheer per classmate per day
);
CREATE INDEX IF NOT EXISTS cheers_to_idx ON cheers (to_user, created_at DESC);

-- Analytics (schema 3). The North Star counts a word as mastered the first time its review gap
-- reaches 21 days; recall rate is the share of reviews answered Good or Easy.
ALTER TABLE cards    ADD COLUMN IF NOT EXISTS mastered_at bigint;
ALTER TABLE activity ADD COLUMN IF NOT EXISTS reviews  integer NOT NULL DEFAULT 0;
ALTER TABLE activity ADD COLUMN IF NOT EXISTS recalled integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS cards_mastered_idx ON cards (mastered_at) WHERE mastered_at IS NOT NULL;

-- Browsers that opened the app without a profile, for the Visit → Try → Join funnel. The id is a
-- random string the browser made up: no name, no IP address, nothing personal.
CREATE TABLE IF NOT EXISTS visitors (
  id        text PRIMARY KEY,
  first_day text NOT NULL,
  last_day  text NOT NULL,
  tried_day text,                     -- first day it answered a card as a guest
  user_id   text REFERENCES users (id) ON DELETE SET NULL, -- the profile created in this browser
  joined_day text
);
CREATE INDEX IF NOT EXISTS visitors_first_idx ON visitors (first_day);

-- Schema 4: signing up without the class code makes a self-learner (in_class = false). Everyone
-- from before needed the code, so they are in the class.
ALTER TABLE users ADD COLUMN IF NOT EXISTS in_class boolean NOT NULL DEFAULT true;

-- Schema 6: you sign in with your email address, and a password, Google, or both.
ALTER TABLE users ALTER COLUMN username DROP NOT NULL;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email          text;    -- always lowercase
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false; -- proven via Google or a reset link
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id      text;    -- Google's account id ("sub")
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url     text;    -- the Google profile photo
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at     bigint;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email);
CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_key ON users (google_id);

-- Links for "Forgot password": only a SHA-256 of the token is stored, like session tokens.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash text PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  used_at    bigint                     -- set when the link is used: each link works once
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx ON password_reset_tokens (user_id);

-- Attempts per IP address or email (hashed) for login, sign-up and password links; see rate-limit.ts.
CREATE TABLE IF NOT EXISTS rate_limits (
  key      text PRIMARY KEY,
  hits     integer NOT NULL,
  reset_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at);

-- No class code for now: everyone who signs up is in the one class. Run once, so a teacher
-- taking someone off the leaderboard later isn't undone by the next schema change.
WITH once AS (INSERT INTO settings (key, value) VALUES ('open_class', '1') ON CONFLICT (key) DO NOTHING RETURNING 1)
UPDATE users SET in_class = true WHERE NOT in_class AND EXISTS (SELECT 1 FROM once);

-- Schema 9: courses (German · Momente, English …). Each has its own words, members, leaderboard
-- and current lesson; one login works for all of them. Everything from before is German.
CREATE TABLE IF NOT EXISTS courses (
  id             text PRIMARY KEY,      -- also its link: /c/<id>
  name           text NOT NULL,
  target_lang    text NOT NULL,         -- the language studied: de, en
  meaning_lang   text NOT NULL DEFAULT 'uz',
  note           text NOT NULL DEFAULT '', -- e.g. "More words coming soon"
  current_lesson text,                  -- the deck the class is on
  sort           integer NOT NULL DEFAULT 0,
  created_at     bigint NOT NULL
);
INSERT INTO courses (id, name, target_lang, sort, created_at)
VALUES ('german', 'German · Momente', 'de', 1, (extract(epoch FROM now()) * 1000)::bigint)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE words ADD COLUMN IF NOT EXISTS course_id text REFERENCES courses (id) ON DELETE CASCADE;
UPDATE words SET course_id = 'german' WHERE course_id IS NULL;
ALTER TABLE words ALTER COLUMN course_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS words_course_idx ON words (course_id);

-- Who studies (or teaches) which course. on_board: listed on that course's leaderboard.
CREATE TABLE IF NOT EXISTS course_members (
  course_id text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  user_id   text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher')),
  on_board  boolean NOT NULL DEFAULT true,
  joined_at bigint NOT NULL,
  PRIMARY KEY (course_id, user_id)
);
CREATE INDEX IF NOT EXISTS course_members_user_idx ON course_members (user_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS course_id text REFERENCES courses (id) ON DELETE SET NULL; -- the active course
ALTER TABLE visitors ADD COLUMN IF NOT EXISTS course_id text REFERENCES courses (id) ON DELETE SET NULL;

-- Once: everyone so far studied German. Admins teach it; the leaderboard and the class lesson carry over.
WITH once AS (
  INSERT INTO settings (key, value) VALUES ('courses_migrated', '1') ON CONFLICT (key) DO NOTHING RETURNING 1
), members AS (
  INSERT INTO course_members (course_id, user_id, role, on_board, joined_at)
  SELECT 'german', u.id, CASE WHEN u.role = 'admin' THEN 'teacher' ELSE 'student' END, u.in_class, u.created_at
  FROM users u, once
  ON CONFLICT (course_id, user_id) DO NOTHING
), lesson AS (
  UPDATE courses SET current_lesson = (SELECT value FROM settings WHERE key = 'class_lesson')
  WHERE id = 'german' AND EXISTS (SELECT 1 FROM once)
), guests AS (
  UPDATE visitors SET course_id = 'german' WHERE course_id IS NULL AND EXISTS (SELECT 1 FROM once)
)
UPDATE users SET course_id = 'german' WHERE course_id IS NULL AND EXISTS (SELECT 1 FROM once);

-- Schema 14: mock tests. Each attempt keeps the answers and the result (automatic scores, and
-- the AI's scores for writing and speaking once they arrive). Retakes are new rows.
CREATE TABLE IF NOT EXISTS test_attempts (
  id           text PRIMARY KEY,
  user_id      text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  course_id    text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  test_id      text NOT NULL,
  answers      jsonb NOT NULL,
  result       jsonb NOT NULL,
  score        real NOT NULL,             -- out of 100 (so far, while writing or speaking is pending)
  complete     boolean NOT NULL DEFAULT false,
  ai_error     text,                      -- why writing and speaking couldn't be scored
  started_at   bigint,
  submitted_at bigint NOT NULL,
  graded_at    bigint
);
CREATE INDEX IF NOT EXISTS test_attempts_user_idx ON test_attempts (user_id, test_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS test_attempts_course_idx ON test_attempts (course_id, test_id);

-- Schema 15: "Let's study together". Students mark free hours for a week (slots: day × 24 + hour);
-- on the Sunday before it, groups of 3 who share an hour are made, each with a private chat.
-- Only a group's members ever read its messages: no query for teachers or admins exists.
CREATE TABLE IF NOT EXISTS study_signups (
  course_id  text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  week       text NOT NULL,              -- its Monday, 'YYYY-MM-DD' in APP_TIMEZONE
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  slots      smallint[] NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (course_id, week, user_id)
);
CREATE TABLE IF NOT EXISTS study_runs (     -- the groups of a course and week were made (once)
  course_id text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  week      text NOT NULL,
  ran_at    bigint NOT NULL,
  PRIMARY KEY (course_id, week)
);
CREATE TABLE IF NOT EXISTS study_groups (
  id         text PRIMARY KEY,               -- 128 random bits
  course_id  text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  week       text NOT NULL,
  slot       smallint,                       -- the suggested hour
  slots      smallint[] NOT NULL,            -- every hour they share
  task       jsonb NOT NULL,
  created_at bigint NOT NULL,
  ends_at    bigint NOT NULL,                -- read-only from then
  expires_at bigint NOT NULL                 -- deleted then, with members and messages
);
CREATE INDEX IF NOT EXISTS study_groups_course_idx ON study_groups (course_id, week);
CREATE INDEX IF NOT EXISTS study_groups_expires_idx ON study_groups (expires_at);
CREATE TABLE IF NOT EXISTS study_members (
  group_id     text NOT NULL REFERENCES study_groups (id) ON DELETE CASCADE,
  user_id      text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  member_key   text NOT NULL,                -- what the other members see instead of the user id
  left_at      bigint,
  last_read_id bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS study_members_user_idx ON study_members (user_id);
CREATE TABLE IF NOT EXISTS study_messages (
  id         bigserial PRIMARY KEY,
  group_id   text NOT NULL REFERENCES study_groups (id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS study_messages_group_idx ON study_messages (group_id, id);
CREATE TABLE IF NOT EXISTS study_blocks (   -- never in a group together again (either way)
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  blocked_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS study_reports (  -- who reported whom and why; never what was written
  id          text PRIMARY KEY,
  course_id   text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  reporter_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reported_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason      text NOT NULL CHECK (reason IN ('rude', 'bullying', 'spam', 'inappropriate', 'other')),
  created_at  bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS study_reports_course_idx ON study_reports (course_id, created_at DESC);
CREATE TABLE IF NOT EXISTS study_clubs (    -- a speaking session a teacher planned for the course
  id         text PRIMARY KEY,
  course_id  text NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  starts_at  bigint NOT NULL,
  place      text NOT NULL DEFAULT '',
  created_by text REFERENCES users (id) ON DELETE SET NULL,
  created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS study_clubs_course_idx ON study_clubs (course_id, starts_at);
CREATE TABLE IF NOT EXISTS study_club_rsvps (
  club_id text NOT NULL REFERENCES study_clubs (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (club_id, user_id)
);

-- Schema 16: a daily reminder on Telegram. You connect from Settings: the app makes a one-time
-- link (t.me/<bot>?start=<token>; only its SHA-256 is stored, like password links), and pressing
-- Start in Telegram ties that chat to your profile. Nobody else, admins included, sees the chat id.
CREATE TABLE IF NOT EXISTS telegram_links (
  user_id       text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  chat_id       bigint NOT NULL UNIQUE,      -- one profile per Telegram chat
  reminders     boolean NOT NULL DEFAULT true,
  linked_at     bigint NOT NULL,
  last_sent_day text                         -- 'YYYY-MM-DD' (APP_TIMEZONE) of the last reminder: one a day
);
CREATE TABLE IF NOT EXISTS telegram_link_tokens (
  token_hash text PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  used_at    bigint
);
CREATE INDEX IF NOT EXISTS telegram_link_tokens_user_idx ON telegram_link_tokens (user_id);

-- Schema 17: sharing a result. Pressing Share makes a link (/s/<id>) to a snapshot of the result:
-- the first name, the test (or streak) and the score. Nothing else about the person is public, and
-- deleting the profile deletes its links.
CREATE TABLE IF NOT EXISTS shares (
  id         text PRIMARY KEY,                -- 96 random bits
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  ref        text NOT NULL,                   -- what was shared: 'test:<attempt id>' or 'streak:<days>'
  data       jsonb NOT NULL,
  created_at bigint NOT NULL,
  UNIQUE (user_id, ref)                       -- sharing the same thing again gives the same link
);

-- Schema 18: the daily der/die/das quiz in the public Telegram channel. One row per day, written
-- before posting, so the quiz goes out once; words don't come back for a while (see channel.ts).
CREATE TABLE IF NOT EXISTS channel_posts (
  day       text PRIMARY KEY,                 -- 'YYYY-MM-DD' in APP_TIMEZONE
  word_id   text NOT NULL,                    -- no foreign key: the history outlives a deleted word
  term      text NOT NULL,                    -- "der Hund", for the admin page
  posted_at bigint NOT NULL
);

-- A student's grammar practice, one row per topic ('perfekt'): rule results and verb schedules.
CREATE TABLE IF NOT EXISTS grammar_state (
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic      text NOT NULL,
  data       jsonb NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (user_id, topic)
);

-- Schema 23: the friends layer. Additive: the old class and cheers tables are untouched.
-- Every user reference cascades, so deleting a profile removes it from every list, feed and league.
-- A user's friends settings and handle. Not on users: the legacy users.username column is something else.
CREATE TABLE IF NOT EXISTS friend_profiles (
  user_id               text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  username              text,                       -- as typed; NULL until the one-time picker is done
  username_lower        text UNIQUE,                -- case-insensitive uniqueness
  username_set_at       bigint,                     -- drives the 30-day change cooldown
  find_mode             text NOT NULL DEFAULT 'all' CHECK (find_mode IN ('all', 'none')),
  hide_activity         boolean NOT NULL DEFAULT false,
  league_on             boolean NOT NULL DEFAULT true,
  avatar_color          smallint NOT NULL DEFAULT 0 CHECK (avatar_color BETWEEN 0 AND 7),
  invite_nonce          text,                       -- the code is HMAC(secret, user id + nonce): never stored
  invite_hash           text UNIQUE,                -- SHA-256 of the code
  invite_regenerated_at bigint,
  CHECK ((username IS NULL) = (username_lower IS NULL))
);
-- Names nobody else may take: a changed-away username (kept for its owner) or a deleted account's
-- (former_owner NULL). 90 days. No foreign key: the owner may be gone.
CREATE TABLE IF NOT EXISTS username_reservations (
  name_lower     text PRIMARY KEY,
  former_owner   text,
  reserved_until bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS username_reservations_until_idx ON username_reservations (reserved_until);
-- This whole script runs in one transaction under the advisory lock above, so the function and the
-- trigger below are replaced atomically, safely with several servers starting at once.
CREATE OR REPLACE FUNCTION friend_profile_deleted() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.username_lower IS NOT NULL THEN
    INSERT INTO username_reservations (name_lower, former_owner, reserved_until)
    VALUES (OLD.username_lower, NULL, (extract(epoch FROM now()) * 1000)::bigint + 7776000000)
    ON CONFLICT (name_lower) DO UPDATE SET former_owner = NULL, reserved_until = excluded.reserved_until;
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS friend_profile_deleted ON friend_profiles;
CREATE TRIGGER friend_profile_deleted AFTER DELETE ON friend_profiles FOR EACH ROW EXECUTE FUNCTION friend_profile_deleted();

-- One row per request attempt. "Active" = pending or declined (a declined request still looks pending
-- to its sender until it expires); at most one active request per ordered pair. shadow = stored
-- for the sender only: the receiver never sees it.
CREATE TABLE IF NOT EXISTS friend_requests (
  id         text PRIMARY KEY,
  sender     text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  receiver   text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  state      text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  shadow     boolean NOT NULL DEFAULT false,
  shadow_reason text, -- why it is silent; only 'decline_bar' may be lifted by Allow (CHECK added below, so a v23 draft database gets it too)
  via        text NOT NULL CHECK (via IN ('search', 'link')),
  created_at bigint NOT NULL,
  decided_at bigint,
  expires_at bigint NOT NULL,
  CHECK (sender <> receiver)
);
ALTER TABLE friend_requests ADD COLUMN IF NOT EXISTS shadow_reason text; -- a database that already ran an earlier draft of 23
ALTER TABLE friend_requests DROP CONSTRAINT IF EXISTS friend_requests_shadow_reason_check;
ALTER TABLE friend_requests ADD CONSTRAINT friend_requests_shadow_reason_check CHECK (shadow_reason IN ('decline_bar', 'cancel_wait', 'rerequest_cap', 'invite_throttle', 'blocked', 'inbox_full'));
CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_active_key ON friend_requests (sender, receiver) WHERE state IN ('pending', 'declined');
CREATE INDEX IF NOT EXISTS friend_requests_inbox_idx ON friend_requests (receiver, created_at DESC) WHERE state = 'pending' AND NOT shadow;
CREATE INDEX IF NOT EXISTS friend_requests_sent_idx ON friend_requests (sender, created_at DESC);
CREATE INDEX IF NOT EXISTS friend_requests_expiry_idx ON friend_requests (expires_at) WHERE state IN ('pending', 'declined');

-- The caps are checked and written under per-user advisory locks (taken in a fixed order, so two
-- requests never deadlock), inside one function: every statement of a function sees the writes of
-- the one before it, so two racing requests cannot both slip under a cap.
CREATE OR REPLACE FUNCTION friend_lock_pair(p_a text, p_b text) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE lo int := least(hashtext('friends:' || p_a), hashtext('friends:' || p_b));
        hi int := greatest(hashtext('friends:' || p_a), hashtext('friends:' || p_b));
BEGIN
  PERFORM pg_advisory_xact_lock(lo);
  IF hi <> lo THEN PERFORM pg_advisory_xact_lock(hi); END IF;
END $$;

-- One send. Returns 'ok' or 'outgoing' (the sender already has 20 active requests). A real request
-- into a full inbox (200) is stored as a shadow instead.
CREATE OR REPLACE FUNCTION friend_add_request(p_id text, p_sender text, p_receiver text, p_shadow boolean, p_reason text, p_via text, p_now bigint, p_expires bigint, p_ok boolean)
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_shadow boolean := p_shadow; v_reason text := p_reason;
BEGIN
  IF NOT p_ok THEN RETURN 'ok'; END IF;
  PERFORM friend_lock_pair(p_sender, p_receiver);
  IF (SELECT count(*) FROM friend_requests WHERE sender = p_sender AND state IN ('pending', 'declined') AND expires_at > p_now) >= 20 THEN RETURN 'outgoing'; END IF;
  -- a block that landed after the caller looked (before we got the locks) still turns this into a shadow
  IF NOT v_shadow AND EXISTS (SELECT 1 FROM friend_blocks WHERE (blocker = p_sender AND blocked = p_receiver) OR (blocker = p_receiver AND blocked = p_sender)) THEN
    v_shadow := true; v_reason := 'blocked';
  END IF;
  IF NOT v_shadow AND (SELECT count(*) FROM friend_requests WHERE receiver = p_receiver AND state = 'pending' AND NOT shadow AND expires_at > p_now) >= 200 THEN
    v_shadow := true; v_reason := 'inbox_full';
  END IF;
  INSERT INTO friend_requests (id, sender, receiver, shadow, shadow_reason, via, created_at, expires_at)
  VALUES (p_id, p_sender, p_receiver, v_shadow, CASE WHEN v_shadow THEN v_reason END, p_via, p_now, p_expires)
  ON CONFLICT (sender, receiver) WHERE state IN ('pending', 'declined') DO NOTHING;
  -- sending first lifts a decline bar the receiver had set, and discards the receiver's own shadow request to me
  UPDATE friend_memory SET allowed = true WHERE sender = p_receiver AND receiver = p_sender;
  DELETE FROM friend_requests WHERE sender = p_receiver AND receiver = p_sender AND shadow AND state IN ('pending', 'declined');
  RETURN 'ok';
END $$;

-- Accept a real pending request to p_me. 'ok', 'unavailable' (any reason, or the sender is full) or 'full' (p_me is).
CREATE OR REPLACE FUNCTION friend_accept(p_id text, p_me text, p_now bigint, p_cap int) RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_sender text;
BEGIN
  SELECT sender INTO v_sender FROM friend_requests WHERE id = p_id AND receiver = p_me AND state = 'pending' AND NOT shadow AND expires_at > p_now;
  IF v_sender IS NULL THEN RETURN 'unavailable'; END IF;
  PERFORM friend_lock_pair(v_sender, p_me);
  SELECT sender INTO v_sender FROM friend_requests WHERE id = p_id AND receiver = p_me AND state = 'pending' AND NOT shadow AND expires_at > p_now; -- still so, now that we hold the locks
  IF v_sender IS NULL THEN RETURN 'unavailable'; END IF;
  IF (SELECT count(*) FROM friendships WHERE user_a = v_sender OR user_b = v_sender) >= p_cap THEN RETURN 'unavailable'; END IF;
  IF (SELECT count(*) FROM friendships WHERE user_a = p_me OR user_b = p_me) >= p_cap THEN RETURN 'full'; END IF;
  UPDATE friend_requests SET state = 'accepted', decided_at = p_now WHERE id = p_id;
  INSERT INTO friendships (user_a, user_b, created_at) VALUES (least(v_sender, p_me), greatest(v_sender, p_me), p_now) ON CONFLICT DO NOTHING;
  DELETE FROM friend_requests WHERE sender = p_me AND receiver = v_sender AND state IN ('pending', 'declined');
  RETURN 'ok';
END $$;

-- Declines and cancels per ordered pair (sender -> receiver), for the re-request bars.
CREATE TABLE IF NOT EXISTS friend_memory (
  sender          text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  receiver        text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  decline_count   integer NOT NULL DEFAULT 0,
  last_decline_at bigint,
  last_cancel_at  bigint,
  allowed         boolean NOT NULL DEFAULT false,   -- the receiver lifted the bar; the next decline clears it
  PRIMARY KEY (sender, receiver)
);
CREATE INDEX IF NOT EXISTS friend_memory_receiver_idx ON friend_memory (receiver);

-- An unordered pair stored once (user_a < user_b); mute flags are per side and viewer-only.
CREATE TABLE IF NOT EXISTS friendships (
  user_a     text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_b     text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,                       -- when it was accepted: older feed events stay hidden
  mute_a     boolean NOT NULL DEFAULT false,        -- user_a muted user_b
  mute_b     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX IF NOT EXISTS friendships_b_idx ON friendships (user_b);

CREATE TABLE IF NOT EXISTS friend_blocks (
  blocker    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  blocked    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  PRIMARY KEY (blocker, blocked)
);
CREATE INDEX IF NOT EXISTS friend_blocks_blocked_idx ON friend_blocks (blocked);

-- The new cheer (the old cheers table is a different thing). One per (from, to, day); deleting the row removes it.
CREATE TABLE IF NOT EXISTS friend_cheers (
  from_user  text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_user    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day        text NOT NULL,
  created_at bigint NOT NULL,
  PRIMARY KEY (from_user, day, to_user)             -- the daily quota counts by (from_user, day)
);
CREATE INDEX IF NOT EXISTS friend_cheers_to_idx ON friend_cheers (to_user);

-- XP per user and Tashkent day (capped at 300 by addXp). The league sums it per week.
CREATE TABLE IF NOT EXISTS xp_days (
  user_id    text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day        text NOT NULL,
  xp         integer NOT NULL DEFAULT 0 CHECK (xp BETWEEN 0 AND 300),
  updated_at bigint NOT NULL,
  PRIMARY KEY (user_id, day)
);

-- Written at event time, kept 30 days (purgeFeed). target_user is set for 'cheered' only.
CREATE TABLE IF NOT EXISTS feed_events (
  id          bigserial PRIMARY KEY,
  actor       text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type        text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  day         text NOT NULL,
  target_user text REFERENCES users (id) ON DELETE CASCADE,
  created_at  bigint NOT NULL
);
ALTER TABLE feed_events DROP CONSTRAINT IF EXISTS feed_events_type_check; -- replaced, so an earlier draft's narrower list is gone
ALTER TABLE feed_events ADD CONSTRAINT feed_events_type_check CHECK (type IN ('lesson', 'lessons', 'streak', 'level', 'cheered'));
CREATE INDEX IF NOT EXISTS feed_events_actor_idx ON feed_events (actor, created_at DESC);
CREATE INDEX IF NOT EXISTS feed_events_target_idx ON feed_events (target_user, created_at DESC) WHERE target_user IS NOT NULL;
CREATE INDEX IF NOT EXISTS feed_events_created_idx ON feed_events (created_at);
CREATE UNIQUE INDEX IF NOT EXISTS feed_events_cheer_key ON feed_events (actor, target_user, day) WHERE type = 'cheered';

-- The three functions are internal helpers of this server (the table owner): nobody else may call them
-- through Supabase's REST API. The roles only exist on Supabase, hence the guards.
DO $$ BEGIN
  REVOKE EXECUTE ON FUNCTION friend_lock_pair(text, text), friend_add_request(text, text, text, boolean, text, text, bigint, bigint, boolean), friend_accept(text, text, bigint, int) FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION friend_lock_pair(text, text), friend_add_request(text, text, text, boolean, text, text, bigint, bigint, boolean), friend_accept(text, text, bigint, int) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION friend_lock_pair(text, text), friend_add_request(text, text, text, boolean, text, text, bigint, bigint, boolean), friend_accept(text, text, bigint, int) FROM authenticated;
  END IF;
END $$;

-- Supabase also publishes the public schema through its REST API. Row Level Security with no
-- policies closes that door: only this server (connecting as the table owner) reads the data.
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE users    ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE words    ENABLE ROW LEVEL SECURITY;
ALTER TABLE cards    ENABLE ROW LEVEL SECURITY;
ALTER TABLE prefs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheers   ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_signups ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_club_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_link_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE grammar_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE username_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_cheers ENABLE ROW LEVEL SECURITY;
ALTER TABLE xp_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE feed_events ENABLE ROW LEVEL SECURITY;

INSERT INTO settings (key, value) VALUES ('schema_version', '${SCHEMA_VERSION}')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
COMMIT;
`;

/**
 * Fill the analytics columns from history the app already kept: every card stores its last 30
 * answers. Runs once per database (the settings flag), in one statement.
 */
const BACKFILL = `
WITH once AS (
  INSERT INTO settings (key, value) VALUES ('analytics_backfill', '1') ON CONFLICT (key) DO NOTHING RETURNING 1
), entries AS (
  SELECT c.user_id, c.word_id, (e->>'t')::numeric::bigint AS t, e->>'r' AS r, e->>'k' AS k, (e->>'i')::numeric AS i
  FROM cards c CROSS JOIN once,
  LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(c.data->'f'->'log') = 'array' THEN c.data->'f'->'log' ELSE '[]'::jsonb END ||
    CASE WHEN jsonb_typeof(c.data->'r'->'log') = 'array' THEN c.data->'r'->'log' ELSE '[]'::jsonb END
  ) AS e
), mastered AS (
  UPDATE cards c SET mastered_at = m.t
  FROM (SELECT user_id, word_id, min(t) AS t FROM entries WHERE i >= 21 GROUP BY 1, 2) m
  WHERE c.user_id = m.user_id AND c.word_id = m.word_id AND c.mastered_at IS NULL
)
INSERT INTO activity (user_id, day, reviews, recalled)
SELECT user_id, to_char(to_timestamp(t / 1000.0) AT TIME ZONE $1, 'YYYY-MM-DD'), count(*), count(*) FILTER (WHERE r IN ('good', 'easy'))
FROM entries WHERE k = 'review' GROUP BY 1, 2
ON CONFLICT (user_id, day) DO UPDATE SET reviews = excluded.reviews, recalled = excluded.recalled`;

async function backfillAnalytics(db: Db): Promise<void> {
  try {
    await db.query(BACKFILL, [safeTimeZone(process.env.APP_TIMEZONE)]);
  } catch (e) {
    // Only the history before this version is affected; new answers are counted as they come in.
    console.error('Karteikasten: could not fill in past analytics.', (e as Error).message);
  }
}

const STATUS = `SELECT (SELECT value FROM settings WHERE key = 'schema_version') AS version,
                       (SELECT count(*) FROM users WHERE role = 'admin')::int AS admins`;

async function migrate(db: Db): Promise<void> {
  let status = await db.query(STATUS).catch(() => null); // fails when the tables don't exist yet
  if (status?.rows[0]?.version !== SCHEMA_VERSION) {
    await db.query(SCHEMA);
    const now = Date.now();
    // The built-in courses. An existing course is left as it is (a teacher may have renamed it).
    await db.query(
      `INSERT INTO courses (id, name, target_lang, note, sort, created_at)
       SELECT x.id, x.name, x."targetLang", x.note, x.sort, $2 FROM jsonb_to_recordset($1::jsonb)
         AS x(id text, name text, "targetLang" text, note text, sort int)
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(SEED_COURSES), now],
    );
    // Load each built-in list (Lektion 3, Lektion 5, …) as shared words of its course, once per
    // database. One statement per list, so it happens exactly once even with several servers,
    // and deleting the words later doesn't bring them back. Words the course already has (same
    // term, shared) are skipped, so a list typed in by hand isn't doubled.
    for (const pack of SEED_PACKS) {
      await db.query(
        `WITH first AS (INSERT INTO settings (key, value) VALUES ($3, '1') ON CONFLICT (key) DO NOTHING RETURNING 1)
         INSERT INTO words (id, owner_id, course_id, data, updated_at)
         SELECT x.id, NULL, $4, x.data, $2 FROM jsonb_to_recordset($1::jsonb) AS x(id text, data jsonb), first
         WHERE NOT EXISTS (
           SELECT 1 FROM words w WHERE w.owner_id IS NULL AND w.course_id = $4 AND lower(w.data->>'term') = lower(x.data->>'term')
         )
         ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(Object.values(packWords(pack, now)).map(({ id, ...data }) => ({ id, data }))), now, pack.flag, pack.course],
      );
    }
    await backfillAnalytics(db);
    status = await db.query(STATUS);
  }
  if (Number(status.rows[0].admins) === 0) {
    console.log(
      process.env.ADMIN_EMAILS?.trim()
        ? '\n  Karteikasten: no teacher yet. Sign in with Google as an ADMIN_EMAILS address (or sign up, then confirm the address once with “Forgot password”) to become the admin.\n'
        : '\n  Karteikasten: no teacher yet. Set ADMIN_EMAILS to your email address (see .env.example), then sign in with it.\n',
    );
  }
}

/* ---------- connecting ---------- */

const g = globalThis as typeof globalThis & { __kkDb?: { db: Db; ready: Promise<void> } };

// BIGINT (ms timestamps, counts) and NUMERIC come back from Postgres as strings by default.
// Our values fit safely in a JavaScript number, so read them as numbers.
const toNumber = (v: string) => Number(v);
const typeParser = ((oid: number, format?: string) =>
  oid === 20 || oid === 1700 ? toNumber : pg.types.getTypeParser(oid, format as 'text')) as typeof pg.types.getTypeParser;

/** A setup mistake (not a database outage): DATABASE_URL missing, malformed or still a template. */
export class DbConfigError extends Error {
  constructor(public problem: 'missing' | 'bad-url' | 'placeholder', message: string) {
    super(message);
  }
}

/**
 * Read DATABASE_URL. Passwords often contain characters that mean something in a URL
 * (@ # / ? % +); when the string doesn't parse, the password is URL-encoded for you.
 * Common paste mistakes are forgiven: surrounding quotes, or a leading "DATABASE_URL=".
 * Errors never repeat the string, so the password can't end up in logs.
 */
export function parseDatabaseUrl(raw: string): URL {
  const text = raw
    .trim()
    .replace(/^DATABASE_URL\s*=\s*/, '')
    .replace(/^(['"])([\s\S]*)\1$/, '$2')
    .trim();
  if (/\[YOUR-PASSWORD\]/i.test(text)) {
    throw new DbConfigError('placeholder', 'DATABASE_URL still contains [YOUR-PASSWORD]. Replace it, brackets included, with your database password.');
  }
  try {
    return new URL(text);
  } catch {
    // postgresql://USER:PASSWORD@HOST:PORT/DB?… — the password runs up to the last @.
    const m = /^(postgres(?:ql)?:\/\/)([^:/?#@]+):(.*)@([^@/?#]+(?:\/[^?#]*)?(?:\?[^#]*)?)$/.exec(text);
    if (m) {
      try {
        return new URL(`${m[1]}${m[2]}:${encodeURIComponent(m[3])}@${m[4]}`);
      } catch {
        /* fall through */
      }
    }
    throw new DbConfigError(
      'bad-url',
      'DATABASE_URL is not a valid connection string. Copy it again from Supabase → Connect, and replace [YOUR-PASSWORD] (brackets included) with your database password.',
    );
  }
}

function poolConfig(): pg.PoolConfig {
  const raw = process.env.DATABASE_URL;
  if (!raw?.trim()) {
    throw new DbConfigError(
      'missing',
      'DATABASE_URL is not set on this server. Locally it goes in .env.local; on Vercel in Project → Settings → Environment Variables (then redeploy).',
    );
  }
  const url = parseDatabaseUrl(raw);
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname) || url.searchParams.get('sslmode') === 'disable';
  url.searchParams.delete('sslmode'); // TLS is configured below
  url.searchParams.delete('pgbouncer'); // a Prisma setting some guides add; not used here
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n');
  return {
    connectionString: url.toString(),
    // Supabase requires TLS. With DATABASE_CA_CERT (Supabase → Settings → Database → SSL) the
    // server's certificate is verified too; without it the connection is encrypted but not pinned.
    ssl: local ? false : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
    max: Number(process.env.DATABASE_POOL_MAX) || 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    types: { getTypeParser: typeParser },
  };
}

function pgDb(): Db {
  const pool = new pg.Pool(poolConfig());
  // A dropped idle connection must not crash the server; the pool replaces it.
  pool.on('error', (e) => console.error('Karteikasten: database connection error.', e.message));
  return {
    async query<R extends Row>(text: string, params?: unknown[]) {
      const r = (await pool.query(text, params)) as pg.QueryResult<R> | pg.QueryResult<R>[];
      const last = Array.isArray(r) ? r[r.length - 1] : r; // a script returns one result per statement
      return { rows: last?.rows ?? [], rowCount: last?.rowCount ?? 0 };
    },
  };
}

function open(db: Db) {
  const ready = migrate(db);
  g.__kkDb = { db, ready };
  ready.catch(() => {
    if (g.__kkDb?.db === db) g.__kkDb = undefined; // let the next request retry
  });
}

/**
 * Temporary stand-in for Supabase: USE_LOCAL_DB=1 runs the app on an in-memory Postgres (PGlite)
 * with the built-in words and two fixed users. Nothing is saved; everything resets on restart.
 * ponytail: dev only (PGlite is a devDependency); remove the env var to use DATABASE_URL again.
 */
const LOCAL_USERS = [
  { id: 'local-admin', username: 'admin', displayName: 'Admin', role: 'admin' },
  { id: 'local-student', username: 'student', displayName: 'Student', role: 'student' },
];

async function localDb(): Promise<Db> {
  const { PGlite, types } = await import('@electric-sql/pglite');
  const pglite = await PGlite.create({ parsers: { [types.INT8]: Number, [types.NUMERIC]: Number } });
  const db: Db = {
    async query<R extends Row>(text: string, params?: unknown[]) {
      const r = params?.length ? await pglite.query<R>(text, params) : ((await pglite.exec(text)).at(-1) as { rows: R[]; affectedRows?: number } | undefined);
      const rows = (r?.rows ?? []) as R[];
      return { rows, rowCount: Math.max(r?.affectedRows ?? 0, rows.length) };
    },
  };
  await migrate(db);
  const hash = await hashPassword('german123');
  for (const u of LOCAL_USERS) {
    await db.query(
      `INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [u.id, u.username, u.displayName, hash, u.role, Date.now()],
    );
  }
  console.log('\n  Karteikasten: USE_LOCAL_DB is on, so nothing is saved. Log in as admin or student, password german123.\n');
  return db;
}

export async function getDb(): Promise<Db> {
  if (!g.__kkDb) {
    if (process.env.USE_LOCAL_DB === '1') {
      const db = localDb();
      g.__kkDb = { db: undefined as unknown as Db, ready: db.then((d) => void (g.__kkDb!.db = d)) };
      g.__kkDb.ready.catch(() => (g.__kkDb = undefined));
    } else open(pgDb());
  }
  await g.__kkDb!.ready;
  return g.__kkDb!.db;
}

/** Tests: run the app's queries against another database (an in-memory Postgres). */
export function setDatabase(db: Db): void {
  open(db);
}
