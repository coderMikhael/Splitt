import type { ExtractedTransaction } from '@/input-engine';
import type { Category, PaymentMethod, Person } from '@/modules/config/types';

export interface ConfigAllowlist {
  people: Person[];
  categories: Category[];
  paymentMethods: PaymentMethod[];
}

export interface MappedPayment {
  payerPersonId?: string;
  paymentMethodId?: string;
  amountCents?: number;
}

export interface MappedSplit {
  personId: string;
  amountCents?: number;
}

export interface MappedTransaction {
  type: ExtractedTransaction['type'];
  txDate?: string;
  vendorOrSource?: string;
  amountCents?: number;
  categoryId?: string;
  payments: MappedPayment[];
  splits: MappedSplit[];
  items: NonNullable<ExtractedTransaction['items']>;
  fromPersonId?: string;
  fromPaymentMethodId?: string;
  toPersonId?: string;
  toPaymentMethodId?: string;
  receivedInMethodId?: string;
  explanationNote?: string;
  pageNumber?: number;
  /** True when an unknown/ambiguous person, payment method, or last-4-only value requires Check 6. */
  triggersCheck6: boolean;
  /** Human-readable notes for blanked/unmatched fields (including optional category). */
  unmatchedNotes: string[];
}

const LAST4_ONLY_RE = /^(?:[•*xX\s-]*)\d{4}$/;

function norm(value: string): string {
  return value.trim().toLowerCase();
}

function normHandle(value: string): string {
  return value.trim().replace(/^@+/, '').toLowerCase();
}

export function isLast4Only(value: string): boolean {
  return LAST4_ONLY_RE.test(value.trim());
}

export function matchPersonId(
  rawName: string | undefined,
  people: Person[]
): { id?: string; reason?: string } {
  if (!rawName?.trim()) return {};
  const target = norm(rawName);
  const targetHandle = normHandle(rawName);
  const active = people.filter((p) => p.isActive);

  const matches = active.filter((p) => {
    if (norm(p.name) === target) return true;
    if (p.handle && (norm(p.handle) === target || normHandle(p.handle) === targetHandle)) return true;
    return p.aliases.some((a) => norm(a) === target);
  });

  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length > 1) {
    return { reason: `Ambiguous person "${rawName.trim()}".` };
  }
  return { reason: `Unknown person "${rawName.trim()}".` };
}

export function matchPaymentMethodId(
  rawMethod: string | undefined,
  methods: PaymentMethod[],
  ownerPersonId?: string
): { id?: string; reason?: string } {
  if (!rawMethod?.trim()) return {};
  if (isLast4Only(rawMethod)) {
    return { reason: `Last-4 digits alone ("${rawMethod.trim()}") cannot identify a payment method.` };
  }

  const target = norm(rawMethod);
  const pool = methods.filter(
    (m) => m.isActive && (ownerPersonId ? m.ownerPersonId === ownerPersonId : true)
  );

  const matches = pool.filter(
    (m) => norm(m.name) === target || m.aliases.some((a) => norm(a) === target)
  );

  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length > 1) {
    return { reason: `Ambiguous payment method "${rawMethod.trim()}".` };
  }
  return { reason: `Unknown payment method "${rawMethod.trim()}".` };
}

export function matchCategoryId(
  rawCategory: string | undefined,
  categories: Category[]
): { id?: string; note?: string } {
  if (!rawCategory?.trim()) return {};
  const target = norm(rawCategory);
  const found = categories.find((c) => c.isActive && norm(c.name) === target);
  if (found) return { id: found.id };
  return { note: `Unknown optional category "${rawCategory.trim()}" left blank.` };
}

/**
 * Deterministically maps plain names from ExtractedTransaction to hidden DB UUIDs
 * against the active Config allowlist. Never invents entities or triggers Check 6
 * for optional Category mismatches.
 */
