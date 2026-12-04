import { InviteLanding } from '@/components/friends/InviteLanding';

/** The same neutral page for a good code, a bad code and none: it reads no cookie and calls no API on load (spec 7.5). */
export default function InvitePage() {
  return <InviteLanding />;
}
