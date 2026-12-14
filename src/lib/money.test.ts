import { describe, expect, it } from 'vitest';
import { allocateEqualCents, redistributeSplits, validateTotalsCheck5 } from './money';

const order = ['KP', 'Hali', 'Disha', 'Vats', 'Amal'];

describe('money.ts integer-cent math', () => {
  it('allocates $10.00 / 3 and -$10.00 / 3 with Config-order remainder tie-breaker', () => {
    const pos = allocateEqualCents(1000, ['Disha', 'KP', 'Hali'], order);
    expect(pos.map((s) => [s.personId, s.amountCents])).toEqual([
      ['KP', 334],
      ['Hali', 333],
      ['Disha', 333],
    ]);

    const neg = allocateEqualCents(-1000, ['Disha', 'KP', 'Hali'], order);
    expect(neg.map((s) => [s.personId, s.amountCents])).toEqual([
      ['KP', -334],
      ['Hali', -333],
      ['Disha', -333],
    ]);
  });

  it('redistributes custom overrides and flags Check 5 on sign flip', () => {
    const res = redistributeSplits(
      1000,
      [
        { personId: 'KP', amountCents: 600, isCustomOverride: true },
        { personId: 'Hali', amountCents: 0, isCustomOverride: false },
        { personId: 'Disha', amountCents: 0, isCustomOverride: false },
      ],
      order
    );
    expect(res.mismatch).toBe(false);
    expect(res.splits.map((s) => s.amountCents)).toEqual([600, 200, 200]);

    const overflow = redistributeSplits(
      1000,
      [
        { personId: 'KP', amountCents: 1200, isCustomOverride: true },
        { personId: 'Hali', amountCents: 0, isCustomOverride: false },
      ],
      order
    );
    expect(overflow.mismatch).toBe(true);
    expect(overflow.splits.map((s) => s.amountCents)).toEqual([1200, -200]);
  });

  it('allows informational item sum difference ($47 items / $50 total) without triggering Check 5', () => {
    const res = validateTotalsCheck5({
      type: 'Expense',
      amountCents: 5000,
      payments: [{ payerPersonId: 'KP', paymentMethodId: 'pm-1', amountCents: 5000 }],
      splits: [
        { personId: 'KP', amountCents: 2500 },
        { personId: 'Hali', amountCents: 2500 },
      ],
      items: [{ description: 'Groceries', amountCents: 4700 }],
    });
    expect(res.check5).toBe(false);
    expect(res.itemSumWarning).toContain('$47.00');
  });
});
