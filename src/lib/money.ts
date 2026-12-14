export interface SplitShare {
  personId: string;
  amountCents: number;
  isCustomOverride?: boolean;
}

export interface PaymentAllocation {
  payerPersonId?: string;
  paymentMethodId?: string;
  amountCents: number;
}

export interface LineItem {
  description: string;
  amountCents: number;
  itemSplits?: { personId: string; amountCents: number }[];
}

/**
 * Exact whole-cent equal allocation with deterministic remainder-cent tie-breaker
 * in Config participant display_order, preserving transaction sign (refunds <= 0).
 */
export function allocateEqualCents(
  totalCents: number,
  participantIds: string[],
  configOrderIds: string[]
): SplitShare[] {
  if (participantIds.length === 0) return [];
  const orderRank = new Map(configOrderIds.map((id, idx) => [id, idx]));
  const ordered = [...participantIds].sort(
    (a, b) => (orderRank.get(a) ?? Number.MAX_SAFE_INTEGER) - (orderRank.get(b) ?? Number.MAX_SAFE_INTEGER)
  );

  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(totalCents);
  const count = ordered.length;
  const base = Math.floor(absTotal / count);
  const remainder = absTotal % count;

  return ordered.map((personId, idx) => ({
    personId,
    amountCents: sign * (base + (idx < remainder ? 1 : 0)),
    isCustomOverride: false,
  }));
}

/**
 * Redistributes remaining balance equally across uncustomized participants.
 * Preserves entered values and flags sameSignValid = false / mismatch = true (Check 5)
 * if all participants are customized with sum != total or any share flips sign.
 */
export function redistributeSplits(
  totalCents: number,
  splits: SplitShare[],
  configOrderIds: string[]
): { splits: SplitShare[]; mismatch: boolean } {
  if (splits.length === 0) return { splits: [], mismatch: totalCents !== 0 };

  const custom = splits.filter((s) => s.isCustomOverride);
  const uncustom = splits.filter((s) => !s.isCustomOverride);
  const customSum = custom.reduce((acc, s) => acc + s.amountCents, 0);

  let next: SplitShare[];
  if (uncustom.length === 0) {
    next = splits.map((s) => ({ ...s }));
  } else {
    const remaining = totalCents - customSum;
    const allocated = allocateEqualCents(
      remaining,
      uncustom.map((u) => u.personId),
      configOrderIds
    );
    const allocMap = new Map(allocated.map((a) => [a.personId, a.amountCents]));
    next = splits.map((s) =>
      s.isCustomOverride
        ? { ...s }
        : { ...s, amountCents: allocMap.get(s.personId) ?? 0, isCustomOverride: false }
    );
  }

  const sum = next.reduce((acc, s) => acc + s.amountCents, 0);
  const signOk = next.every((s) =>
    totalCents >= 0 ? s.amountCents >= 0 : s.amountCents <= 0
  );
  return { splits: next, mismatch: sum !== totalCents || !signOk };
}

/**
 * Validates Check 5 totals invariant and informational item-sum warning.
 */
export function validateTotalsCheck5(params: {
  type: 'Expense' | 'Income' | 'Transfer' | null;
  amountCents?: number;
  payments?: PaymentAllocation[];
  splits?: SplitShare[];
  items?: LineItem[];
}): { check5: boolean; itemSumWarning: string | null } {
  const { type, amountCents, payments = [], splits = [], items = [] } = params;
  if (type !== 'Expense' || amountCents === undefined) {
    return { check5: false, itemSumWarning: null };
  }

  const paymentSum = payments.reduce((acc, p) => acc + p.amountCents, 0);
  const splitSum = splits.reduce((acc, s) => acc + s.amountCents, 0);
  const signOk = splits.every((s) =>
    amountCents >= 0 ? s.amountCents >= 0 : s.amountCents <= 0
  );

  let check5 = paymentSum !== amountCents || splitSum !== amountCents || !signOk;

  const hasItemSplits = items.some((it) => (it.itemSplits?.length ?? 0) > 0);
  if (hasItemSplits) {
    const itemSplitTotals = new Map<string, number>();
    for (const it of items) {
      for (const s of it.itemSplits ?? []) {
        itemSplitTotals.set(s.personId, (itemSplitTotals.get(s.personId) ?? 0) + s.amountCents);
      }
    }
    const parentTotals = new Map(splits.map((s) => [s.personId, s.amountCents]));
    for (const [pid, amt] of itemSplitTotals) {
      if ((parentTotals.get(pid) ?? 0) !== amt) check5 = true;
    }
    for (const [pid, amt] of parentTotals) {
      if ((itemSplitTotals.get(pid) ?? 0) !== amt) check5 = true;
    }
  }

  let itemSumWarning: string | null = null;
  if (items.length > 0 && !hasItemSplits) {
    const itemSum = items.reduce((acc, it) => acc + it.amountCents, 0);
    if (itemSum !== amountCents) {
      const diff = amountCents - itemSum;
      itemSumWarning = `Items total $${(itemSum / 100).toFixed(2)} vs receipt $${(amountCents / 100).toFixed(2)} (diff $${(diff / 100).toFixed(2)} — e.g. tax/tip).`;
    }
  }

  return { check5, itemSumWarning };
}
