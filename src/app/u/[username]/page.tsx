import { Suspense } from 'react';
import { FriendProfile } from '@/components/friends/Profile';

/** Only reached for an accepted friend: the proxy answers everyone else with the 404 page (src/proxy.ts). */
export default function Page({ params }: PageProps<'/u/[username]'>) {
  return <Suspense fallback={null}><Profile params={params} /></Suspense>;
}
async function Profile({ params }: { params: Promise<{ username: string }> }) {
  return <FriendProfile username={(await params).username} />;
}
