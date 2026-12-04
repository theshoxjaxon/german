'use client';

import { useState } from 'react';
import { errorCopy } from '@/lib/friends';
import { fapi, FriendsError, refreshBadge, useFetched, type RequestRowData, type RequestsData } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { Icon } from '../ui';
import { ConfirmSheet, ErrorLine, FrAvatar, OverflowMenu, Skeleton } from './kit';
import { useFr } from './FriendsShell';

export function useRequests() {
  const { data, error, reload } = useFetched<RequestsData>('/requests');
  return { data, error, load: reload };
}

type Mark = 'busy' | 'declined' | 'cancelled' | 'gone';

/** One group of request rows (spec 5.7). `incoming` rows show @username, Accept, Decline and a Block menu; sent rows show Cancel. */
export function RequestGroup({ direction, rows, limit, onChanged, onAccepted }: {
  direction: 'in' | 'out'; rows: RequestRowData[]; limit?: number; onChanged: () => void; onAccepted?: () => void;
}) {
  const { t } = useT();
  const { toast } = useFr();
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [full, setFull] = useState(false);
  const [blocking, setBlocking] = useState<RequestRowData | null>(null);
  const mark = (id: string, m: Mark | null) => setMarks((s) => { const n = { ...s }; if (m) n[id] = m; else delete n[id]; return n; });

  const act = async (row: RequestRowData, verb: 'accept' | 'decline' | 'cancel') => {
    mark(row.id, 'busy');
    try {
      await fapi(`/requests/${encodeURIComponent(row.id)}/${verb}`, { method: 'POST' });
      if (verb === 'accept') {
        toast({ text: t('You and {name} are now friends', { name: row.name }) });
        mark(row.id, 'gone');
        onAccepted?.();
      } else mark(row.id, verb === 'decline' ? 'declined' : 'cancelled');
      void refreshBadge();
      if (verb === 'accept') onChanged();
    } catch (e) {
      const err = e as FriendsError;
      mark(row.id, null);
      if (err.key === 'friends.full') setFull(true);
      if (err.key === 'request.unavailable') { toast({ text: t(errorCopy(err.status, err.key)) }); mark(row.id, 'gone'); onChanged(); }
      else if (verb === 'accept' && err.key !== 'friends.full') toast({ text: t("Couldn't accept. Try again.") });
      else if (err.key !== 'friends.full') toast({ text: t(errorCopy(err.status, err.key)) });
    }
  };

  const block = async () => {
    const row = blocking;
    if (!row?.username) return;
    try {
      await fapi('/blocks', { method: 'POST', body: { username: row.username } });
      toast({ text: t('{name} blocked', { name: row.name }) });
      mark(row.id, 'gone');
      void refreshBadge();
      onChanged();
    } catch {
      toast({ text: t('Something went wrong. Try again.') });
    }
    setBlocking(null);
  };

  const shown = (limit ? rows.slice(0, limit) : rows).filter((r) => marks[r.id] !== 'gone');
  return (
    <>
      {full && direction === 'in' && <p className="fr-err" role="alert">{t('You have 100 friends, the limit. Remove one to add or accept more.')}</p>}
      {shown.length === 0 ? <p className="fr-note">{t('No requests right now.')}</p> : (
        <ul className="fr-list">
          {shown.map((r) => {
            const m = marks[r.id];
            if (m === 'declined' || m === 'cancelled') {
              return (
                <li key={r.id} className="fr-inline">
                  <span>{t(m === 'declined' ? 'Request declined' : 'Request cancelled')}</span>
                  <button type="button" className="icon-btn" aria-label={t('Dismiss')} onClick={() => mark(r.id, 'gone')}><Icon name="x" /></button>
                </li>
              );
            }
            const busy = m === 'busy';
            return (
              <li key={r.id} className="fr-row fr-wrap">
                <FrAvatar name={r.name} color={r.avatarColor} />
                <div className="fr-grow">
                  <span className="fr-name">{r.name}</span>
                  {direction === 'in' && r.username && <span className="fr-handle">@{r.username}</span>}
                  <span className="fr-caption">{t(r.via === 'link' ? 'Used your invite link' : 'Found you by username')}</span>
                </div>
                <div className="fr-row-actions">
                  {direction === 'in' ? (
                    <>
                      <button type="button" className="btn" disabled={busy || full} aria-busy={busy} aria-label={t('Accept {name}, @{username}', { name: r.name, username: r.username ?? '' })} onClick={() => void act(r, 'accept')}>{busy ? '...' : t('Accept')}</button>
                      <button type="button" className="btn btn-text" disabled={busy} aria-label={t('Decline {name}, @{username}', { name: r.name, username: r.username ?? '' })} onClick={() => void act(r, 'decline')}>{t('Decline')}</button>
                      <OverflowMenu items={[{ label: 'Block', danger: true, onSelect: () => setBlocking(r) }]} />
                    </>
                  ) : (
                    <button type="button" className="btn btn-text" disabled={busy} aria-label={t('Cancel request to {name}', { name: r.name })} onClick={() => void act(r, 'cancel')}>{t('Cancel request')}</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {blocking && (
        <ConfirmSheet title={t('Block {name}?', { name: blocking.name })}
          body={t("They won't see your activity, and their requests won't reach you. You can unblock in Settings.")}
          confirmLabel={t('Block')} destructive onConfirm={() => void block()} onCancel={() => setBlocking(null)} />
      )}
    </>
  );
}

/** Both groups with their headings, states and the at-cap note. */
export function RequestsSection({ data, error, onChanged }: { data: RequestsData | null; error: boolean; onChanged: () => void }) {
  const { t } = useT();
  if (error) return <ErrorLine text="We couldn't load requests." onRetry={onChanged} />;
  if (!data) return <Skeleton rows={2} />;
  return (
    <div className="fr-gap">
      {data.incomingFull && <p className="fr-note">{t('You have a lot of requests. Decline some to see new ones.')}</p>}
      <h3 className="fr-eyebrow" id="requests-received">{t('Received')}</h3>
      <RequestGroup direction="in" rows={data.received} onChanged={onChanged} />
      <h3 className="fr-eyebrow">{t('Sent')}</h3>
      <RequestGroup direction="out" rows={data.sent} onChanged={onChanged} />
    </div>
  );
}
