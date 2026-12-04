'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { cleanUsername, errorCopy, resultUi, type Relation } from '@/lib/friends';
import { qrOrNull } from '@/lib/qr';
import { fapi, FriendsError, refreshBadge, useFetched } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { Icon } from '../ui';
import { FriendsShell, useFr } from './FriendsShell';
import { ConfirmSheet, ErrorLine, FlatSheet, FrAvatar, OverflowMenu } from './kit';
import { RequestsSection, useRequests } from './Requests';

export function AddFriends() {
  return <FriendsShell title="Add friends"><Add /></FriendsShell>;
}

interface Result { found: true; name: string; avatarColor: number; relation: Relation }

function Add() {
  const { t } = useT();
  const { me, toast } = useFr();
  const req = useRequests();
  const [value, setValue] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | 'none' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const invalid = touched && value.trim() !== '' && !cleanUsername(value);
  const name = cleanUsername(value);

  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [req.data]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!name) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await fapi<{ found: false } | Result>('/search', { method: 'POST', body: { username: name } });
      setResult(r.found ? r : 'none');
    } catch (err) {
      const f = err as FriendsError;
      setError(errorCopy(f.status, f.key));
    }
    setBusy(false);
  };

  const add = async () => {
    if (!name) return;
    setAdding(true);
    try {
      const r = await fapi<{ state: string }>('/requests', { method: 'POST', body: { username: name } });
      if (r.state === 'friends') toast({ text: t('You and {name} are now friends', { name: (result as Result).name }) });
      setResult((x) => (x && x !== 'none' ? { ...x, relation: r.state === 'friends' || r.state === 'already' ? 'friend' : r.state === 'self' ? 'self' : 'pending-out' } : x));
      void req.load();
      void refreshBadge();
    } catch (err) {
      const f = err as FriendsError;
      toast({ text: t(errorCopy(f.status, f.key)) });
    }
    setAdding(false);
  };
  const incoming = result && result !== 'none' && result.relation === 'pending-in' ? req.data?.received.find((x) => x.username?.toLowerCase() === name?.toLowerCase()) : undefined;
  const accept = async () => {
    if (!incoming) return;
    try {
      await fapi(`/requests/${encodeURIComponent(incoming.id)}/accept`, { method: 'POST' });
      toast({ text: t('You and {name} are now friends', { name: incoming.name }) });
      setResult((x) => (x && x !== 'none' ? { ...x, relation: 'friend' } : x));
      void req.load();
      void refreshBadge();
    } catch (err) {
      const f = err as FriendsError;
      toast({ text: t(f.key === 'friends.full' ? errorCopy(f.status, f.key) : "Couldn't accept. Try again.") });
    }
  };

  const ui = result && result !== 'none' ? resultUi(result.relation) : null;
  return (
    <>
      <h1 className="fr-title">{t('Add friends')}</h1>

      <section className="fr-gap" aria-labelledby="search-h">
        <h2 className="fr-h2" id="search-h">{t('Find by username')}</h2>
        {!me.eligible ? (
          <p className="fr-note" role="status">{t(me.eligibility === 'verify' ? 'Verify your email to add friends.' : 'Search opens once your account is 24 hours old and your email is verified.')}</p>
        ) : (
          <form className="fr-gap" onSubmit={search} noValidate>
            <div className="fr-field">
              <div className="fr-input" aria-invalid={invalid}>
                <span className="fr-at" aria-hidden="true">@</span>
                <input id="fr-search" aria-labelledby="search-h" value={value} placeholder={t('username')} autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={21}
                  onChange={(e) => { setValue(e.target.value); setResult(null); setError(null); }} onBlur={() => setTouched(true)} aria-describedby="fr-search-msg" />
              </div>
              <div id="fr-search-msg">
                {invalid && <p className="fr-err" role="alert">{t('Usernames use 3-20 letters, numbers and underscores, and start with a letter.')}</p>}
                {error && <p className="fr-err" role="alert">{t(error)}</p>}
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy || error === 'Too many tries. Try again in an hour.'} aria-busy={busy}>{busy ? '...' : t('Search')}</button>
          </form>
        )}
        {result === 'none' && <p className="fr-body" role="status">{t('No one has that username. Check the spelling.')}</p>}
        {result && result !== 'none' && ui && (
          <div className="fr-list" role="status">
            <div className="fr-row fr-wrap">
              <FrAvatar name={result.name} color={result.avatarColor} />
              <div className="fr-grow">
                <span className="fr-name">{result.name}</span>
                {ui.caption && <span className="fr-caption">{t(ui.caption)}</span>}
              </div>
              <div className="fr-row-actions">
                {ui.action === 'add' && <button type="button" className="btn" disabled={ui.disabled || adding} aria-busy={adding} onClick={() => void add()}>{adding ? '...' : t(ui.label)}</button>}
                {ui.action === 'requested' && <button type="button" className="btn" disabled>{t(ui.label)}</button>}
                {ui.action === 'accept' && <button type="button" className="btn" disabled={!incoming} onClick={() => void accept()}>{t(ui.label)}</button>}
                {ui.action === 'none' && <span className="fr-handle">{t(ui.label)}</span>}
              </div>
            </div>
          </div>
        )}
      </section>

      <InviteSection />

      <section className="fr-gap" id="requests" aria-labelledby="req-h">
        <h2 className="fr-h2" id="req-h">{t('Requests')}</h2>
        <RequestsSection data={req.data} error={req.error} onChanged={() => void req.load()} />
      </section>
    </>
  );
}

