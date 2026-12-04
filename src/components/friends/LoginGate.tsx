'use client';

import Link from 'next/link';
import { useT } from '@/lib/client/i18n';
import { BottomSheet } from '../BottomSheet';

/** The guest gate (spec 3): Friends need an account. */
export function LoginGate() {
  const { t } = useT();
  return (
    <BottomSheet title={t('Friends need an account')}>
      <p className="lede">{t('Make an account to add friends, join the weekly league and keep your progress.')}</p>
      <Link className="btn btn-primary btn-xl" href="/signup">{t('Create account')}</Link>
      <Link className="btn btn-xl" href="/login">{t('Log in')}</Link>
    </BottomSheet>
  );
}
