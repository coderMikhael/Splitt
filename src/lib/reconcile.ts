import type { LedgerEntry, LedgerTxType } from '@/lib/ledger-data';
import type { IntakeDraft } from '@/modules/intake/service';

export type ReconcileStatus = 'matched' | 'ambiguous' | 'unmatched';

export type ReconcileRow = {
  rowId: string;
  draft: IntakeDraft;
  date: string;
  vendor: string;
  amountCents: number;
  type: LedgerTxType;
  methodName: string;
  status: ReconcileStatus;
  matchedEntryId?: string;
  matchedVendor?: string;
  candidateEntryIds: string[];
  dayDiff?: number;
  selected: boolean;
};

export type ReconcileResult = {
  rows: ReconcileRow[];
  matchedCount: number;
  ambiguousCount: number;
  unmatchedCount: number;
  matchedLedgerIds: string[];
};

function parseUtcDayMs(value?: string): number | null {
  if (!value) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (iso) {
    return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function normalizeDraftType(draft: IntakeDraft): LedgerTxType {
  if (draft.mapped.type === 'Income') return 'income';
  if (draft.mapped.type === 'Transfer') return 'transfer';
  return 'expense';
}

function extractDraftMethodName(draft: IntakeDraft, defaultMethodName?: string): string {
  const fromPayment = draft.labels.payments.find((p) => p.paymentMethodName)?.paymentMethodName;
  const fromTransfer = draft.labels.fromMethodName ?? draft.labels.toMethodName;
  const fromIncome = draft.labels.receivedInMethodName;
  return (fromPayment ?? fromIncome ?? fromTransfer ?? defaultMethodName ?? '').trim();
}

function norm(value?: string): string {
  return (value ?? '').trim().toLowerCase();
}

type Candidate = {
  entryIndex: number;
  entry: LedgerEntry;
  methodMatched: boolean;
  dayDiff: number;
};

export function reconcileStatementDrafts(
  drafts: IntakeDraft[],
  ledgerEntries: LedgerEntry[],
  options?: {
    defaultMethodName?: string;
    dateWindowDays?: number;
  },
): ReconcileResult {
  const dateWindowDays = Math.max(0, options?.dateWindowDays ?? 3);
  const defaultMethodName = options?.defaultMethodName?.trim() || undefined;

  const entryDays = ledgerEntries.map((e) => parseUtcDayMs(e.date));
  const usedEntries = new Set<number>();

  const pending = drafts.map((draft, index) => {
    const absAmount = Math.abs(draft.mapped.amountCents ?? 0);
    const type = normalizeDraftType(draft);
    const date = draft.mapped.txDate ?? '';
    const vendor = draft.mapped.vendorOrSource?.trim() || 'Statement transaction';
    const methodName = extractDraftMethodName(draft, defaultMethodName);
    const draftDayMs = parseUtcDayMs(date);

    return {
      index,
      rowId: `stmt-row-${index + 1}`,
      draft,
      absAmount,
      type,
      date,
      vendor,
      methodName,
      draftDayMs,
      resolved: false,
      status: 'unmatched' as ReconcileStatus,
      matchedEntryId: undefined as string | undefined,
      matchedVendor: undefined as string | undefined,
      candidateEntryIds: [] as string[],
      dayDiff: undefined as number | undefined,
    };
  });

  function collectUnusedCandidates(row: (typeof pending)[number]): Candidate[] {
    if (row.absAmount <= 0 || row.draftDayMs === null) return [];
    const targetMethod = norm(row.methodName);
    const matches: Candidate[] = [];

    for (let i = 0; i < ledgerEntries.length; i++) {
      if (usedEntries.has(i)) continue;
      const entry = ledgerEntries[i];
      if (entry.type !== row.type) continue;
      if (Math.abs(entry.amountCents) !== row.absAmount) continue;
      const eDay = entryDays[i];
      if (eDay === null) continue;
      const dayDiff = Math.round(Math.abs(row.draftDayMs - eDay) / 86_400_000);
      if (dayDiff > dateWindowDays) continue;

      const entryMethod = norm(entry.paymentMethodName);
      const methodMatched = Boolean(targetMethod && entryMethod && targetMethod === entryMethod);
      matches.push({ entryIndex: i, entry, methodMatched, dayDiff });
    }

    return matches;
  }

  // Deterministic priority passes: prefer method match first, then closest date (0..window).
  const tiers: Array<{ requireMethod: boolean; maxDiff: number }> = [];
  for (const requireMethod of [true, false]) {
    for (let d = 0; d <= dateWindowDays; d++) {
      tiers.push({ requireMethod, maxDiff: d });
    }
  }

  for (const tier of tiers) {
    for (const row of pending) {
      if (row.resolved) continue;
      const candidates = collectUnusedCandidates(row);
      if (candidates.length === 0) continue;

      const tierHits = candidates.filter(
        (c) => (tier.requireMethod ? c.methodMatched : true) && c.dayDiff <= tier.maxDiff,
      );
      if (tierHits.length === 0) continue;

      if (tierHits.length === 1) {
        const win = tierHits[0];
        usedEntries.add(win.entryIndex);
        row.resolved = true;
        row.status = 'matched';
        row.matchedEntryId = win.entry.id;
        row.matchedVendor = win.entry.vendor;
        row.candidateEntryIds = [win.entry.id];
        row.dayDiff = win.dayDiff;
      } else {
        row.resolved = true;
        row.status = 'ambiguous';
        row.candidateEntryIds = tierHits.map((c) => c.entry.id);
        row.dayDiff = tierHits[0].dayDiff;
      }
    }
  }

  const rows: ReconcileRow[] = pending.map((r) => ({
    rowId: r.rowId,
    draft: r.draft,
    date: r.date,
    vendor: r.vendor,
    amountCents: r.absAmount,
    type: r.type,
    methodName: r.methodName,
    status: r.status,
    matchedEntryId: r.matchedEntryId,
    matchedVendor: r.matchedVendor,
    candidateEntryIds: r.candidateEntryIds,
    dayDiff: r.dayDiff,
    selected: r.status !== 'matched',
  }));

  const matchedLedgerIds = rows
    .filter((r) => r.status === 'matched' && r.matchedEntryId)
    .map((r) => r.matchedEntryId as string);

  return {
    rows,
    matchedCount: rows.filter((r) => r.status === 'matched').length,
    ambiguousCount: rows.filter((r) => r.status === 'ambiguous').length,
    unmatchedCount: rows.filter((r) => r.status !== 'matched').length,
    matchedLedgerIds,
  };
}
