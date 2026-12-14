'use server';

import { revalidatePath } from 'next/cache';
import { DEV_ACTOR_SWITCH_ENABLED, getActiveActor, setActiveActorCookie } from '@/lib/session';
import { ConfigError, getConfigModule } from './index';
import type {
  AuditLogQuery,
  CreateAccountInput,
  CreateCategoryInput,
  CreatePaymentMethodInput,
  CreatePersonInput,
  ReplacePaymentMethodInput,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdatePaymentMethodInput,
  UpdatePersonInput,
} from './types';

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string };

async function runAction<T>(fn: (actorId: string) => T): Promise<ActionResult<T>> {
  try {
    const actor = await getActiveActor();
    const data = fn(actor.id);
    revalidatePath('/');
    revalidatePath('/add');
    revalidatePath('/config');
    revalidatePath('/admin');
    return { ok: true, data };
  } catch (err) {
    if (err instanceof ConfigError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: err instanceof Error ? err.message : 'Unexpected error' };
  }
}

export async function switchActorAction(personId: string): Promise<ActionResult> {
  if (!DEV_ACTOR_SWITCH_ENABLED) {
    return { ok: false, error: 'Actor switching is disabled in production' };
  }
  const config = getConfigModule();
  const target = config.getAppUsers().find((u) => u.id === personId);
  if (!target) {
    return { ok: false, error: 'Selected user does not have an active app account' };
  }
  await setActiveActorCookie(target.id);
  revalidatePath('/');
  revalidatePath('/add');
  revalidatePath('/config');
  revalidatePath('/admin');
  return { ok: true, data: undefined };
}

export async function queryAuditLogsAction(query: AuditLogQuery) {
  try {
    const actor = await getActiveActor();
    const data = getConfigModule().queryAuditLogs(actor.id, query);
    return { ok: true as const, data };
  } catch (err) {
    if (err instanceof ConfigError) {
      return { ok: false as const, error: err.message };
    }
    return { ok: false as const, error: err instanceof Error ? err.message : 'Unexpected error' };
  }
}

// --- Financial Accounts ---

export async function createAccountAction(input: CreateAccountInput) {
  return runAction((actorId) => getConfigModule().createAccount(actorId, input));
}

export async function updateAccountAction(accountId: string, input: UpdateAccountInput) {
  return runAction((actorId) => getConfigModule().updateAccount(actorId, accountId, input));
}

export async function setAccountActiveAction(accountId: string, isActive: boolean) {
  return runAction((actorId) => getConfigModule().setAccountActive(actorId, accountId, isActive));
}

// --- Payment Methods ---

export async function createPaymentMethodAction(input: CreatePaymentMethodInput) {
  return runAction((actorId) => getConfigModule().createPaymentMethod(actorId, input));
}

export async function updatePaymentMethodAction(
  methodId: string,
  input: UpdatePaymentMethodInput
) {
  return runAction((actorId) => getConfigModule().updatePaymentMethod(actorId, methodId, input));
}

export async function setPaymentMethodActiveAction(methodId: string, isActive: boolean) {
  return runAction((actorId) =>
    getConfigModule().setPaymentMethodActive(actorId, methodId, isActive)
  );
}

export async function replacePaymentMethodAction(
  oldMethodId: string,
  input: ReplacePaymentMethodInput
) {
  return runAction((actorId) =>
    getConfigModule().replacePaymentMethod(actorId, oldMethodId, input)
  );
}

// --- Admin: People ---

export async function createPersonAction(input: CreatePersonInput) {
  return runAction((actorId) => getConfigModule().createPerson(actorId, input));
}

export async function updatePersonAction(personId: string, input: UpdatePersonInput) {
  return runAction((actorId) => getConfigModule().updatePerson(actorId, personId, input));
}

export async function setPersonActiveAction(personId: string, isActive: boolean) {
  return runAction((actorId) => getConfigModule().setPersonActive(actorId, personId, isActive));
}

export async function reorderPeopleAction(orderedIds: string[]) {
  return runAction((actorId) => getConfigModule().reorderPeople(actorId, orderedIds));
}

// --- Admin: Categories ---

export async function createCategoryAction(input: CreateCategoryInput) {
  return runAction((actorId) => getConfigModule().createCategory(actorId, input));
}

export async function updateCategoryAction(categoryId: string, input: UpdateCategoryInput) {
  return runAction((actorId) => getConfigModule().updateCategory(actorId, categoryId, input));
}

export async function setCategoryActiveAction(categoryId: string, isActive: boolean) {
  return runAction((actorId) => getConfigModule().setCategoryActive(actorId, categoryId, isActive));
}
