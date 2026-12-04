'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { dismissInvite } from '@/app/invite/actions';
import { errorCopy } from '@/lib/friends';
import { fapi, FriendsError, type FriendsMe } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { ErrorLine, FrAvatar } from './kit';

type Outcome = { kind: 'sent'; name: string; color: number } | { kind: 'self' } | { kind: 'already' } | { kind: 'error'; text: string } | null;

/**
 * /invite (spec 7.5). Logged out: neutral, no inviter data. Logged in: Add friend sends the request with
 * the HttpOnly kk_invite cookie (the browser attaches it; the API reads it) and only then shows the outcome.
 */
export function InviteLanding() {
  const { t } = useT();
  const router = useRouter();
  const [who, setWho] = useState<'loading' | 'guest' | 'error' | FriendsMe>('loading');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const load = () => fapi<FriendsMe>('/me').then(setWho).catch((e: FriendsError) => setWho(e.status === 401 ? 'guest' : 'error'));
  useEffect(() => { void load(); }, []);

  const add = async () => {
    setBusy(true);
    try {
      const r = await fapi<{ state: string; inviter: { name: string; avatarColor: number } }>('/requests/invite', { method: 'POST', body: {} });
      setOutcome(r.state === 'self' ? { kind: 'self' } : r.state === 'already' || r.state === 'friends' ? { kind: 'already' } : { kind: 'sent', name: r.inviter.name, color: r.inviter.avatarColor });
    } catch (e) {
      const f = e as FriendsError;
      setOutcome({ kind: 'error', text: f.status === 404 ? errorCopy(404, 'invite.bad') : errorCopy(f.status, f.key) });
    }
    setBusy(false);
  };

  return (
    <div className="fr">
      <main className="fr-main" aria-busy={who === 'loading'}>
        <h1 className="fr-title">{t('Someone invited you to Karteikasten')}</h1>
        <p className="fr-body">{t('Pick a course to start. After you sign in you can choose to add them as a friend.')}</p>
        {who === 'guest' && (
          <div className="fr-gap">
            <Link className="btn btn-primary" href="/signup">{t('Sign up')}</Link>
            <Link className="btn" href="/login?next=/invite">{t('I have an account')}</Link>
          </div>
        )}
        {who === 'error' && <ErrorLine text="Something went wrong. Try again." onRetry={() => { setWho('loading'); void load(); }} />}
        {who !== 'guest' && who !== 'loading' && who !== 'error' && !outcome && (
          <div className="fr-gap">
            {!who.username && <p className="fr-note">{t('Pick a username to use Friends.')}</p>}
            <button type="button" className="btn btn-primary" disabled={busy || !who.username} aria-busy={busy} onClick={() => void add()}>{busy ? '...' : t('Add friend')}</button>
            <button type="button" className="btn" onClick={async () => { await dismissInvite(); router.replace('/app'); }}>{t('Not now')}</button>
            {who.eligibility === 'verify' && <p className="fr-note" role="status">{t('Verify your email to add friends.')}</p>}
            {who.eligibility === 'wait' && <p className="fr-note" role="status">{t('You can add friends 24 hours after signing up. Open this link again then.')}</p>}
          </div>
        )}
        {outcome && (
          <div className="fr-gap" role="status">
            {outcome.kind === 'sent' && <div className="fr-row" style={{ padding: 0 }}><FrAvatar name={outcome.name} color={outcome.color} /><p className="fr-body">{t("Request sent: {name}. They'll see it in their Friends tab.", { name: outcome.name })}</p></div>}
            {outcome.kind === 'self' && <p className="fr-body">{t('This is your own link. Share it with a friend.')}</p>}
            {outcome.kind === 'already' && <p className="fr-body">{t("You're already friends.")}</p>}
            {outcome.kind === 'error' && <p className="fr-err" role="alert">{t(outcome.text)}</p>}
            <Link className="btn" href="/friends">{t('Friends')}</Link>
          </div>
        )}
      </main>
    </div>
  );
}
