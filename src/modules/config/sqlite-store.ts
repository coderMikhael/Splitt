import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AuditAction,
  AuditEntityType,
  AuditLogEntry,
  AuditLogPage,
  AuditLogQuery,
  Category,
  ConfigStore,
  FinancialAccount,
  PaymentMethod,
  Person,
  Role,
} from './types';

type PersonRow = {
  id: string;
  name: string;
  handle: string;
  aliases_json: string;
  has_account: number;
  role: Role;
  display_order: number;
  is_active: number;
  created_at: string;
  updated_at: string;
};

type CategoryRow = {
  id: string;
  name: string;
  is_active: number;
  created_at: string;
  updated_at: string;
};

type AccountRow = {
  id: string;
  owner_person_id: string;
  name: string;
  institution: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
};

type PaymentMethodRow = {
  id: string;
  owner_person_id: string;
  financial_account_id: string | null;
  name: string;
  aliases_json: string;
  last4: string | null;
  replaced_from_id: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
};

type AuditRow = {
  id: string;
  actor_person_id: string;
  actor_name: string | null;
  entity_type: AuditEntityType;
  entity_id: string;
  action: AuditAction;
  diff_json: string;
  created_at: string;
};

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function mapPerson(row: PersonRow): Person {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    aliases: parseStringArray(row.aliases_json),
    hasAccount: row.has_account === 1,
    role: row.role,
    displayOrder: row.display_order,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAccount(row: AccountRow): FinancialAccount {
  return {
    id: row.id,
    ownerPersonId: row.owner_person_id,
    name: row.name,
    institution: row.institution,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPaymentMethod(row: PaymentMethodRow): PaymentMethod {
  return {
    id: row.id,
    ownerPersonId: row.owner_person_id,
    financialAccountId: row.financial_account_id,
    name: row.name,
    aliases: parseStringArray(row.aliases_json),
    last4: row.last4,
    replacedFromId: row.replaced_from_id,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAudit(row: AuditRow): AuditLogEntry {
  let diff: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.diff_json);
    if (parsed && typeof parsed === 'object') diff = parsed as Record<string, unknown>;
  } catch {
    diff = {};
  }
  return {
    id: row.id,
    actorPersonId: row.actor_person_id,
    actorName: row.actor_name ?? undefined,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    diff,
    createdAt: row.created_at,
  };
}

export class SqliteConfigStore implements ConfigStore {
  private db: Database.Database;

  constructor(dbPath: string, options?: { seed?: boolean }) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
    if (options?.seed !== false) {
      this.seedIfEmpty();
    }
  }

  close(): void {
    this.db.close();
  }

  runInTransaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS people (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        handle TEXT NOT NULL,
        aliases_json TEXT NOT NULL DEFAULT '[]',
        has_account INTEGER NOT NULL DEFAULT 1,
        role TEXT NOT NULL CHECK (role IN ('admin', 'user')) DEFAULT 'user',
        display_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS financial_accounts (
        id TEXT PRIMARY KEY,
        owner_person_id TEXT NOT NULL REFERENCES people(id),
        name TEXT NOT NULL,
        institution TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_methods (
        id TEXT PRIMARY KEY,
        owner_person_id TEXT NOT NULL REFERENCES people(id),
        financial_account_id TEXT REFERENCES financial_accounts(id),
        name TEXT NOT NULL,
        aliases_json TEXT NOT NULL DEFAULT '[]',
        last4 TEXT,
        replaced_from_id TEXT REFERENCES payment_methods(id),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_person_id TEXT NOT NULL REFERENCES people(id),
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        diff_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_accounts_owner ON financial_accounts(owner_person_id);
      CREATE INDEX IF NOT EXISTS idx_methods_owner ON payment_methods(owner_person_id);
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_people_active_name ON people(LOWER(name)) WHERE is_active = 1;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_people_active_handle ON people(LOWER(handle)) WHERE is_active = 1;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_active_name ON categories(LOWER(name)) WHERE is_active = 1;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_active_name ON financial_accounts(owner_person_id, LOWER(name)) WHERE is_active = 1;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_methods_active_name ON payment_methods(owner_person_id, LOWER(name)) WHERE is_active = 1;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_methods_active_last4 ON payment_methods(owner_person_id, last4) WHERE is_active = 1 AND last4 IS NOT NULL;
    `);
  }

  private seedIfEmpty(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as count FROM people').get() as { count: number };
    if (countRow.count > 0) return;

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      const seedPeople: Person[] = [
        {
          id: 'person-kp',
          name: 'KP',
          handle: '@KP',
          aliases: ['Khilan', 'Khilan Patel'],
          hasAccount: true,
          role: 'admin',
          displayOrder: 1,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'person-hali',
          name: 'Hali',
          handle: '@Hali',
          aliases: [],
          hasAccount: true,
          role: 'user',
          displayOrder: 2,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'person-disha',
          name: 'Disha',
          handle: '@Disha',
          aliases: [],
          hasAccount: true,
          role: 'user',
          displayOrder: 3,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'person-vats',
          name: 'Vats',
          handle: '@Vats',
          aliases: ['Vatsal'],
          hasAccount: true,
          role: 'user',
          displayOrder: 4,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'person-amal',
          name: 'Amal',
          handle: '@Amal',
          aliases: [],
          hasAccount: true,
          role: 'user',
          displayOrder: 5,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'person-rohan',
          name: 'Rohan',
          handle: '@Rohan',
          aliases: [],
          hasAccount: false,
          role: 'user',
          displayOrder: 6,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'person-maya',
          name: 'Maya',
          handle: '@Maya',
          aliases: [],
          hasAccount: false,
          role: 'user',
          displayOrder: 7,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ];

      for (const p of seedPeople) this.insertPerson(p);

      const categoryNames = ['Groceries', 'Dining', 'Utilities', 'Travel', 'Rent', 'Household'];
      for (const name of categoryNames) {
        this.insertCategory({
          id: `cat-${name.toLowerCase()}`,
          name,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        });
      }

      // KP's accounts & payment methods
      const kpChaseAcct: FinancialAccount = {
        id: 'acct-kp-chase',
        ownerPersonId: 'person-kp',
        name: 'Chase Sapphire Reserve',
        institution: 'Chase',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const kpAmexAcct: FinancialAccount = {
        id: 'acct-kp-amex',
        ownerPersonId: 'person-kp',
        name: 'Amex Gold',
        institution: 'American Express',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const kpMercuryAcct: FinancialAccount = {
        id: 'acct-kp-mercury',
        ownerPersonId: 'person-kp',
        name: 'Mercury Checking',
        institution: 'Mercury',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const haliCapOneAcct: FinancialAccount = {
        id: 'acct-hali-capone',
        ownerPersonId: 'person-hali',
        name: 'Capital One Venture',
        institution: 'Capital One',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      for (const acct of [kpChaseAcct, kpAmexAcct, kpMercuryAcct, haliCapOneAcct]) {
        this.insertAccount(acct);
      }

      const kpChaseOld: PaymentMethod = {
        id: 'pm-kp-chase-old',
        ownerPersonId: 'person-kp',
        financialAccountId: kpChaseAcct.id,
        name: 'Chase Sapphire (1234)',
        aliases: ['Old CSR'],
        last4: '1234',
        replacedFromId: null,
        isActive: false,
        createdAt: now,
        updatedAt: now,
      };
      const kpChaseActive: PaymentMethod = {
        id: 'pm-kp-chase-active',
        ownerPersonId: 'person-kp',
        financialAccountId: kpChaseAcct.id,
        name: 'Chase Sapphire',
        aliases: ['CSR', 'Sapphire'],
        last4: '5678',
        replacedFromId: kpChaseOld.id,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const kpAmex: PaymentMethod = {
        id: 'pm-kp-amex',
        ownerPersonId: 'person-kp',
        financialAccountId: kpAmexAcct.id,
        name: 'Amex Gold',
        aliases: ['Amex'],
        last4: '9001',
        replacedFromId: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const kpMercury: PaymentMethod = {
        id: 'pm-kp-mercury',
        ownerPersonId: 'person-kp',
        financialAccountId: kpMercuryAcct.id,
        name: 'Mercury Debit',
        aliases: ['Checking', 'ACH'],
        last4: '3310',
        replacedFromId: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const kpCash: PaymentMethod = {
        id: 'pm-kp-cash',
        ownerPersonId: 'person-kp',
        financialAccountId: null,
        name: 'Cash',
        aliases: ['Wallet'],
        last4: null,
        replacedFromId: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const haliVenture: PaymentMethod = {
        id: 'pm-hali-venture',
        ownerPersonId: 'person-hali',
        financialAccountId: haliCapOneAcct.id,
        name: 'Venture Card',
        aliases: ['CapOne', 'Venture'],
        last4: '4421',
        replacedFromId: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const haliCash: PaymentMethod = {
        id: 'pm-hali-cash',
        ownerPersonId: 'person-hali',
        financialAccountId: null,
        name: 'Cash',
        aliases: [],
        last4: null,
        replacedFromId: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      for (const pm of [kpChaseOld, kpChaseActive, kpAmex, kpMercury, kpCash, haliVenture, haliCash]) {
        this.insertPaymentMethod(pm);
      }

      this.insertAuditLog({
        id: crypto.randomUUID(),
        actorPersonId: 'person-kp',
        entityType: 'payment_method',
        entityId: kpChaseActive.id,
        action: 'replace',
        diff: {
          replacedFrom: 'Chase Sapphire (1234)',
          newName: 'Chase Sapphire',
          last4: '5678',
        },
        createdAt: now,
      });
    });

    tx();
  }

  listPeople(): Person[] {
    const rows = this.db
      .prepare('SELECT * FROM people ORDER BY display_order ASC, created_at ASC')
      .all() as PersonRow[];
    return rows.map(mapPerson);
  }

  getPersonById(id: string): Person | null {
    const row = this.db.prepare('SELECT * FROM people WHERE id = ?').get(id) as PersonRow | undefined;
    return row ? mapPerson(row) : null;
  }

  insertPerson(person: Person): Person {
    this.db
      .prepare(
        `INSERT INTO people (id, name, handle, aliases_json, has_account, role, display_order, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        person.id,
        person.name,
        person.handle,
        JSON.stringify(person.aliases),
        person.hasAccount ? 1 : 0,
        person.role,
        person.displayOrder,
        person.isActive ? 1 : 0,
        person.createdAt,
        person.updatedAt
      );
    return person;
  }

  updatePerson(id: string, patch: Partial<Omit<Person, 'id' | 'createdAt'>>): Person {
    const existing = this.getPersonById(id);
    if (!existing) throw new Error(`Person not found: ${id}`);
    const next: Person = { ...existing, ...patch };
    this.db
      .prepare(
        `UPDATE people
         SET name = ?, handle = ?, aliases_json = ?, has_account = ?, role = ?, display_order = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.name,
        next.handle,
        JSON.stringify(next.aliases),
        next.hasAccount ? 1 : 0,
        next.role,
        next.displayOrder,
        next.isActive ? 1 : 0,
        next.updatedAt,
        id
      );
    return next;
  }

  updatePeopleOrder(orderedIds: string[], updatedAt: string): void {
    const stmt = this.db.prepare(
      'UPDATE people SET display_order = ?, updated_at = ? WHERE id = ?'
    );
    const tx = this.db.transaction(() => {
      orderedIds.forEach((id, index) => {
        stmt.run(index + 1, updatedAt, id);
      });
    });
    tx();
  }

  listCategories(): Category[] {
    const rows = this.db
      .prepare('SELECT * FROM categories ORDER BY LOWER(name) ASC')
      .all() as CategoryRow[];
    return rows.map(mapCategory);
  }

  getCategoryById(id: string): Category | null {
    const row = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as
      | CategoryRow
      | undefined;
    return row ? mapCategory(row) : null;
  }

  insertCategory(category: Category): Category {
    this.db
      .prepare(
        `INSERT INTO categories (id, name, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        category.id,
        category.name,
        category.isActive ? 1 : 0,
        category.createdAt,
        category.updatedAt
      );
    return category;
  }

  updateCategory(id: string, patch: Partial<Omit<Category, 'id' | 'createdAt'>>): Category {
    const existing = this.getCategoryById(id);
    if (!existing) throw new Error(`Category not found: ${id}`);
    const next: Category = { ...existing, ...patch };
    this.db
      .prepare('UPDATE categories SET name = ?, is_active = ?, updated_at = ? WHERE id = ?')
      .run(next.name, next.isActive ? 1 : 0, next.updatedAt, id);
    return next;
  }

  listAccounts(ownerPersonId?: string): FinancialAccount[] {
    const rows = ownerPersonId
      ? (this.db
          .prepare(
            'SELECT * FROM financial_accounts WHERE owner_person_id = ? ORDER BY LOWER(name) ASC'
          )
          .all(ownerPersonId) as AccountRow[])
      : (this.db
          .prepare('SELECT * FROM financial_accounts ORDER BY LOWER(name) ASC')
          .all() as AccountRow[]);
    return rows.map(mapAccount);
  }

  getAccountById(id: string): FinancialAccount | null {
    const row = this.db.prepare('SELECT * FROM financial_accounts WHERE id = ?').get(id) as
      | AccountRow
      | undefined;
    return row ? mapAccount(row) : null;
  }

  insertAccount(account: FinancialAccount): FinancialAccount {
    this.db
      .prepare(
        `INSERT INTO financial_accounts (id, owner_person_id, name, institution, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        account.id,
        account.ownerPersonId,
        account.name,
        account.institution,
        account.isActive ? 1 : 0,
        account.createdAt,
        account.updatedAt
      );
    return account;
  }

  updateAccount(
    id: string,
    patch: Partial<Omit<FinancialAccount, 'id' | 'ownerPersonId' | 'createdAt'>>
  ): FinancialAccount {
    const existing = this.getAccountById(id);
    if (!existing) throw new Error(`Account not found: ${id}`);
    const next: FinancialAccount = { ...existing, ...patch };
    this.db
      .prepare(
        'UPDATE financial_accounts SET name = ?, institution = ?, is_active = ?, updated_at = ? WHERE id = ?'
      )
      .run(next.name, next.institution, next.isActive ? 1 : 0, next.updatedAt, id);
    return next;
  }

  listPaymentMethods(ownerPersonId?: string): PaymentMethod[] {
    const rows = ownerPersonId
      ? (this.db
          .prepare(
            'SELECT * FROM payment_methods WHERE owner_person_id = ? ORDER BY LOWER(name) ASC'
          )
          .all(ownerPersonId) as PaymentMethodRow[])
      : (this.db
          .prepare('SELECT * FROM payment_methods ORDER BY LOWER(name) ASC')
          .all() as PaymentMethodRow[]);
    return rows.map(mapPaymentMethod);
  }

  getPaymentMethodById(id: string): PaymentMethod | null {
    const row = this.db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(id) as
      | PaymentMethodRow
      | undefined;
    return row ? mapPaymentMethod(row) : null;
  }

  insertPaymentMethod(method: PaymentMethod): PaymentMethod {
    this.db
      .prepare(
        `INSERT INTO payment_methods (id, owner_person_id, financial_account_id, name, aliases_json, last4, replaced_from_id, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        method.id,
        method.ownerPersonId,
        method.financialAccountId,
        method.name,
        JSON.stringify(method.aliases),
        method.last4,
        method.replacedFromId,
        method.isActive ? 1 : 0,
        method.createdAt,
        method.updatedAt
      );
    return method;
  }

  updatePaymentMethod(
    id: string,
    patch: Partial<Omit<PaymentMethod, 'id' | 'ownerPersonId' | 'createdAt'>>
  ): PaymentMethod {
    const existing = this.getPaymentMethodById(id);
    if (!existing) throw new Error(`Payment method not found: ${id}`);
    const next: PaymentMethod = { ...existing, ...patch };
    this.db
      .prepare(
        `UPDATE payment_methods
         SET financial_account_id = ?, name = ?, aliases_json = ?, last4 = ?, replaced_from_id = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.financialAccountId,
        next.name,
        JSON.stringify(next.aliases),
        next.last4,
        next.replacedFromId,
        next.isActive ? 1 : 0,
        next.updatedAt,
        id
      );
    return next;
  }

  replacePaymentMethodAtomic(
    oldId: string,
    newMethod: PaymentMethod,
    updatedAt: string
  ): { deactivated: PaymentMethod; created: PaymentMethod } {
    const tx = this.db.transaction(() => {
      const deactivated = this.updatePaymentMethod(oldId, {
        isActive: false,
        updatedAt,
      });
      const created = this.insertPaymentMethod(newMethod);
      return { deactivated, created };
    });
    return tx();
  }

  insertAuditLog(entry: Omit<AuditLogEntry, 'actorName'>): void {
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_person_id, entity_type, entity_id, action, diff_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.actorPersonId,
        entry.entityType,
        entry.entityId,
        entry.action,
        JSON.stringify(entry.diff),
        entry.createdAt
      );
  }

  listAuditLogs(limit = 50): AuditLogEntry[] {
    const rows = this.db
      .prepare(
        `SELECT a.*, p.name AS actor_name
         FROM audit_logs a
         LEFT JOIN people p ON p.id = a.actor_person_id
         ORDER BY a.created_at DESC
         LIMIT ?`
      )
      .all(limit) as AuditRow[];
    return rows.map(mapAudit);
  }

  queryAuditLogs(query: AuditLogQuery = {}): AuditLogPage {
    const limit = Math.max(1, Math.min(query.limit ?? 10, 200));
    const offset = Math.max(0, query.offset ?? 0);
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (query.action && query.action !== 'ALL') {
      clauses.push('a.action = ?');
      params.push(query.action);
    }
    if (query.entityType && query.entityType !== 'ALL') {
      clauses.push('a.entity_type = ?');
      params.push(query.entityType);
    }
    const q = query.search?.trim().toLowerCase();
    if (q) {
      const like = `%${q}%`;
      clauses.push(
        "(LOWER(a.id) LIKE ? OR LOWER(a.entity_id) LIKE ? OR LOWER(a.action) LIKE ? OR LOWER(a.entity_type) LIKE ? OR LOWER(a.diff_json) LIKE ? OR LOWER(COALESCE(p.name, '')) LIKE ?)"
      );
      params.push(like, like, like, like, like, like);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM audit_logs a
         LEFT JOIN people p ON p.id = a.actor_person_id
         ${whereSql}`
      )
      .get(...params) as { total: number };

    const rows = this.db
      .prepare(
        `SELECT a.*, p.name AS actor_name
         FROM audit_logs a
         LEFT JOIN people p ON p.id = a.actor_person_id
         ${whereSql}
         ORDER BY a.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as AuditRow[];

    return { items: rows.map(mapAudit), total: totalRow.total };
  }
}
