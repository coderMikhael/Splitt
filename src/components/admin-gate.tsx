'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { ShieldAlert } from 'lucide-react';
import { switchActorAction } from '@/modules/config/actions';
import type { Person } from '@/modules/config/types';

type AdminGateProps = {
  actorName: string;
  firstAdmin: Person | null;
  allowActorSwitch?: boolean;
};

export function AdminGate({ actorName, firstAdmin, allowActorSwitch = false }: AdminGateProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleSwitchToAdmin() {
    if (!firstAdmin || !allowActorSwitch) return;
    startTransition(async () => {
      const res = await switchActorAction(firstAdmin.id);
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-6">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.75} />
        <div className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-[16px] font-semibold text-[var(--ink)]">Admin access required</h1>
            <p className="text-[13px] text-[var(--ink-muted)]">
              Signed in as {actorName} (User). Switch to an admin account to manage People and Categories.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {allowActorSwitch && firstAdmin && (
              <button
                type="button"
                disabled={isPending}
                onClick={handleSwitchToAdmin}
                className="h-9 rounded-md bg-[var(--accent)] px-3.5 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                Switch to {firstAdmin.name} (Admin)
              </button>
            )}
            <Link
              href="/config"
              className="inline-flex h-9 items-center rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--bg-chrome)]"
            >
              Back to Config
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
