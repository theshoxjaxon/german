'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorCopy } from '@/lib/friends';
import { fapi, FriendsError, useFetched } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { ConfirmSheet, ErrorLine, FrAvatar, OverflowMenu, Skeleton } from './kit';
import { FriendsShell, useFr } from './FriendsShell';

interface ProfileData {
  username: string; name: string; avatarColor: number; since: number; muted: boolean;
  level: number; totalXp: number; cheered: boolean; streak?: number; weeklyXp?: number; achievements: string[];
}

/** A friend's profile (spec 5.8). The proxy already answered 404 for anyone who is not a friend, so this only renders friends. */
export function FriendProfile({ username }: { username: string }) {
  return <FriendsShell title="Friends"><Profile username={username} /></FriendsShell>;
}

function Profile({ username }: { username: string }) {
  const { t, lang } = useT();
  const { toast } = useFr();
  const router = useRouter();
  const [flip, setCheered] = useState<boolean | null>(null); // a cheer toggled here; until then, what the server says
  const [confirm, setConfirm] = useState<'remove' | 'block' | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/people/${encodeURIComponent(username)}`;
  const { data: p, error, reload: load } = useFetched<ProfileData>(base);

  if (error && !p) return <ErrorLine text="We couldn't load your profile." onRetry={load} />;
  if (!p) return <Skeleton rows={3} />;
  const cheered = flip ?? p.cheered;

  const cheer = async () => {
    const on = !cheered;
    setCheered(on);
    try {
      await fapi(`${base}/cheer`, { method: on ? 'PUT' : 'DELETE' });
      const undo = () => { setCheered(false); void fapi(`${base}/cheer`, { method: 'DELETE' }).catch(() => setCheered(true)); };
      toast(on ? { text: t('Cheered'), onUndo: undo } : { text: t('Cheer removed') });
    } catch (e) {
      setCheered(!on);
      const f = e as FriendsError;
      toast({ text: t(errorCopy(f.status, f.key)) });
    }
  };
  const run = async () => {
    setBusy(true);
    try {
      if (confirm === 'remove') await fapi(base, { method: 'DELETE' });
      else await fapi('/blocks', { method: 'POST', body: { username: p.username } });
      router.replace('/friends/people');
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
      setBusy(false);
      setConfirm(null);
    }
  };
  const mute = async () => {
    try {
      await fapi(`${base}/mute`, { method: p.muted ? 'DELETE' : 'PUT' });
      load();
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
    }
  };
  const since = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(p.since);

  return (
    <>
      <section className="fr-gap" style={{ paddingTop: 24 }}>
        <div className="fr-bar" style={{ alignItems: 'flex-start' }}>
          <FrAvatar name={p.name} color={p.avatarColor} large />
          <OverflowMenu items={[
            { label: p.muted ? 'Unmute' : 'Mute', onSelect: () => void mute() },
            { label: 'Remove friend', onSelect: () => setConfirm('remove') },
            { label: 'Block', danger: true, onSelect: () => setConfirm('block') },
          ]} />
        </div>
        <h1 className="fr-h2" style={{ fontSize: 24 }}>{p.name}</h1>
        <p className="fr-handle">@{p.username}</p>
        <p className="fr-caption">{t('Friends since {date}', { date: since })}</p>
      </section>
      <dl className="fr-stats" style={{ margin: 0 }}>
        <Stat label={t('Level')} value={p.level} />
        <Stat label={t('Total XP')} value={p.totalXp} />
        {p.streak != null && <Stat label={t('Streak')} value={p.streak} streak />}
        {p.weeklyXp != null && <Stat label={t('This week')} value={p.weeklyXp} />}
      </dl>
      <button type="button" className={`btn ${cheered ? 'fr-cheered' : 'btn-primary'}`} aria-pressed={cheered} onClick={() => void cheer()}>{t(cheered ? 'Cheered' : 'Cheer')}</button>
      {confirm && (
        <ConfirmSheet
          title={t(confirm === 'remove' ? 'Remove {name}?' : 'Block {name}?', { name: p.name })}
          body={t(confirm === 'remove' ? "You'll stop seeing each other's activity." : "They won't see your activity, and their requests won't reach you. You can unblock in Settings.")}
          confirmLabel={t(confirm === 'remove' ? 'Remove' : 'Block')} destructive busy={busy} onConfirm={() => void run()} onCancel={() => setConfirm(null)} />
      )}
    </>
  );
}

function Stat({ label, value, streak }: { label: string; value: number; streak?: boolean }) {
  return (
    <div className={`fr-stat${streak ? ' is-streak' : ''}`}>
      <dt className="fr-caption">{label}</dt>
      <dd style={{ margin: 0 }}><b>{value}</b></dd>
    </div>
  );
}
