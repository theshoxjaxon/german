'use client';

import { useState, type FormEvent } from 'react';
import { cleanUsername, errorCopy, noDateCopy } from '@/lib/friends';
import { fapi, FriendsError, useFriendsMe } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { FlatSheet } from './kit';

/**
 * The one-time username step (spec 7.1). The name is checked on Save only (no typeahead: a live
 * check would burn the 10 an hour allowance and answer "is it taken?" for every keystroke).
 */
export function UsernamePicker({ onDone, onClose, onLater }: { onDone: (username: string) => void; onClose: () => void; onLater?: () => void }) {
  const { t, lang } = useT();
  const { me } = useFriendsMe();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = cleanUsername(value);
    if (!name) return setError('Usernames use 3-20 letters, numbers and underscores, and start with a letter.');
    setBusy(true);
    setError(null);
    try {
      const r = await fapi<{ username: string }>('/username', { method: 'PUT', body: { username: name } });
      onDone(r.username);
    } catch (err) {
      const e2 = err instanceof FriendsError ? err : null;
      setError(e2 && e2.status !== 0 ? errorCopy(e2.status, e2.key) : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlatSheet title={t('Pick a username')} onClose={onClose}>
      <form className="fr-gap" onSubmit={submit} noValidate>
        <p className="fr-body">{t('Friends use it to find you. You can change it once every 30 days.')}</p>
        <div className="fr-field">
          <label htmlFor="fr-username">{t('Username')}</label>
          <div className="fr-input" aria-invalid={!!error}>
            <span className="fr-at" aria-hidden="true">@</span>
            <input id="fr-username" data-autofocus autoFocus value={value} onChange={(e) => { setValue(e.target.value); setError(null); }}
              autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="username" maxLength={21} aria-describedby={error ? 'fr-username-err' : undefined} />
          </div>
          {error && <p className="fr-err" id="fr-username-err" role="alert">{t(noDateCopy(error, !!me?.usernameChangeableAt), { date: me?.usernameChangeableAt ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(me.usernameChangeableAt) : '' })}</p>}
        </div>
        <div className="fr-sheet-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>{busy ? '...' : t('Save')}</button>
          <button type="button" className="btn" onClick={onLater ?? onClose}>{t(onLater ? 'Later' : 'Cancel')}</button>
        </div>
      </form>
    </FlatSheet>
  );
}