export function mapExtractedTransactionToConfig(
  tx: ExtractedTransaction,
  allowlist: ConfigAllowlist
): MappedTransaction {
  const unmatchedNotes: string[] = [];
  let triggersCheck6 = false;

  const catRes = matchCategoryId(tx.categoryName, allowlist.categories);
  if (catRes.note) unmatchedNotes.push(catRes.note);

  const payments: MappedPayment[] = [];
  for (const p of tx.payments ?? []) {
    const personRes = matchPersonId(p.payerName, allowlist.people);
    if (personRes.reason) {
      triggersCheck6 = true;
      unmatchedNotes.push(personRes.reason);
    }

    const methodRes = matchPaymentMethodId(
      p.paymentMethodName,
      allowlist.paymentMethods,
      personRes.id
    );
    if (methodRes.reason) {
      triggersCheck6 = true;
      unmatchedNotes.push(methodRes.reason);
    }

    payments.push({
      ...(personRes.id ? { payerPersonId: personRes.id } : {}),
      ...(methodRes.id ? { paymentMethodId: methodRes.id } : {}),
      ...(p.amountCents !== undefined ? { amountCents: p.amountCents } : {}),
    });
  }

  const splits: MappedSplit[] = [];
  for (const s of tx.splitNames ?? []) {
    const personRes = matchPersonId(s.personName, allowlist.people);
    if (personRes.reason) {
      triggersCheck6 = true;
      unmatchedNotes.push(personRes.reason);
      continue;
    }
    if (personRes.id) {
      splits.push({
        personId: personRes.id,
        ...(s.amountCents !== undefined ? { amountCents: s.amountCents } : {}),
      });
    }
  }

  const fromPersonRes = matchPersonId(tx.fromName, allowlist.people);
  if (fromPersonRes.reason) {
    triggersCheck6 = true;
    unmatchedNotes.push(fromPersonRes.reason);
  }
  const fromMethodRes = matchPaymentMethodId(
    tx.fromPaymentMethodName,
    allowlist.paymentMethods,
    fromPersonRes.id
  );
  if (fromMethodRes.reason) {
    triggersCheck6 = true;
    unmatchedNotes.push(fromMethodRes.reason);
  }

  const toPersonRes = matchPersonId(tx.toName, allowlist.people);
  if (toPersonRes.reason) {
    triggersCheck6 = true;
    unmatchedNotes.push(toPersonRes.reason);
  }
  const toMethodRes = matchPaymentMethodId(
    tx.toPaymentMethodName,
    allowlist.paymentMethods,
    toPersonRes.id
  );
  if (toMethodRes.reason) {
    triggersCheck6 = true;
    unmatchedNotes.push(toMethodRes.reason);
  }

  const receivedInRes = matchPaymentMethodId(tx.receivedInMethodName, allowlist.paymentMethods);
  if (receivedInRes.reason) {
    triggersCheck6 = true;
    unmatchedNotes.push(receivedInRes.reason);
  }

  return {
    type: tx.type,
    ...(tx.txDate ? { txDate: tx.txDate } : {}),
    ...(tx.vendorOrSource ? { vendorOrSource: tx.vendorOrSource } : {}),
    ...(tx.amountCents !== undefined ? { amountCents: tx.amountCents } : {}),
    ...(catRes.id ? { categoryId: catRes.id } : {}),
    payments,
    splits,
    items: tx.items ?? [],
    ...(fromPersonRes.id ? { fromPersonId: fromPersonRes.id } : {}),
    ...(fromMethodRes.id ? { fromPaymentMethodId: fromMethodRes.id } : {}),
    ...(toPersonRes.id ? { toPersonId: toPersonRes.id } : {}),
    ...(toMethodRes.id ? { toPaymentMethodId: toMethodRes.id } : {}),
    ...(receivedInRes.id ? { receivedInMethodId: receivedInRes.id } : {}),
    ...(tx.explanationNote ? { explanationNote: tx.explanationNote } : {}),
    ...(tx.pageNumber !== undefined ? { pageNumber: tx.pageNumber } : {}),
    triggersCheck6,
    unmatchedNotes,
  };
}
