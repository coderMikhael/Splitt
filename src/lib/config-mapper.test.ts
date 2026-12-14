import { describe, expect, it } from 'vitest';
import type { Category, PaymentMethod, Person } from '@/modules/config/types';
import { mapExtractedTransactionToConfig, type ConfigAllowlist } from './config-mapper';

const now = '2026-01-01T00:00:00.000Z';

const allowlist: ConfigAllowlist = {
  people: [
    {
      id: 'person-kp',
      name: 'KP',
      handle: '@KP',
      aliases: ['Khilan'],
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
      id: 'person-inactive',
      name: 'Old Friend',
      handle: '@Old',
      aliases: [],
      hasAccount: false,
      role: 'user',
      displayOrder: 3,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    },
  ] satisfies Person[],
  categories: [
    { id: 'cat-groceries', name: 'Groceries', isActive: true, createdAt: now, updatedAt: now },
  ] satisfies Category[],
  paymentMethods: [
    {
      id: 'pm-sapphire',
      ownerPersonId: 'person-kp',
      financialAccountId: 'acc-chase',
      name: 'Chase Sapphire',
      aliases: ['Sapphire'],
      last4: '4242',
      replacedFromId: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ] satisfies PaymentMethod[],
};

describe('mapExtractedTransactionToConfig', () => {
  it('maps valid case-insensitive names/aliases/handles to hidden DB UUIDs without Check 6', () => {
    const mapped = mapExtractedTransactionToConfig(
      {
        type: 'Expense',
        txDate: '2026-03-05',
        vendorOrSource: 'Costco',
        amountCents: 5000,
        categoryName: 'groceries',
        payments: [{ payerName: 'khilan', paymentMethodName: 'sapphire', amountCents: 5000 }],
        splitNames: [{ personName: '@KP' }, { personName: 'hali' }],
      },
      allowlist
    );

    expect(mapped.triggersCheck6).toBe(false);
    expect(mapped.categoryId).toBe('cat-groceries');
    expect(mapped.payments[0]).toEqual({
      payerPersonId: 'person-kp',
      paymentMethodId: 'pm-sapphire',
      amountCents: 5000,
    });
    expect(mapped.splits).toEqual([{ personId: 'person-kp' }, { personId: 'person-hali' }]);
  });

  it('rejects prompt-injected / unknown people and last-4-only payment methods with Check 6', () => {
    const mapped = mapExtractedTransactionToConfig(
      {
        type: 'Expense',
        amountCents: 2500,
        payments: [{ payerName: 'Injected Hacker', paymentMethodName: '•••• 4242', amountCents: 2500 }],
        splitNames: [{ personName: 'Old Friend' }], // inactive
      },
      allowlist
    );

    expect(mapped.triggersCheck6).toBe(true);
    expect(mapped.payments[0]?.payerPersonId).toBeUndefined();
    expect(mapped.payments[0]?.paymentMethodId).toBeUndefined();
    expect(mapped.splits).toEqual([]);
  });

  it('leaves unknown optional Category blank without triggering Check 6', () => {
    const mapped = mapExtractedTransactionToConfig(
      {
        type: 'Expense',
        amountCents: 1200,
        categoryName: 'NonExistentCategory',
        payments: [{ payerName: 'KP', paymentMethodName: 'Chase Sapphire', amountCents: 1200 }],
        splitNames: [{ personName: 'KP' }],
      },
      allowlist
    );

    expect(mapped.triggersCheck6).toBe(false);
    expect(mapped.categoryId).toBeUndefined();
    expect(mapped.unmatchedNotes.some((n) => n.includes('NonExistentCategory'))).toBe(true);
  });
});
