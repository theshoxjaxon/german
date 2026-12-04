'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { errorCopy, FRIENDS_SEGMENTS, type FriendsSegment } from '@/lib/friends';
import { fapi, FriendsError, refreshBadge, useFetched, type FeedItemData, type FriendData, type LeagueData } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { Icon } from '../ui';
import { FriendsShell, useFr } from './FriendsShell';
import { ConfirmSheet, EmptyState, ErrorLine, FrAvatar, OverflowMenu, Skeleton } from './kit';
import { RequestGroup, useRequests } from './Requests';

export function FriendsHome({ segment }: { segment: FriendsSegment }) {
  return <FriendsShell><Home segment={segment} /></FriendsShell>;
}

function Home({ segment }: { segment: FriendsSegment }) {
  const { t, tn } = useT();
  const { me } = useFr();
  const list = useFetched<FriendData[]>('/people');
  const friends = list.data;
  const req = useRequests();
  const changed = () => { list.reload(); req.load(); void refreshBadge(); };

  if (list.error && !friends) return <ErrorLine text="We couldn't load your friends." onRetry={list.reload} />;
  if (!friends || (!req.data && !req.error)) return <Skeleton rows={4} />;
  const incoming = req.data?.received ?? [];

  if (friends.length === 0) {
    // The same block for /friends, /friends/league and /friends/people (the address stays as it is)
    return (
      <>
        <h1 className="fr-title">{t('Friends')}</h1>
        {req.error ? <ErrorLine text="We couldn't load requests." onRetry={req.load} /> : incoming.length > 0 && (
          <section className="fr-gap" aria-labelledby="req-in">
            <h2 className="fr-h2" id="req-in">{t('Received')}</h2>
            <RequestGroup direction="in" rows={incoming} limit={5} onChanged={changed} />
            {incoming.length > 5 && <Link className="fr-banner" href="/friends/add#requests">{tn(incoming.length, '1 person asked to be your friend', '{n} people asked to be your friend')}</Link>}
          </section>
        )}
        <ZeroBlock demote={incoming.length > 0} username={me.username ?? ''} name={me.displayName} color={me.avatarColor} />
        {(req.data?.sent.length ?? 0) > 0 && incoming.length === 0 && (
          <section className="fr-gap">
            <h2 className="fr-h2">{t('Sent')}</h2>
            <RequestGroup direction="out" rows={req.data!.sent} onChanged={changed} />
          </section>
        )}
      </>
    );
  }

  return (
    <>
      <div className="fr-bar" style={{ paddingTop: 24 }}>
        <h1 className="fr-title" style={{ padding: 0 }}>{t('Friends')}</h1>
        <Link className="icon-btn" href="/friends/add" aria-label={t('Add friends')}><Icon name="plus" /></Link>
      </div>
      {incoming.length > 0 && <Link className="fr-banner" href="/friends/add#requests">{tn(incoming.length, '1 person asked to be your friend', '{n} people asked to be your friend')}</Link>}
      <Segments current={segment} />
      <div id="fr-panel" role="tabpanel">
        {segment === 'feed' && <Feed />}
        {segment === 'league' && <League />}
        {segment === 'people' && <People friends={friends} onChanged={changed} />}
      </div>
    </>
  );
}

/** Set when an arrow key moved to another segment: the new page's tab list takes focus when it mounts. */
let refocusTab = false;

