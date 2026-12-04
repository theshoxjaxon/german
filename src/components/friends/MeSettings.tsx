'use client';

import Link from 'next/link';
import { useState } from 'react';
import { fapi, refreshMe, useFetched, type FriendData, type FriendsMe } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { FriendsShell, useFr } from './FriendsShell';
import { ErrorLine, FrAvatar, PrivacyToggle, Skeleton } from './kit';
import { UsernamePicker } from './UsernamePicker';

/** /me: the viewer's identity and the way to Settings. (The full profile, XP and calendar come with the Me tab redesign.) */
export function MePage() {
  return <FriendsShell title="Me" needsUsername={false}><Me /></FriendsShell>;
}
function Me() {
  const { t } = useT();
  const { me, reload } = useFr();
  const [editing, setEditing] = useState(false);
  return (
    <>
      <h1 className="fr-title">{t('Me')}</h1>
      <div className="fr-card fr-row" style={{ padding: 12 }}>
        <FrAvatar name={me.displayName} color={me.avatarColor} />
        <div className="fr-grow">
          <span className="fr-name">{me.displayName}</span>
          {me.username && <span className="fr-handle">@{me.username}</span>}
        </div>
        <button type="button" className="btn" onClick={() => setEditing(true)}>{t(me.username ? 'Edit profile' : 'Pick a username')}</button>
      </div>
      <Link className="btn" href="/me/settings">{t('Settings')}</Link>
      {editing && <UsernamePicker onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />}
    </>
  );
}

export function SettingsPage() {
  return <FriendsShell title="Settings" needsUsername={false}><Settings /></FriendsShell>;
}

interface Person { username: string; name: string; avatarColor: number }

function Settings() {
  const { t } = useT();
  const { me, toast, reload } = useFr();
  const [busy, setBusy] = useState(false);
  const save = async (patch: Partial<Pick<FriendsMe, 'find' | 'hideActivity' | 'leagueOn'>>) => {
    setBusy(true);
    try {
      await fapi('/settings', { method: 'PATCH', body: patch });
      await refreshMe();
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
    }
    setBusy(false);
  };
  const hasName = !!me.username;
  return (
    <>
      <h1 className="fr-title">{t('Settings')}</h1>
      <h2 className="fr-h2">{t('Privacy')}</h2>
      <div className="fr-list">
        <div className="fr-gap" style={{ padding: 16 }}>
          <p className="fr-h3" id="fr-find-h">{t('Who can find me by username')}</p>
          <div className="fr-radios" role="radiogroup" aria-labelledby="fr-find-h">
            {(['all', 'none'] as const).map((v) => (
              <label key={v} className="fr-radio">
                <input type="radio" name="find" checked={me.find === v} disabled={busy} onChange={() => void save({ find: v })} />
                <span>{t(v === 'all' ? 'Everyone' : 'No one (invite link only)')}</span>
              </label>
            ))}
          </div>
          <p className="fr-caption">{t(me.find === 'all'
            ? 'Anyone who knows your exact username can see your name and picture.'
            : "People can't find you in search. If someone guesses your exact username, they can still see it's taken. Your invite link still works.")}</p>
        </div>
        <div style={{ borderTop: '1px solid var(--line)' }}>
          <PrivacyToggle label={t('Hide my activity from friends')} checked={me.hideActivity} busy={busy} onChange={(v) => void save({ hideActivity: v })}
            hint={t("Friends won't see your feed events or streak. Level, total XP and achievements stay visible to friends. Weekly XP shows in the league unless you turn that off.")} />
        </div>
        <div style={{ borderTop: '1px solid var(--line)' }}>
          <PrivacyToggle label={t('Show me in weekly league')} checked={me.leagueOn} busy={busy} onChange={(v) => void save({ leagueOn: v })}
            hint={t('Friends can see your weekly XP, so they can tell when you study.')} />
        </div>
      </div>
      {hasName && <>
        <MutedList onChanged={reload} />
        <PeopleList title="Blocked people" path="/blocks" action="Unblock" run={(p) => fapi(`/blocks/${encodeURIComponent(p.username)}`, { method: 'DELETE' })} />
        <PeopleList title="Declined people" path="/declined" action="Allow requests" hint="People you declined can't ask again until you allow them."
          run={(p) => fapi('/declined/allow', { method: 'POST', body: { username: p.username } })} />
      </>}
    </>
  );
}

function MutedList({ onChanged }: { onChanged: () => void }) {
  const { t } = useT();
  const { data, error, reload: load } = useFetched<FriendData[]>('/people');
  const rows = data ? data.filter((f) => f.muted) : null;
  return (
    <ListBlock title="Muted friends" rows={rows} error={error} onRetry={load}>
      {(p) => <button type="button" className="btn" onClick={async () => { await fapi(`/people/${encodeURIComponent(p.username)}/mute`, { method: 'DELETE' }).catch(() => undefined); load(); onChanged(); }}>{t('Unmute')}</button>}
    </ListBlock>
  );
}

function PeopleList({ title, path, action, hint, run }: { title: string; path: string; action: string; hint?: string; run: (p: Person) => Promise<unknown> }) {
  const { t } = useT();
  const { data: rows, error, reload: load } = useFetched<Person[]>(path);
  return (
    <ListBlock title={title} hint={hint} rows={rows} error={error} onRetry={load}>
      {(p) => <button type="button" className="btn" onClick={async () => { await run(p).catch(() => undefined); load(); }}>{t(action)}</button>}
    </ListBlock>
  );
}

function ListBlock({ title, hint, rows, error, onRetry, children }: { title: string; hint?: string; rows: Person[] | null; error: boolean; onRetry: () => void; children: (p: Person) => React.ReactNode }) {
  const { t } = useT();
  return (
    <section className="fr-gap">
      <h2 className="fr-h2">{t(title)}</h2>
      {hint && <p className="fr-caption">{t(hint)}</p>}
      {error ? <ErrorLine text="Something went wrong. Try again." onRetry={onRetry} /> : !rows ? <Skeleton rows={1} /> : rows.length === 0 ? <p className="fr-note">{t('Nobody here.')}</p> : (
        <ul className="fr-list">
          {rows.map((p) => (
            <li key={p.username} className="fr-row fr-wrap">
              <FrAvatar name={p.name} color={p.avatarColor} />
              <div className="fr-grow"><span className="fr-name">{p.name}</span><span className="fr-handle">@{p.username}</span></div>
              <div className="fr-row-actions">{children(p)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
