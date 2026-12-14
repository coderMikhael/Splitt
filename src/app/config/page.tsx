import { AppShell } from '@/components/app-shell';
import { ConfigView } from '@/components/config-view';
import { DEV_ACTOR_SWITCH_ENABLED, getActiveActor } from '@/lib/session';
import { getConfigModule } from '@/modules/config';

export const dynamic = 'force-dynamic';

export default async function ConfigPage() {
  const actor = await getActiveActor();
  const snapshot = getConfigModule().getConfigSnapshot(actor.id);

  return (
    <AppShell
      actor={snapshot.actor}
      appUsers={snapshot.appUsers}
      allowActorSwitch={DEV_ACTOR_SWITCH_ENABLED}
    >
      <ConfigView
        actor={snapshot.actor}
        accounts={snapshot.accounts}
        paymentMethods={snapshot.paymentMethods}
      />
    </AppShell>
  );
}
