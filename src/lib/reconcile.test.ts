import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from '@/lib/ledger-data';
import { reconcileStatementDrafts } from '@/lib/reconcile';
import type { IntakeDraft } from '@/modules/intake/service';

function makeDraft(overrides: {
  vendor: string;
  amountCents: number;
  txDate: string;
  type?: 'Expense' | 'Income' | 'Transfer';
  paymentMethodName?: string;
}): IntakeDraft {
  return {
    holdChecks: [],
    mapped: {
      type: overrides.type ?? 'Expense',
      txDate: overrides.txDate,
      vendorOrSource: overrides.vendor,
      amountCents: overrides.amountCents,
      payments: overrides.paymentMethodName
        ? [{ paymentMethodId: 'pm-test', amountCents: Math.abs(overrides.amountCents) }]
        : [],
      splits: [],
      items: [],
      triggersCheck6: false,
      unmatchedNotes: [],
    },
    labels: {
      payments: overrides.paymentMethodName
        ? [{ paymentMethodName: overrides.paymentMethodName, amountCents: Math.abs(overrides.amountCents) }]
        : [],
      splitNames: [],
    },
  };
}

function makeLedgerEntry(overrides: {
  id: string;
  vendor: string;
  amountCents: number;
  date: string;
  type?: 'expense' | 'income' | 'transfer';
  paymentMethodName?: string;
}): LedgerEntry {
  return {
    id: overrides.id,
    type: overrides.type ?? 'expense',
    vendor: overrides.vendor,
    amountCents: overrides.amountCents,
    date: overrides.date,
    categoryName: 'Groceries',
    paymentMethodName: overrides.paymentMethodName ?? 'Apple Pay',
    addedBy: 'kp',
    payers: ['kp'],
    splits: ['kp'],
  };
}

describe('reconcileStatementDrafts', () => {
  it('matches an exact amount, type, and date entry', () => {
    const ledger = [makeLedgerEntry({ id: 'l1', vendor: "Trader Joe's", amountCents: 8450, date: '2026-12-13' })];
    const drafts = [makeDraft({ vendor: 'TRADER JOES #102', amountCents: 8450, txDate: '2026-12-13' })];

    const res = reconcileStatementDrafts(drafts, ledger);

    expect(res.matchedCount).toBe(1);
    expect(res.unmatchedCount).toBe(0);
    expect(res.rows[0].status).toBe('matched');
    expect(res.rows[0].matchedEntryId).toBe('l1');
    expect(res.rows[0].selected).toBe(false);
  });

  it('matches within +-3 days window and leaves >3 days unmatched', () => {
    const ledger = [makeLedgerEntry({ id: 'l1', vendor: 'Whole Foods', amountCents: 12640, date: '2026-12-10' })];
    const drafts = [
      makeDraft({ vendor: 'WHOLEFDS MKT', amountCents: 12640, txDate: '2026-12-13' }), // +3 days -> match
      makeDraft({ vendor: 'TOO LATE CORP', amountCents: 5000, txDate: '2026-12-15' }),
    ];

    const res = reconcileStatementDrafts(drafts, [
      ...ledger,
      makeLedgerEntry({ id: 'l2', vendor: 'Too Late Corp', amountCents: 5000, date: '2026-12-10' }), // +5 days -> unmatched
    ]);

    expect(res.rows[0].status).toBe('matched');
    expect(res.rows[0].dayDiff).toBe(3);
    expect(res.rows[1].status).toBe('unmatched');
    expect(res.rows[1].selected).toBe(true);
  });

  it('prevents double-matching via greedy 1-to-1 matching on duplicate charges', () => {
    const ledger = [makeLedgerEntry({ id: 'l1', vendor: 'Blue Bottle', amountCents: 650, date: '2026-12-12' })];
    const drafts = [
      makeDraft({ vendor: 'BLUE BOTTLE #1', amountCents: 650, txDate: '2026-12-12' }),
      makeDraft({ vendor: 'BLUE BOTTLE #2', amountCents: 650, txDate: '2026-12-12' }),
    ];

    const res = reconcileStatementDrafts(drafts, ledger);

    expect(res.matchedCount).toBe(1);
    expect(res.unmatchedCount).toBe(1);
    expect(res.rows[0].status).toBe('matched');
    expect(res.rows[1].status).toBe('unmatched');
  });

  it('flags ambiguous multi-match candidates instead of guessing', () => {
    const ledger = [
      makeLedgerEntry({ id: 'l1', vendor: 'Coffee A', amountCents: 1200, date: '2026-12-12', paymentMethodName: 'Chase Sapphire' }),
      makeLedgerEntry({ id: 'l2', vendor: 'Coffee B', amountCents: 1200, date: '2026-12-12', paymentMethodName: 'Chase Sapphire' }),
    ];
    const drafts = [
      makeDraft({ vendor: 'SQUARE *COFFEE', amountCents: 1200, txDate: '2026-12-12', paymentMethodName: 'Chase Sapphire' }),
    ];

    const res = reconcileStatementDrafts(drafts, ledger);

    expect(res.ambiguousCount).toBe(1);
    expect(res.unmatchedCount).toBe(1);
    expect(res.rows[0].status).toBe('ambiguous');
    expect(res.rows[0].candidateEntryIds).toEqual(['l1', 'l2']);
    expect(res.rows[0].selected).toBe(true);
  });

  it('matches negative CSV debit amounts via Math.abs and prefers matching method', () => {
    const ledger = [
      makeLedgerEntry({ id: 'wrong-card', vendor: 'Uber', amountCents: 2400, date: '2026-12-11', paymentMethodName: 'Cash' }),
      makeLedgerEntry({ id: 'right-card', vendor: 'Uber', amountCents: 2400, date: '2026-12-12', paymentMethodName: 'Chase Sapphire' }),
    ];
    const drafts = [
      makeDraft({ vendor: 'UBER *TRIP', amountCents: -2400, txDate: '2026-12-11' }),
    ];

    const res = reconcileStatementDrafts(drafts, ledger, { defaultMethodName: 'Chase Sapphire' });

    expect(res.matchedCount).toBe(1);
    expect(res.rows[0].matchedEntryId).toBe('right-card');
    expect(res.rows[0].amountCents).toBe(2400);
  });
});
