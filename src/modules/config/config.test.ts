import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError, createConfigModule, type ConfigModule } from './index';
import { SqliteConfigStore } from './sqlite-store';

describe('ConfigModule invariants', () => {
  let store: SqliteConfigStore;
  let config: ConfigModule;

  beforeEach(() => {
    store = new SqliteConfigStore(':memory:');
    config = createConfigModule(store);
  });

  afterEach(() => {
    store.close();
  });

  it('seeds unbounded people (app users + split-only), categories, accounts, and replacement chain', () => {
    const admin = config.getDefaultActor();
    expect(admin.name).toBe('KP');
    expect(admin.role).toBe('admin');

    const snap = config.getAdminSnapshot(admin.id);
    expect(snap.people.length).toBe(7);
    expect(snap.people.filter((p) => p.hasAccount).length).toBe(5);
    expect(snap.people.filter((p) => !p.hasAccount).length).toBe(2);
    expect(snap.categories.length).toBe(6);

    const kpConfig = config.getConfigSnapshot(admin.id);
    const activeChase = kpConfig.paymentMethods.find((m) => m.last4 === '5678');
    const oldChase = kpConfig.paymentMethods.find((m) => m.last4 === '1234');
    expect(activeChase?.isActive).toBe(true);
    expect(oldChase?.isActive).toBe(false);
    expect(activeChase?.replacedFromId).toBe(oldChase?.id);
  });

  it('enforces admin-only access for people and categories, and owner-only for accounts/methods', () => {
    const haliId = 'person-hali';

    expect(() => config.getAdminSnapshot(haliId)).toThrowError(ConfigError);
    expect(() =>
      config.createPerson(haliId, { name: 'Sam', hasAccount: false })
    ).toThrowError(/Admin access required/);
    expect(() => config.createCategory(haliId, { name: 'Pets' })).toThrowError(
      /Admin access required/
    );

    // Hali can manage her own accounts & methods
    const haliAcct = config.createAccount(haliId, {
      name: 'Ally Savings',
      institution: 'Ally',
    });
    expect(haliAcct.ownerPersonId).toBe(haliId);

    // Hali cannot edit KP's account or payment method
    expect(() =>
      config.updateAccount(haliId, 'acct-kp-chase', { name: 'Hacked' })
    ).toThrowError(/own accounts/);
    expect(() =>
      config.setPaymentMethodActive(haliId, 'pm-kp-amex', false)
    ).toThrowError(/own accounts/);
  });

  it('preserves immutable IDs across renames and prevents duplicate active names (case-insensitive)', () => {
    const kpId = 'person-kp';

    const created = config.createPerson(kpId, {
      name: 'Alex',
      aliases: ['Al', 'Alex P'],
      hasAccount: false,
    });
    const renamed = config.updatePerson(kpId, created.id, { name: 'Alexander' });
    expect(renamed.id).toBe(created.id);
    expect(renamed.name).toBe('Alexander');

    expect(() =>
      config.createPerson(kpId, { name: 'alexander', hasAccount: false })
    ).toThrowError(/already exists/);

    // Categories also block case-insensitive active duplicates
    expect(() => config.createCategory(kpId, { name: 'groceries' })).toThrowError(
      /already exists/
    );
  });

  it('deactivates instead of deleting, allows reactivation, and protects the last active admin', () => {
    const kpId = 'person-kp';

    // Cannot deactivate last active admin
    expect(() => config.setPersonActive(kpId, kpId, false)).toThrowError(/last active admin/);
    expect(() => config.updatePerson(kpId, kpId, { role: 'user' })).toThrowError(
      /active admin/
    );

    // Deactivate & reactivate a category
    const cat = config.createCategory(kpId, { name: 'Subscriptions' });
    const deactivated = config.setCategoryActive(kpId, cat.id, false);
    expect(deactivated.isActive).toBe(false);

    // Re-creating same name while inactive succeeds; reactivating old one then conflicts
    config.createCategory(kpId, { name: 'Subscriptions' });
    expect(() => config.setCategoryActive(kpId, cat.id, true)).toThrowError(/already exists/);
  });

  it('atomically replaces a card, deactivates the old card, links replacedFromId, and logs audit', () => {
    const kpId = 'person-kp';
    const { deactivated, created } = config.replacePaymentMethod(kpId, 'pm-kp-amex', {
      name: 'Amex Gold',
      last4: '7777',
    });

    expect(deactivated.id).toBe('pm-kp-amex');
    expect(deactivated.isActive).toBe(false);
    expect(created.isActive).toBe(true);
    expect(created.replacedFromId).toBe(deactivated.id);
    expect(created.last4).toBe('7777');
    expect(created.aliases).toEqual(['Amex']);
    expect(created.financialAccountId).toBe('acct-kp-amex');

    // Cannot replace an already inactive card
    expect(() =>
      config.replacePaymentMethod(kpId, deactivated.id, { name: 'Amex 3', last4: '8888' })
    ).toThrowError(/Only active payment methods/);

    const logs = config.getAdminSnapshot(kpId).auditLogs;
    expect(logs[0]?.action).toBe('replace');
    expect(logs[0]?.entityId).toBe(created.id);
  });

  it('reorders people for deterministic tie-breaker allocation and records audit log', () => {
    const kpId = 'person-kp';
    const reordered = config.reorderPeople(kpId, ['person-hali', 'person-kp']);
    expect(reordered[0]?.id).toBe('person-hali');
    expect(reordered[0]?.displayOrder).toBe(1);
    expect(reordered[1]?.id).toBe('person-kp');
    expect(reordered[1]?.displayOrder).toBe(2);

    const catalog = config.getCatalogForAI();
    expect(catalog.people[0]?.name).toBe('Hali');
    expect(catalog.people[0]?.tieBreakerRank).toBe(1);
    expect(catalog.people[1]?.name).toBe('KP');
    expect(catalog.people[1]?.tieBreakerRank).toBe(2);
  });

  it('exports ConfigCatalogForAI with active plain names only and zero UUIDs', () => {
    const kpId = 'person-kp';
    config.setPersonActive(kpId, 'person-maya', false);
    config.setCategoryActive(kpId, 'cat-rent', false);

    const catalog = config.getCatalogForAI();
    const serialized = JSON.stringify(catalog);

    // Zero internal IDs leaked to AI prompt
    expect(serialized).not.toContain('person-');
    expect(serialized).not.toContain('cat-');
    expect(serialized).not.toContain('acct-');
    expect(serialized).not.toContain('pm-');

    // Inactive items excluded
    expect(catalog.people.some((p) => p.name === 'Maya')).toBe(false);
    expect(catalog.categories).not.toContain('Rent');
    expect(catalog.paymentMethods.some((m) => m.last4 === '1234')).toBe(false);
    expect(catalog.paymentMethods.some((m) => m.last4 === '5678')).toBe(true);
  });

  it('rejects duplicate active handles and duplicate active card last4 (including reactivation)', () => {
    const kpId = 'person-kp';

    expect(() =>
      config.createPerson(kpId, { name: 'KP Two', handle: '@kp', hasAccount: false })
    ).toThrowError(/handle/i);

    const maya = config.setPersonActive(kpId, 'person-maya', false);
    config.createPerson(kpId, { name: 'Maya Two', handle: '@Maya', hasAccount: false });
    expect(() => config.setPersonActive(kpId, maya.id, true)).toThrowError(/handle/i);

    expect(() =>
      config.createPaymentMethod(kpId, { name: 'Amex Duplicate', last4: '9001' })
    ).toThrowError(/9001/);

    const amex = config.setPaymentMethodActive(kpId, 'pm-kp-amex', false);
    config.createPaymentMethod(kpId, { name: 'Amex Backup', last4: '9001' });
    expect(() => config.setPaymentMethodActive(kpId, amex.id, true)).toThrowError(/9001/);
  });

  it('prevents an admin from deactivating themselves even when another admin exists', () => {
    const kpId = 'person-kp';
    config.updatePerson(kpId, 'person-hali', { role: 'admin' });
    expect(() => config.setPersonActive(kpId, kpId, false)).toThrowError(/currently active user/);
  });

  it('validates reorderPeople against empty or unknown IDs', () => {
    const kpId = 'person-kp';
    expect(() => config.reorderPeople(kpId, [])).toThrowError(/required/);
    expect(() => config.reorderPeople(kpId, ['person-unknown'])).toThrowError(/Unknown person/);
  });

  it('rolls back entity writes if audit log insertion fails', () => {
    const kpId = 'person-kp';
    const originalInsertAudit = store.insertAuditLog.bind(store);
    store.insertAuditLog = () => {
      throw new Error('Audit write failure');
    };

    expect(() => config.createCategory(kpId, { name: 'RollbackTest' })).toThrowError(
      /Audit write failure/
    );
    store.insertAuditLog = originalInsertAudit;
    expect(store.listCategories().some((c) => c.name === 'RollbackTest')).toBe(false);
  });

  it('paginates and filters audit logs and supports account/category updates', () => {
    const kpId = 'person-kp';
    const acct = config.createAccount(kpId, { name: 'Chase Checking', institution: 'Chase' });
    config.updateAccount(kpId, acct.id, { name: 'Chase Total Checking' });
    config.updateCategory(kpId, 'cat-dining', { name: 'Dining Out' });

    const page1 = config.queryAuditLogs(kpId, { limit: 2, offset: 0 });
    const page2 = config.queryAuditLogs(kpId, { limit: 2, offset: 2 });
    expect(page1.items.length).toBe(2);
    expect(page1.total).toBeGreaterThanOrEqual(4);
    expect(page2.items.length).toBe(2);
    expect(page1.items[0]?.id).not.toBe(page2.items[0]?.id);

    const filtered = config.queryAuditLogs(kpId, { search: 'Dining Out' });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.entityId).toBe('cat-dining');
  });
});
