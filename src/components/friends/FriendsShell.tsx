'use client';

import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { refreshBadge, refreshMe, useFriendsMe, type FriendsMe } from '@/lib/client/friends';
import { useT } from '@/lib/client/i18n';
import { Icon } from '../ui';
import { EmptyState, ErrorLine, Skeleton, Toast, useToast, type ToastData } from './kit';
import { UsernamePicker } from './UsernamePicker';

interface Ctx { me: FriendsMe; toast: (t: ToastData) => void; reload: () => void }
const FrContext = createContext<Ctx | null>(null);
export const useFr = () => {
  const c = useContext(FrContext);
  if (!c) throw new Error('useFr must be used inside <FriendsShell>');
  return c;
};

/**
 * The frame of every signed-in friends page: top bar, session check, the username gate (spec 5.5),
 * toasts. `needsUsername` pages show the gate until a username is set; Me and Settings do not.
 */
export function FriendsShell({ title, needsUsername = true, children }: { title?: string; needsUsername?: boolean; children: ReactNode }) {
  const { t } = useT();
  const { status, me } = useFriendsMe();
  const { toast, show, dismiss } = useToast();
  const [picking, setPicking] = useState(false);
  const reload = useCallback(() => void Promise.all([refreshMe(), refreshBadge()]), []);

  useEffect(() => {
    void refreshMe();
    void refreshBadge();
    const again = () => { if (!document.hidden) void refreshBadge(); };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, []);
  useEffect(() => {
    // A full navigation on purpose: the session is gone, so the page (and this module's store) must be rebuilt from scratch.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (status === 'guest') window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [status]);

  let body: ReactNode;
  if (status === 'error') body = <ErrorLine text="Something went wrong. Try again." onRetry={() => void refreshMe()} />;
  else if (!me) body = <Skeleton rows={4} />;
  else if (needsUsername && !me.username) {
    body = (
      <EmptyState eyebrow="Friends" title="Pick a username to use Friends.">
        <button type="button" className="btn btn-primary" onClick={() => setPicking(true)}>{t('Pick a username')}</button>
      </EmptyState>
    );
  } else body = <FrContext value={{ me, toast: show, reload }}>{children}</FrContext>;

  return (
    <div className="fr">
      <header className="fr-top">
        <Link className="fr-link" href="/app"><Icon name="back" />{t('Back')}</Link>
        <span className="fr-brand">{t(title ?? 'Friends')}</span>
      </header>
      <main className="fr-main" aria-busy={!me}>{body}</main>
      <Toast toast={toast} onDismiss={dismiss} />
      {picking && <UsernamePicker onDone={() => { setPicking(false); reload(); }} onClose={() => setPicking(false)} />}
    </div>
  );
}
