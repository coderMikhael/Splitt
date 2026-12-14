import { HomeView } from '@/components/home-view';
import { DEV_ACTOR_SWITCH_ENABLED, getActiveActor } from '@/lib/session';
import { getConfigModule } from '@/modules/config';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const actor = await getActiveActor();
  const config = getConfigModule();
  const snapshot = config.getConfigSnapshot(actor.id);
  const allowlist = config.getActiveAllowlist(actor.id);

  return (
    <HomeView
      actor={snapshot.actor}
      appUsers={snapshot.appUsers}
      allowActorSwitch={DEV_ACTOR_SWITCH_ENABLED}
      people={allowlist.people}
      categories={allowlist.categories}
      paymentMethods={allowlist.paymentMethods}
    />
  );
}
