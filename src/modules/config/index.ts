import crypto from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { SqliteConfigStore } from './sqlite-store';
import type {
  AdminSnapshot,
  AuditAction,
  AuditEntityType,
  AuditLogPage,
  AuditLogQuery,
  Category,
  ConfigCatalogForAI,
  ConfigSnapshot,
  ConfigStore,
  CreateAccountInput,
  CreateCategoryInput,
  CreatePaymentMethodInput,
  CreatePersonInput,
  FinancialAccount,
  PaymentMethod,
  Person,
  ReplacePaymentMethodInput,
  Role,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdatePaymentMethodInput,
  UpdatePersonInput,
} from './types';

export class ConfigError extends Error {
  constructor(
    public readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION' | 'CONFLICT',
    message: string
  ) {
    super(message);
    this.name = 'ConfigError';
  }
}

const nameSchema = z.string().trim().min(1, 'Name is required').max(64, 'Name is too long');
const last4Schema = z
  .string()
  .trim()
  .regex(/^\d{4}$/, 'Last 4 must be exactly 4 digits');

function normalizeAliases(aliases?: string[]): string[] {
  if (!aliases) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of aliases) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function normalizeHandle(name: string, rawHandle?: string): string {
  const base = (rawHandle ?? name).trim().replace(/^@+/, '').replace(/\s+/g, '');
  if (!base) throw new ConfigError('VALIDATION', 'Handle cannot be empty');
  return `@${base}`;
}

function normalizeLast4(raw?: string | null): string | null {
  if (raw == null || raw.trim() === '') return null;
  const parsed = last4Schema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError('VALIDATION', parsed.error.issues[0]?.message ?? 'Invalid last 4');
  }
  return parsed.data;
}

function normalizeOptionalText(raw?: string | null): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseName(raw: string): string {
  const parsed = nameSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError('VALIDATION', parsed.error.issues[0]?.message ?? 'Invalid name');
  }
  return parsed.data;
}