function Segments({ current }: { current: FriendsSegment }) {
  const { t } = useT();
  const router = useRouter();
  useEffect(() => {
    if (!refocusTab) return;
    refocusTab = false;
    document.querySelector<HTMLElement>('.fr-seg [role="tab"][aria-selected="true"]')?.focus();
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    const i = FRIENDS_SEGMENTS.findIndex((s) => s.id === current);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const s = FRIENDS_SEGMENTS[(next + FRIENDS_SEGMENTS.length) % FRIENDS_SEGMENTS.length];
    refocusTab = true;
    router.replace(s.href);
  };
  return (
    <div className="fr-seg" role="tablist" aria-label={t('Friends')} onKeyDown={onKey}>
      {FRIENDS_SEGMENTS.map((s) => (
        <Link key={s.id} href={s.href} role="tab" aria-selected={s.id === current} aria-controls="fr-panel" tabIndex={s.id === current ? 0 : -1} replace>{t(s.label)}</Link>
      ))}
    </div>
  );
}

function ZeroBlock({ demote, username, name, color }: { demote: boolean; username: string; name: string; color: number }) {
  const { t } = useT();
  return (
    <>
      <EmptyState eyebrow="Friends" title="Study is easier with someone"
        body="Add a friend to see each other's streaks and run a weekly league. Only people you accept can see your streak and XP in the app. Result cards you share are public.">
        <div className="btn-row">
          <Link className={`btn ${demote ? '' : 'btn-primary'}`} href="/friends/add">{t('Add a friend')}</Link>
          <Link className="btn" href="/friends/add#invite">{t('Share my invite link')}</Link>
        </div>
      </EmptyState>
      <section className="fr-card fr-gap" aria-labelledby="how">
        <h2 className="fr-h3" id="how">{t('How it works')}</h2>
        <p className="fr-body">{t('1. Find a friend by @username or share your link.')}</p>
        <p className="fr-body">{t('2. They accept.')}</p>
        <p className="fr-body">{t("3. You'll see each other's streaks and weekly XP.")}</p>
      </section>
      <section className="fr-gap">
        <h2 className="fr-h3">{t('Your profile')}</h2>
        <div className="fr-card fr-row" style={{ padding: 12 }}>
          <FrAvatar name={name} color={color} />
          <div className="fr-grow"><span className="fr-name">{name}</span><span className="fr-handle">@{username}</span></div>
        </div>
        <p className="fr-caption">{t('Only you can see this card.')}</p>
      </section>
    </>
  );
}

/* ---------- feed ---------- */
function eventText(t: ReturnType<typeof useT>['t'], it: FeedItemData): string {
  const name = it.actor?.name ?? '';
  const n = Number(it.payload.n ?? it.payload.level ?? it.payload.streak ?? it.count);
  switch (it.type) {
    case 'lesson': return t('{name} finished {lesson}', { name, lesson: String(it.payload.lesson ?? '') });
    case 'lessons': return t('{name} finished {n} lessons', { name, n: it.count });
    case 'streak': return t('{name} reached a {n}-day streak', { name, n });
    case 'level': return t('{name} reached level {n}', { name, n });
    case 'cheered': return it.count > 1 ? t('{n} friends cheered you', { n: it.count }) : t('{name} cheered you', { name });
  }
}

function Feed() {
  const { t, lang } = useT();
  const { toast } = useFr();
  const first = useFetched<{ items: FeedItemData[]; next: string | null }>('/feed');
  const [extra, setExtra] = useState<{ items: FeedItemData[]; next: string | null } | null>(null); // pages after the first (Load more)
  const [flips, setFlips] = useState<Record<string, boolean>>({}); // cheer toggles made here, by @username
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const next = extra ? extra.next : (first.data?.next ?? null);
  const items = first.data ? [...first.data.items, ...(extra?.items ?? [])].map((x) => (x.actor && x.actor.username in flips ? { ...x, cheered: flips[x.actor.username] } : x)) : null;
  const load = async (cursor: string) => {
    try {
      const r = await fapi<{ items: FeedItemData[]; next: string | null }>(`/feed?cursor=${encodeURIComponent(cursor)}`);
      setExtra((old) => ({ items: [...(old?.items ?? []), ...r.items], next: r.next }));
      setError(false);
    } catch {
      setError(true);
    }
    setMore(false);
  };

  const setCheer = async (it: FeedItemData, on: boolean) => {
    const u = it.actor?.username;
    if (!u) return;
    const flip = (v: boolean) => setFlips((f) => ({ ...f, [u]: v }));
    flip(on);
    try {
      await fapi(`/people/${encodeURIComponent(u)}/cheer`, { method: on ? 'PUT' : 'DELETE' });
      const undo = () => { flip(false); void fapi(`/people/${encodeURIComponent(u)}/cheer`, { method: 'DELETE' }).catch(() => flip(true)); };
      toast(on ? { text: t('Cheered'), onUndo: undo } : { text: t('Cheer removed') });
    } catch (e) {
      flip(!on);
      const err = e as FriendsError;
      toast({ text: t(errorCopy(err.status, err.key)) });
    }
  };

  if (first.error && !items) return <ErrorLine text="We couldn't load the feed." onRetry={first.reload} />;
  if (!items) return <Skeleton rows={4} />;
  if (items.length === 0) return <p className="fr-body" style={{ paddingBlock: 16 }}>{t('Quiet today. Be the first to finish a lesson.')}</p>;
  const when = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="fr-gap">
      <ul className="fr-list">
        {items.map((it, i) => (
          <li key={`${it.type}-${it.at}-${i}`} className="fr-row">
            <FrAvatar name={it.actor?.name ?? '?'} color={it.actor?.avatarColor ?? 0} />
            <div className="fr-grow">
              <span className="fr-body">{eventText(t, it)}</span>
              <span className="fr-caption">{when.format(it.at)}</span>
            </div>
            {it.actor && (
              <button type="button" className={`btn${it.cheered ? ' fr-cheered' : ''}`} aria-pressed={!!it.cheered} onClick={() => void setCheer(it, !it.cheered)}>
                {t(it.cheered ? 'Cheered' : 'Cheer')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <ErrorLine text="We couldn't load the feed." onRetry={() => next && void load(next)} />}
      {next && <button type="button" className="btn" disabled={more} aria-busy={more} onClick={() => { setMore(true); void load(next); }}>{more ? '...' : t('Load more')}</button>}
    </div>
  );
}

/* ---------- league ---------- */
function League() {
  const { t } = useT();
  const { data, error, reload } = useFetched<LeagueData>('/league');
  if (error && !data) return <ErrorLine text="We couldn't load the league." onRetry={reload} />;
  if (!data) return <Skeleton rows={5} />;
  const lead = data.leader.kind === 'leading' || data.leader.kind === 'last'
    ? t('Leading this week: {name}, {xp} XP', { name: data.leader.names.join(', '), xp: data.rows.find((r) => r.rank === 1)?.xp ?? 0 })
    : t('No winner yet this week.');
  return (
    <div className="fr-gap">
      <div className="fr-gap" style={{ gap: 4 }}>
        <p className="fr-h3">{t('Ends in {time}', { time: data.endsIn })}</p>
        <p className="fr-body">{lead}</p>
        <p className="fr-caption">{t('Only friends you accepted are here.')}</p>
      </div>
      {data.alone && <p className="fr-note">{t("Your friends have hidden themselves from this week's league.")}</p>}
      <ul className="fr-list">
        {data.rows.map((r) => (
          <li key={r.username + r.me} className={`fr-row${r.me ? ' fr-me' : ''}`}>
            <span className="fr-rank">{r.rank ?? '-'}</span>
            <FrAvatar name={r.name} color={r.avatarColor} />
            <div className="fr-grow">
              <span className="fr-name">{r.name}</span>
              {r.me && <span className="fr-caption">{t('You')}{data.hiddenSelf ? ` · ${t("You're hidden from your friends' league.")}` : ''}</span>}
            </div>
            <span className="fr-xp">{r.xp} XP</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- people ---------- */
function People({ friends, onChanged }: { friends: FriendData[]; onChanged: () => void }) {
  const { t } = useT();
  const { toast } = useFr();
  const [confirm, setConfirm] = useState<{ kind: 'remove' | 'block'; f: FriendData } | null>(null);
  const [busy, setBusy] = useState(false);
  const u = (f: FriendData) => encodeURIComponent(f.username);

  const mute = async (f: FriendData) => {
    try {
      await fapi(`/people/${u(f)}/mute`, { method: f.muted ? 'DELETE' : 'PUT' });
      onChanged();
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
    }
  };
  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'remove') await fapi(`/people/${u(confirm.f)}`, { method: 'DELETE' });
      else await fapi('/blocks', { method: 'POST', body: { username: confirm.f.username } });
      toast({ text: t(confirm.kind === 'remove' ? '{name} removed' : '{name} blocked', { name: confirm.f.name }) });
      onChanged();
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
    }
    setBusy(false);
    setConfirm(null);
  };
  return (
    <>
      <ul className="fr-list">
        {friends.map((f) => (
          <li key={f.username} className="fr-row">
            <FrAvatar name={f.name} color={f.avatarColor} />
            <Link className="fr-grow fr-text" href={`/u/${f.username}`} prefetch={false} style={{ textDecoration: 'none', color: 'inherit' }}>
              <span className="fr-name">{f.name}</span>
              <span className="fr-handle">@{f.username}</span>
            </Link>
            {f.streak != null && <span className="fr-handle" style={{ color: 'var(--flame-text)' }}>{f.streak}</span>}
            <OverflowMenu items={[
              { label: f.muted ? 'Unmute' : 'Mute', onSelect: () => void mute(f) },
              { label: 'Remove friend', onSelect: () => setConfirm({ kind: 'remove', f }) },
              { label: 'Block', danger: true, onSelect: () => setConfirm({ kind: 'block', f }) },
            ]} />
          </li>
        ))}
      </ul>
      {confirm && (
        <ConfirmSheet
          title={t(confirm.kind === 'remove' ? 'Remove {name}?' : 'Block {name}?', { name: confirm.f.name })}
          body={t(confirm.kind === 'remove' ? "You'll stop seeing each other's activity." : "They won't see your activity, and their requests won't reach you. You can unblock in Settings.")}
          confirmLabel={t(confirm.kind === 'remove' ? 'Remove' : 'Block')} destructive busy={busy} onConfirm={() => void run()} onCancel={() => setConfirm(null)} />
      )}
    </>
  );
}
