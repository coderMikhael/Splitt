export type Role = 'admin' | 'user';

export type Person = {
  id: string;
  name: string;
  handle: string;
  aliases: string[];
  hasAccount: boolean;
  role: Role;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type Category = {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type FinancialAccount = {
  id: string;
  ownerPersonId: string;
  name: string;
  institution: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PaymentMethod = {
  id: string;
  ownerPersonId: string;
  financialAccountId: string | null;
  name: string;
  aliases: string[];
  last4: string | null;
  replacedFromId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AuditEntityType =
  | 'person'
  | 'category'
  | 'financial_account'
  | 'payment_method';

export type AuditAction =
  | 'create'
  | 'update'
  | 'deactivate'
  | 'reactivate'
  | 'reorder'
  | 'replace';

export type AuditLogEntry = {
  id: string;
  actorPersonId: string;
  actorName?: string;
  entityType: AuditEntityType;
  entityId: string;
  action: AuditAction;
  diff: Record<string, unknown>;
  createdAt: string;
};

/**
 * Plain-name catalog exported to the AI Input Engine.
 * Strictly zero UUIDs, zero credentials, active records only.
 */
export type ConfigCatalogForAI = {
  people: Array<{
    name: string;
    handle: string;
    aliases: string[];
    hasAccount: boolean;
    tieBreakerRank: number;
  }>;
  categories: string[];
  paymentMethods: Array<{
    ownerName: string;
    name: string;
    aliases: string[];
    last4: string | null;
    accountName: string | null;
  }>;
};

export type ConfigSnapshot = {
  actor: Person;
  appUsers: Person[];
  accounts: FinancialAccount[];
  paymentMethods: PaymentMethod[];
};

export type AuditLogQuery = {
  limit?: number;
  offset?: number;
  search?: string;
  action?: AuditAction | 'ALL';
  entityType?: AuditEntityType | 'ALL';
};

export type AuditLogPage = {
  items: AuditLogEntry[];
  total: number;
};

export type AdminSnapshot = {
  actor: Person;
  appUsers: Person[];
  people: Person[];
  categories: Category[];
  auditLogs: AuditLogEntry[];
  auditLogTotal: number;
  catalogForAI: ConfigCatalogForAI;
};

export type CreatePersonInput = {
  name: string;
  handle?: string;
  aliases?: string[];
  hasAccount: boolean;
  role?: Role;
};

export type UpdatePersonInput = {
  name?: string;
  handle?: string;
  aliases?: string[];
  hasAccount?: boolean;
  role?: Role;
};

export type CreateCategoryInput = {
  name: string;
};

export type UpdateCategoryInput = {
  name: string;
};

export type CreateAccountInput = {
  ownerPersonId?: string;
  name: string;
  institution?: string | null;
};

export type UpdateAccountInput = {
  name?: string;
  institution?: string | null;
};

export type CreatePaymentMethodInput = {
  ownerPersonId?: string;
  financialAccountId?: string | null;
  name: string;
  aliases?: string[];
  last4?: string | null;
};

export type UpdatePaymentMethodInput = {
  financialAccountId?: string | null;
  name?: string;
  aliases?: string[];
  last4?: string | null;
};

export type ReplacePaymentMethodInput = {
  name: string;
  last4?: string | null;
  aliases?: string[];
  financialAccountId?: string | null;
};

/**
 * Storage seam — implemented by SqliteConfigStore locally and swappable
 * to SupabaseConfigStore without changing domain rules or UI.
 */
export interface ConfigStore {
  runInTransaction<T>(fn: () => T): T;

  listPeople(): Person[];
  getPersonById(id: string): Person | null;
  insertPerson(person: Person): Person;
  updatePerson(id: string, patch: Partial<Omit<Person, 'id' | 'createdAt'>>): Person;
  updatePeopleOrder(orderedIds: string[], updatedAt: string): void;

  listCategories(): Category[];
  getCategoryById(id: string): Category | null;
  insertCategory(category: Category): Category;
  updateCategory(id: string, patch: Partial<Omit<Category, 'id' | 'createdAt'>>): Category;

  listAccounts(ownerPersonId?: string): FinancialAccount[];
  getAccountById(id: string): FinancialAccount | null;
  insertAccount(account: FinancialAccount): FinancialAccount;
  updateAccount(
    id: string,
    patch: Partial<Omit<FinancialAccount, 'id' | 'ownerPersonId' | 'createdAt'>>
  ): FinancialAccount;

  listPaymentMethods(ownerPersonId?: string): PaymentMethod[];
  getPaymentMethodById(id: string): PaymentMethod | null;
  insertPaymentMethod(method: PaymentMethod): PaymentMethod;
  updatePaymentMethod(
    id: string,
    patch: Partial<Omit<PaymentMethod, 'id' | 'ownerPersonId' | 'createdAt'>>
  ): PaymentMethod;
  replacePaymentMethodAtomic(
    oldId: string,
    newMethod: PaymentMethod,
    updatedAt: string
  ): { deactivated: PaymentMethod; created: PaymentMethod };

  insertAuditLog(entry: Omit<AuditLogEntry, 'actorName'>): void;
  listAuditLogs(limit?: number): AuditLogEntry[];
  queryAuditLogs(query?: AuditLogQuery): AuditLogPage;
}