export function createConfigModule(store: ConfigStore) {
  function requireActor(actorId: string): Person {
    const actor = store.getPersonById(actorId);
    if (!actor || !actor.isActive || !actor.hasAccount) {
      throw new ConfigError('FORBIDDEN', 'Active app user required');
    }
    return actor;
  }

  function requireAdmin(actorId: string): Person {
    const actor = requireActor(actorId);
    if (actor.role !== 'admin') {
      throw new ConfigError('FORBIDDEN', 'Admin access required');
    }
    return actor;
  }

  function requireOwnerOrAdmin(actorId: string, ownerPersonId: string): Person {
    const actor = requireActor(actorId);
    if (actor.role !== 'admin' && actor.id !== ownerPersonId) {
      throw new ConfigError('FORBIDDEN', 'You can only manage your own accounts and payment methods');
    }
    return actor;
  }

  function recordAudit(
    actorPersonId: string,
    entityType: AuditEntityType,
    entityId: string,
    action: AuditAction,
    diff: Record<string, unknown>,
    createdAt: string
  ): void {
    store.insertAuditLog({
      id: crypto.randomUUID(),
      actorPersonId,
      entityType,
      entityId,
      action,
      diff,
      createdAt,
    });
  }

  function assertUniqueActivePersonName(name: string, excludeId?: string): void {
    const target = name.toLowerCase();
    const conflict = store
      .listPeople()
      .find((p) => p.isActive && p.id !== excludeId && p.name.toLowerCase() === target);
    if (conflict) {
      throw new ConfigError('CONFLICT', `An active person named "${name}" already exists`);
    }
  }

  function assertUniqueActivePersonHandle(handle: string, excludeId?: string): void {
    const target = handle.toLowerCase();
    const conflict = store
      .listPeople()
      .find((p) => p.isActive && p.id !== excludeId && p.handle.toLowerCase() === target);
    if (conflict) {
      throw new ConfigError('CONFLICT', `An active person with handle "${handle}" already exists`);
    }
  }

  function assertUniqueActiveCategoryName(name: string, excludeId?: string): void {
    const target = name.toLowerCase();
    const conflict = store
      .listCategories()
      .find((c) => c.isActive && c.id !== excludeId && c.name.toLowerCase() === target);
    if (conflict) {
      throw new ConfigError('CONFLICT', `An active category named "${name}" already exists`);
    }
  }

  function assertUniqueActiveAccountName(
    ownerPersonId: string,
    name: string,
    excludeId?: string
  ): void {
    const target = name.toLowerCase();
    const conflict = store
      .listAccounts(ownerPersonId)
      .find((a) => a.isActive && a.id !== excludeId && a.name.toLowerCase() === target);
    if (conflict) {
      throw new ConfigError('CONFLICT', `An active account named "${name}" already exists`);
    }
  }

  function assertUniqueActivePaymentMethodName(
    ownerPersonId: string,
    name: string,
    excludeId?: string
  ): void {
    const target = name.toLowerCase();
    const conflict = store
      .listPaymentMethods(ownerPersonId)
      .find((m) => m.isActive && m.id !== excludeId && m.name.toLowerCase() === target);
    if (conflict) {
      throw new ConfigError('CONFLICT', `An active payment method named "${name}" already exists`);
    }
  }

  function assertUniqueActivePaymentMethodLast4(
    ownerPersonId: string,
    last4: string | null,
    excludeId?: string
  ): void {
    if (!last4) return;
    const conflict = store
      .listPaymentMethods(ownerPersonId)
      .find((m) => m.isActive && m.id !== excludeId && m.last4 === last4);
    if (conflict) {
      throw new ConfigError('CONFLICT', `An active card ending in ${last4} already exists`);
    }
  }

  function getDefaultActor(): Person {
    const people = store.listPeople();
    const admin = people.find((p) => p.isActive && p.hasAccount && p.role === 'admin');
    if (admin) return admin;
    const anyUser = people.find((p) => p.isActive && p.hasAccount);
    if (!anyUser) throw new ConfigError('NOT_FOUND', 'No active app users configured');
    return anyUser;
  }

  function getAppUsers(): Person[] {
    return store.listPeople().filter((p) => p.isActive && p.hasAccount);
  }

  function getCatalogForAI(): ConfigCatalogForAI {
    const people = store.listPeople().filter((p) => p.isActive);
    const categories = store.listCategories().filter((c) => c.isActive);
    const accountsById = new Map(
      store
        .listAccounts()
        .filter((a) => a.isActive)
        .map((a) => [a.id, a.name])
    );
    const peopleById = new Map(people.map((p) => [p.id, p.name]));
    const methods = store
      .listPaymentMethods()
      .filter((m) => m.isActive && peopleById.has(m.ownerPersonId));

    return {
      people: people.map((p, index) => ({
        name: p.name,
        handle: p.handle,
        aliases: p.aliases,
        hasAccount: p.hasAccount,
        tieBreakerRank: index + 1,
      })),
      categories: categories.map((c) => c.name),
      paymentMethods: methods.map((m) => ({
        ownerName: peopleById.get(m.ownerPersonId) ?? '',
        name: m.name,
        aliases: m.aliases,
        last4: m.last4,
        accountName: m.financialAccountId ? (accountsById.get(m.financialAccountId) ?? null) : null,
      })),
    };
  }

  function getConfigSnapshot(actorId: string): ConfigSnapshot {
    const actor = requireActor(actorId);
    return {
      actor,
      appUsers: getAppUsers(),
      accounts: store.listAccounts(actor.id),
      paymentMethods: store.listPaymentMethods(actor.id),
    };
  }

  function getActiveAllowlist(actorId: string) {
    requireActor(actorId);
    return {
      people: store.listPeople().filter((p) => p.isActive),
      categories: store.listCategories().filter((c) => c.isActive),
      paymentMethods: store.listPaymentMethods().filter((m) => m.isActive),
    };
  }

  function getAdminSnapshot(actorId: string): AdminSnapshot {
    const actor = requireAdmin(actorId);
    const auditPage = store.queryAuditLogs({ limit: 10, offset: 0 });
    return {
      actor,
      appUsers: getAppUsers(),
      people: store.listPeople(),
      categories: store.listCategories(),
      auditLogs: auditPage.items,
      auditLogTotal: auditPage.total,
      catalogForAI: getCatalogForAI(),
    };
  }

  function queryAuditLogs(actorId: string, query?: AuditLogQuery): AuditLogPage {
    requireAdmin(actorId);
    return store.queryAuditLogs(query);
  }

  // --- People (Admin only) ---

  function createPerson(actorId: string, input: CreatePersonInput): Person {
    const actor = requireAdmin(actorId);
    return store.runInTransaction(() => {
      const name = parseName(input.name);
      const handle = normalizeHandle(name, input.handle);
      assertUniqueActivePersonName(name);
      assertUniqueActivePersonHandle(handle);

      const hasAccount = Boolean(input.hasAccount);
      const role: Role = hasAccount && input.role === 'admin' ? 'admin' : 'user';
      const existing = store.listPeople();
      const maxOrder = existing.reduce((max, p) => Math.max(max, p.displayOrder), 0);
      const now = new Date().toISOString();

      const person: Person = {
        id: crypto.randomUUID(),
        name,
        handle,
        aliases: normalizeAliases(input.aliases),
        hasAccount,
        role,
        displayOrder: maxOrder + 1,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      store.insertPerson(person);
      recordAudit(
        actor.id,
        'person',
        person.id,
        'create',
        { name: person.name, handle: person.handle, hasAccount: person.hasAccount, role: person.role },
        now
      );
      return person;
    });
  }

  function updatePerson(actorId: string, personId: string, input: UpdatePersonInput): Person {
    const actor = requireAdmin(actorId);
    return store.runInTransaction(() => {
      const existing = store.getPersonById(personId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Person not found');

      const nextName = input.name !== undefined ? parseName(input.name) : existing.name;
      const nextHandle =
        input.handle !== undefined ? normalizeHandle(nextName, input.handle) : existing.handle;
      if (existing.isActive && nextName.toLowerCase() !== existing.name.toLowerCase()) {
        assertUniqueActivePersonName(nextName, existing.id);
      }
      if (existing.isActive && nextHandle.toLowerCase() !== existing.handle.toLowerCase()) {
        assertUniqueActivePersonHandle(nextHandle, existing.id);
      }

      const nextHasAccount =
        input.hasAccount !== undefined ? Boolean(input.hasAccount) : existing.hasAccount;
      const nextRole: Role = nextHasAccount ? (input.role ?? existing.role) : 'user';

      // Never demote the last active admin
      if (existing.role === 'admin' && (nextRole !== 'admin' || !nextHasAccount)) {
        const otherAdmins = store
          .listPeople()
          .filter((p) => p.isActive && p.hasAccount && p.role === 'admin' && p.id !== existing.id);
        if (otherAdmins.length === 0) {
          throw new ConfigError('VALIDATION', 'At least one active admin is required');
        }
      }

      const now = new Date().toISOString();
      const updated = store.updatePerson(personId, {
        name: nextName,
        handle: nextHandle,
        aliases: input.aliases !== undefined ? normalizeAliases(input.aliases) : existing.aliases,
        hasAccount: nextHasAccount,
        role: nextRole,
        updatedAt: now,
      });

      recordAudit(
        actor.id,
        'person',
        updated.id,
        'update',
        {
          before: {
            name: existing.name,
            handle: existing.handle,
            aliases: existing.aliases,
            hasAccount: existing.hasAccount,
            role: existing.role,
          },
          after: {
            name: updated.name,
            handle: updated.handle,
            aliases: updated.aliases,
            hasAccount: updated.hasAccount,
            role: updated.role,
          },
        },
        now
      );
      return updated;
    });
  }

  function setPersonActive(actorId: string, personId: string, isActive: boolean): Person {
    const actor = requireAdmin(actorId);
    return store.runInTransaction(() => {
      const existing = store.getPersonById(personId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Person not found');
      if (existing.isActive === isActive) return existing;

      if (!isActive && existing.role === 'admin') {
        const otherAdmins = store
          .listPeople()
          .filter((p) => p.isActive && p.hasAccount && p.role === 'admin' && p.id !== existing.id);
        if (otherAdmins.length === 0) {
          throw new ConfigError('VALIDATION', 'Cannot deactivate the last active admin');
        }
      }
      if (!isActive && existing.id === actor.id) {
        throw new ConfigError('VALIDATION', 'Cannot deactivate the currently active user');
      }
      if (isActive) {
        assertUniqueActivePersonName(existing.name, existing.id);
        assertUniqueActivePersonHandle(existing.handle, existing.id);
      }

      const now = new Date().toISOString();
      const updated = store.updatePerson(personId, { isActive, updatedAt: now });
      recordAudit(
        actor.id,
        'person',
        updated.id,
        isActive ? 'reactivate' : 'deactivate',
        { name: updated.name },
        now
      );
      return updated;
    });
  }

  function reorderPeople(actorId: string, orderedIds: string[]): Person[] {
    const actor = requireAdmin(actorId);
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      throw new ConfigError('VALIDATION', 'Ordered user IDs are required');
    }

    return store.runInTransaction(() => {
      const all = store.listPeople();
      const byId = new Map(all.map((p) => [p.id, p]));
      if (orderedIds.some((id) => !byId.has(id))) {
        throw new ConfigError('VALIDATION', 'Unknown person ID in reorder request');
      }

      const uniqueOrdered = Array.from(new Set(orderedIds));
      const uniqueSet = new Set(uniqueOrdered);
      const remaining = all.filter((p) => !uniqueSet.has(p.id)).map((p) => p.id);
      const finalOrder = [...uniqueOrdered, ...remaining];

      const now = new Date().toISOString();
      store.updatePeopleOrder(finalOrder, now);
      recordAudit(
        actor.id,
        'person',
        finalOrder[0] ?? actor.id,
        'reorder',
        { order: finalOrder.map((id) => byId.get(id)?.name ?? id) },
        now
      );
      return store.listPeople();
    });
  }

  // --- Categories (Admin only) ---

  function createCategory(actorId: string, input: CreateCategoryInput): Category {
    const actor = requireAdmin(actorId);
    return store.runInTransaction(() => {
      const name = parseName(input.name.replace(/^#+/, ''));
      assertUniqueActiveCategoryName(name);

      const now = new Date().toISOString();
      const category: Category = {
        id: crypto.randomUUID(),
        name,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      store.insertCategory(category);
      recordAudit(actor.id, 'category', category.id, 'create', { name: category.name }, now);
      return category;
    });
  }

  function updateCategory(
    actorId: string,
    categoryId: string,
    input: UpdateCategoryInput
  ): Category {
    const actor = requireAdmin(actorId);
    return store.runInTransaction(() => {
      const existing = store.getCategoryById(categoryId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Category not found');

      const name = parseName(input.name.replace(/^#+/, ''));
      if (existing.isActive && name.toLowerCase() !== existing.name.toLowerCase()) {
        assertUniqueActiveCategoryName(name, existing.id);
      }

      const now = new Date().toISOString();
      const updated = store.updateCategory(categoryId, { name, updatedAt: now });
      recordAudit(
        actor.id,
        'category',
        updated.id,
        'update',
        { before: existing.name, after: updated.name },
        now
      );
      return updated;
    });
  }

  function setCategoryActive(actorId: string, categoryId: string, isActive: boolean): Category {
    const actor = requireAdmin(actorId);
    return store.runInTransaction(() => {
      const existing = store.getCategoryById(categoryId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Category not found');
      if (existing.isActive === isActive) return existing;

      if (isActive) {
        assertUniqueActiveCategoryName(existing.name, existing.id);
      }

      const now = new Date().toISOString();
      const updated = store.updateCategory(categoryId, { isActive, updatedAt: now });
      recordAudit(
        actor.id,
        'category',
        updated.id,
        isActive ? 'reactivate' : 'deactivate',
        { name: updated.name },
        now
      );
      return updated;
    });
  }

  // --- Financial Accounts (Owner or Admin) ---

  function createAccount(actorId: string, input: CreateAccountInput): FinancialAccount {
    const ownerPersonId = input.ownerPersonId ?? actorId;
    const actor = requireOwnerOrAdmin(actorId, ownerPersonId);
    return store.runInTransaction(() => {
      const name = parseName(input.name);
      assertUniqueActiveAccountName(ownerPersonId, name);

      const now = new Date().toISOString();
      const account: FinancialAccount = {
        id: crypto.randomUUID(),
        ownerPersonId,
        name,
        institution: normalizeOptionalText(input.institution),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      store.insertAccount(account);
      recordAudit(
        actor.id,
        'financial_account',
        account.id,
        'create',
        { name: account.name, institution: account.institution },
        now
      );
      return account;
    });
  }

  function updateAccount(
    actorId: string,
    accountId: string,
    input: UpdateAccountInput
  ): FinancialAccount {
    return store.runInTransaction(() => {
      const existing = store.getAccountById(accountId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Financial account not found');
      const actor = requireOwnerOrAdmin(actorId, existing.ownerPersonId);

      const nextName = input.name !== undefined ? parseName(input.name) : existing.name;
      if (existing.isActive && nextName.toLowerCase() !== existing.name.toLowerCase()) {
        assertUniqueActiveAccountName(existing.ownerPersonId, nextName, existing.id);
      }

      const now = new Date().toISOString();
      const updated = store.updateAccount(accountId, {
        name: nextName,
        institution:
          input.institution !== undefined
            ? normalizeOptionalText(input.institution)
            : existing.institution,
        updatedAt: now,
      });
      recordAudit(
        actor.id,
        'financial_account',
        updated.id,
        'update',
        {
          before: { name: existing.name, institution: existing.institution },
          after: { name: updated.name, institution: updated.institution },
        },
        now
      );
      return updated;
    });
  }

  function setAccountActive(
    actorId: string,
    accountId: string,
    isActive: boolean
  ): FinancialAccount {
    return store.runInTransaction(() => {
      const existing = store.getAccountById(accountId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Financial account not found');
      const actor = requireOwnerOrAdmin(actorId, existing.ownerPersonId);
      if (existing.isActive === isActive) return existing;

      if (isActive) {
        assertUniqueActiveAccountName(existing.ownerPersonId, existing.name, existing.id);
      }

      const now = new Date().toISOString();
      const updated = store.updateAccount(accountId, { isActive, updatedAt: now });
      recordAudit(
        actor.id,
        'financial_account',
        updated.id,
        isActive ? 'reactivate' : 'deactivate',
        { name: updated.name },
        now
      );
      return updated;
    });
  }

  // --- Payment Methods (Owner or Admin) ---

  function validateLinkedAccount(
    ownerPersonId: string,
    financialAccountId: string | null | undefined
  ): string | null {
    if (!financialAccountId) return null;
    const acct = store.getAccountById(financialAccountId);
    if (!acct || acct.ownerPersonId !== ownerPersonId) {
      throw new ConfigError('VALIDATION', 'Linked account must belong to the same owner');
    }
    return acct.id;
  }

  function createPaymentMethod(actorId: string, input: CreatePaymentMethodInput): PaymentMethod {
    const ownerPersonId = input.ownerPersonId ?? actorId;
    const actor = requireOwnerOrAdmin(actorId, ownerPersonId);
    return store.runInTransaction(() => {
      const name = parseName(input.name);
      const last4 = normalizeLast4(input.last4);
      assertUniqueActivePaymentMethodName(ownerPersonId, name);
      assertUniqueActivePaymentMethodLast4(ownerPersonId, last4);

      const linkedAccountId = validateLinkedAccount(ownerPersonId, input.financialAccountId);
      const now = new Date().toISOString();
      const method: PaymentMethod = {
        id: crypto.randomUUID(),
        ownerPersonId,
        financialAccountId: linkedAccountId,
        name,
        aliases: normalizeAliases(input.aliases),
        last4,
        replacedFromId: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      store.insertPaymentMethod(method);
      recordAudit(
        actor.id,
        'payment_method',
        method.id,
        'create',
        { name: method.name, last4: method.last4, aliases: method.aliases },
        now
      );
      return method;
    });
  }

  function updatePaymentMethod(
    actorId: string,
    methodId: string,
    input: UpdatePaymentMethodInput
  ): PaymentMethod {
    return store.runInTransaction(() => {
      const existing = store.getPaymentMethodById(methodId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Payment method not found');
      const actor = requireOwnerOrAdmin(actorId, existing.ownerPersonId);

      const nextName = input.name !== undefined ? parseName(input.name) : existing.name;
      const nextLast4 = input.last4 !== undefined ? normalizeLast4(input.last4) : existing.last4;
      if (existing.isActive && nextName.toLowerCase() !== existing.name.toLowerCase()) {
        assertUniqueActivePaymentMethodName(existing.ownerPersonId, nextName, existing.id);
      }
      if (existing.isActive && nextLast4 !== existing.last4) {
        assertUniqueActivePaymentMethodLast4(existing.ownerPersonId, nextLast4, existing.id);
      }

      const nextAccountId =
        input.financialAccountId !== undefined
          ? validateLinkedAccount(existing.ownerPersonId, input.financialAccountId)
          : existing.financialAccountId;

      const now = new Date().toISOString();
      const updated = store.updatePaymentMethod(methodId, {
        financialAccountId: nextAccountId,
        name: nextName,
        aliases: input.aliases !== undefined ? normalizeAliases(input.aliases) : existing.aliases,
        last4: nextLast4,
        updatedAt: now,
      });

      recordAudit(
        actor.id,
        'payment_method',
        updated.id,
        'update',
        {
          before: {
            name: existing.name,
            last4: existing.last4,
            aliases: existing.aliases,
            financialAccountId: existing.financialAccountId,
          },
          after: {
            name: updated.name,
            last4: updated.last4,
            aliases: updated.aliases,
            financialAccountId: updated.financialAccountId,
          },
        },
        now
      );
      return updated;
    });
  }

  function setPaymentMethodActive(
    actorId: string,
    methodId: string,
    isActive: boolean
  ): PaymentMethod {
    return store.runInTransaction(() => {
      const existing = store.getPaymentMethodById(methodId);
      if (!existing) throw new ConfigError('NOT_FOUND', 'Payment method not found');
      const actor = requireOwnerOrAdmin(actorId, existing.ownerPersonId);
      if (existing.isActive === isActive) return existing;

      if (isActive) {
        assertUniqueActivePaymentMethodName(existing.ownerPersonId, existing.name, existing.id);
        assertUniqueActivePaymentMethodLast4(existing.ownerPersonId, existing.last4, existing.id);
      }

      const now = new Date().toISOString();
      const updated = store.updatePaymentMethod(methodId, { isActive, updatedAt: now });
      recordAudit(
        actor.id,
        'payment_method',
        updated.id,
        isActive ? 'reactivate' : 'deactivate',
        { name: updated.name },
        now
      );
      return updated;
    });
  }

  function replacePaymentMethod(
    actorId: string,
    oldMethodId: string,
    input: ReplacePaymentMethodInput
  ): { deactivated: PaymentMethod; created: PaymentMethod } {
    return store.runInTransaction(() => {
      const oldMethod = store.getPaymentMethodById(oldMethodId);
      if (!oldMethod) throw new ConfigError('NOT_FOUND', 'Payment method not found');
      const actor = requireOwnerOrAdmin(actorId, oldMethod.ownerPersonId);
      if (!oldMethod.isActive) {
        throw new ConfigError('VALIDATION', 'Only active payment methods can be replaced');
      }

      const name = parseName(input.name);
      const last4 = normalizeLast4(input.last4);
      // Allow reusing the old method's own name/last4 since oldMethod is deactivated atomically
      assertUniqueActivePaymentMethodName(oldMethod.ownerPersonId, name, oldMethod.id);
      assertUniqueActivePaymentMethodLast4(oldMethod.ownerPersonId, last4, oldMethod.id);

      const linkedAccountId =
        input.financialAccountId !== undefined
          ? validateLinkedAccount(oldMethod.ownerPersonId, input.financialAccountId)
          : oldMethod.financialAccountId;

      const now = new Date().toISOString();
      const newMethod: PaymentMethod = {
        id: crypto.randomUUID(),
        ownerPersonId: oldMethod.ownerPersonId,
        financialAccountId: linkedAccountId,
        name,
        aliases:
          input.aliases !== undefined ? normalizeAliases(input.aliases) : [...oldMethod.aliases],
        last4,
        replacedFromId: oldMethod.id,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const result = store.replacePaymentMethodAtomic(oldMethod.id, newMethod, now);
      recordAudit(
        actor.id,
        'payment_method',
        result.created.id,
        'replace',
        {
          replacedFromId: oldMethod.id,
          replacedFromName: oldMethod.name,
          oldLast4: oldMethod.last4,
          newName: result.created.name,
          newLast4: result.created.last4,
        },
        now
      );
      return result;
    });
  }

  return {
    getDefaultActor,
    getAppUsers,
    getConfigSnapshot,
    getActiveAllowlist,
    getAdminSnapshot,
    queryAuditLogs,
    getCatalogForAI,
    createPerson,
    updatePerson,
    setPersonActive,
    reorderPeople,
    createCategory,
    updateCategory,
    setCategoryActive,
    createAccount,
    updateAccount,
    setAccountActive,
    createPaymentMethod,
    updatePaymentMethod,
    setPaymentMethodActive,
    replacePaymentMethod,
  };
}

export type ConfigModule = ReturnType<typeof createConfigModule>;

declare global {
  // eslint-disable-next-line no-var
  var __splittConfigModule: ConfigModule | undefined;
}

export function getConfigModule(): ConfigModule {
  if (!globalThis.__splittConfigModule) {
    const dbPath =
      process.env.SPLITT_DB_PATH || path.join(process.cwd(), 'data', 'splitt.db');
    const store = new SqliteConfigStore(dbPath);
    globalThis.__splittConfigModule = createConfigModule(store);
  }
  return globalThis.__splittConfigModule;
}
