import { AdminGate } from '@/components/admin-gate';
import { AdminView } from '@/components/admin-view';
import { AppShell } from '@/components/app-shell';
import { DEV_ACTOR_SWITCH_ENABLED, getActiveActor } from '@/lib/session';
import { getConfigModule } from '@/modules/config';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const actor = await getActiveActor();
  const config = getConfigModule();
  const appUsers = config.getAppUsers();

  if (actor.role !== 'admin') {
    const firstAdmin = appUsers.find((u) => u.role === 'admin') ?? null;
    return (
      <AppShell actor={actor} appUsers={appUsers} allowActorSwitch={DEV_ACTOR_SWITCH_ENABLED}>
        <AdminGate
          actorName={actor.name}
          firstAdmin={firstAdmin}
          allowActorSwitch={DEV_ACTOR_SWITCH_ENABLED}
        />
      </AppShell>
    );
  }

  const snapshot = config.getAdminSnapshot(actor.id);

  return (
    <AppShell
      actor={snapshot.actor}
      appUsers={snapshot.appUsers}
      allowActorSwitch={DEV_ACTOR_SWITCH_ENABLED}
    >
      <AdminView
        actor={snapshot.actor}
        people={snapshot.people}
        categories={snapshot.categories}
        auditLogs={snapshot.auditLogs}
        auditLogTotal={snapshot.auditLogTotal}
        catalogForAI={snapshot.catalogForAI}
      />
    </AppShell>
  );
}
