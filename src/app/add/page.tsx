import { AppShell } from '@/components/app-shell';
import { AddView } from '@/components/add-view';
import { computeConfigHash } from '@/input-engine';
import { DEV_ACTOR_SWITCH_ENABLED, getActiveActor } from '@/lib/session';
import { getConfigModule } from '@/modules/config';

export const dynamic = 'force-dynamic';

export default async function AddPage() {
  const actor = await getActiveActor();
  const configMod = getConfigModule();
  const snapshot = configMod.getConfigSnapshot(actor.id);
  const allowlist = configMod.getActiveAllowlist(actor.id);
  const catalog = configMod.getCatalogForAI();

  return (
    <AppShell
      actor={snapshot.actor}
      appUsers={snapshot.appUsers}
      allowActorSwitch={DEV_ACTOR_SWITCH_ENABLED}
    >
      <AddView
        actor={snapshot.actor}
        appUsers={snapshot.appUsers}
        people={allowlist.people}
        categories={allowlist.categories}
        paymentMethods={allowlist.paymentMethods}
        configSummary={{
          peopleCount: catalog.people.length,
          categoryCount: catalog.categories.length,
          methodCount: catalog.paymentMethods.length,
          configHash: computeConfigHash(catalog),
        }}
      />
    </AppShell>
  );
}