function InviteSection() {
  const { t } = useT();
  const { toast } = useFr();
  const loaded = useFetched<{ code: string }>('/invite');
  const [fresh, setFresh] = useState<string | null>(null); // after Reset
  const code = fresh ?? loaded.data?.code ?? null;
  const error = loaded.error && !code;
  const [qr, setQr] = useState(false);
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = code ? `${window.location.origin}/invite/${code}` : '';
  const canShare = useMemo(() => typeof navigator !== 'undefined' && typeof navigator.share === 'function', []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ text: t('Link copied') });
    } catch {
      document.getElementById('fr-invite')?.focus();
      (document.getElementById('fr-invite') as HTMLInputElement | null)?.select();
    }
  };
  const doReset = async () => {
    setBusy(true);
    try {
      setFresh((await fapi<{ code: string }>('/invite/regenerate', { method: 'POST' })).code);
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
    }
    setBusy(false);
    setReset(false);
  };

  return (
    <section className="fr-gap" id="invite" aria-labelledby="inv-h">
      <h2 className="fr-h2" id="inv-h">{t('Your invite link')}</h2>
      {error ? <ErrorLine text="Something went wrong. Try again." onRetry={loaded.reload} /> : (
        <>
          <div className="fr-field">
            <div className="fr-input"><input id="fr-invite" aria-labelledby="inv-h" readOnly value={url} onFocus={(e) => e.currentTarget.select()} /></div>
          </div>
          <div className="btn-row" style={{ alignItems: 'center' }}>
            <button type="button" className="btn" disabled={!code} onClick={() => void copy()}><Icon name="copy" />{t('Copy link')}</button>
            {canShare && <button type="button" className="btn" disabled={!code} onClick={() => void navigator.share({ url }).catch(() => undefined)}><Icon name="share" />{t('Share')}</button>}
            <button type="button" className="btn" disabled={!code} onClick={() => setQr(true)}>{t('Show QR')}</button>
            <OverflowMenu items={[{ label: 'Reset link', danger: true, onSelect: () => setReset(true) }]} />
          </div>
          <p className="fr-caption">{t('Anyone with this link can send you a request. You choose who to accept.')}</p>
        </>
      )}
      {qr && <QrSheet url={url} onClose={() => setQr(false)} />}
      {reset && <ConfirmSheet title={t('Reset your invite link?')} body={t('The old link and QR stop working.')} confirmLabel={t('Reset link')} destructive busy={busy} onConfirm={() => void doReset()} onCancel={() => setReset(false)} />}
    </section>
  );
}

/** 240px QR, black on a white tile with a 16px quiet zone (the tile's padding), the same in both themes. */
function QrSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const { t } = useT();
  const m = useMemo(() => qrOrNull(url), [url]); // null: the link is longer than the encoder takes
  const path = m?.flatMap((row, y) => row.map((d, x) => (d ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return (
    <FlatSheet title={t('Show QR')} onClose={onClose}>
      {m ? (
        <div className="fr-qr">
          <svg viewBox={`0 0 ${m.length} ${m.length}`} role="img" aria-label={url} shapeRendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d={path} fill="#000" /></svg>
        </div>
      ) : <p className="fr-body">{t("This link is too long for a QR code. Copy the link instead.")}</p>}
      <p className="fr-caption" style={{ overflowWrap: 'anywhere' }}>{url}</p>
      <button type="button" className="btn" data-autofocus onClick={onClose}>{t('Close')}</button>
    </FlatSheet>
  );
}
