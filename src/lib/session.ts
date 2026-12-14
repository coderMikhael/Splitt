import { cookies } from 'next/headers';
import { getConfigModule } from '@/modules/config';
import type { Person } from '@/modules/config/types';

export const ACTOR_COOKIE = 'splitt_actor_id';
export const DEV_ACTOR_SWITCH_ENABLED = process.env.NODE_ENV !== 'production';

/**
 * Auth seam — reads the active user from a local dev switcher cookie in non-production.
 * Swapping to Supabase Auth later replaces only this file.
 */
export async function getActiveActor(): Promise<Person> {
  const config = getConfigModule();
  if (DEV_ACTOR_SWITCH_ENABLED) {
    const cookieStore = await cookies();
    const cookieId = cookieStore.get(ACTOR_COOKIE)?.value;
    if (cookieId) {
      const match = config.getAppUsers().find((u) => u.id === cookieId);
      if (match) return match;
    }
  }
  return config.getDefaultActor();
}

export async function setActiveActorCookie(personId: string): Promise<void> {
  if (!DEV_ACTOR_SWITCH_ENABLED) return;
  const cookieStore = await cookies();
  cookieStore.set(ACTOR_COOKIE, personId, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 30,
  });
}
