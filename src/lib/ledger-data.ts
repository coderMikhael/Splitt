import type { Category, PaymentMethod, Person } from '@/modules/config/types';

export type LedgerTxType = 'expense' | 'income' | 'transfer';

export type LedgerEntry = {
  id: string;
  type: LedgerTxType;
  vendor: string;
  amountCents: number;
  date: string; // YYYY-MM-DD
  categoryName: string;
  paymentMethodName: string;
  addedBy: string;
  payers: string[];
  splits: string[];
  recipientId?: string;
  fromId?: string;
  toId?: string;
  notes?: string;
  attachmentName?: string;
  reconciled?: boolean;
};

export function buildInitialEntries(
  actor: Person,
  appUsers: Person[],
  people: Person[],
  categories: Category[],
  paymentMethods: PaymentMethod[],
): LedgerEntry[] {
  const roster = appUsers.length > 0 ? appUsers : people.length > 0 ? people : [actor];
  const primary = roster.find((p) => p.id === actor.id) ?? actor;
  const secondary = roster.find((p) => p.id !== primary.id) ?? primary;
  const third = roster.find((p) => p.id !== primary.id && p.id !== secondary.id) ?? secondary;
  const fourth =
    roster.find((p) => p.id !== primary.id && p.id !== secondary.id && p.id !== third.id) ?? third;

  const catGroceries = categories[0]?.name ?? 'Groceries';
  const catDining = categories[1]?.name ?? 'Dining';
  const catTransport = categories[2]?.name ?? 'Transit';
  const catHome = categories[3]?.name ?? 'Home & Utilities';

  const pm1 = paymentMethods[0]?.name ?? 'Apple Pay';
  const pm2 = paymentMethods[1]?.name ?? 'Chase Sapphire';
  const pm3 = paymentMethods[2]?.name ?? 'Bank Transfer';

  const splitTwo = Array.from(new Set([primary.id, secondary.id]));
  const splitThree = Array.from(new Set([primary.id, secondary.id, third.id]));
  const splitFour = Array.from(new Set([primary.id, secondary.id, third.id, fourth.id]));
  const splitOthersOnly = Array.from(new Set([secondary.id, third.id]));

  return [
    {
      id: 'tx-tj-1213',
      type: 'expense',
      vendor: "Trader Joe's",
      amountCents: 8450,
      date: '2026-12-13',
      categoryName: catGroceries,
      paymentMethodName: pm1,
      addedBy: primary.id,
      payers: [primary.id],
      splits: splitThree,
      notes: 'Weekly produce, oat milk, and pantry restock',
      attachmentName: 'Receipt_TJ_1213.jpg',
    },
    {
      id: 'tx-pay-1213',
      type: 'income',
      vendor: 'Payroll Direct Deposit',
      amountCents: 245000,
      date: '2026-12-13',
      categoryName: 'Income',
      paymentMethodName: pm3,
      addedBy: primary.id,
      payers: [],
      splits: [],
      recipientId: primary.id,
      notes: 'Biweekly direct deposit settlement',
    },
    {
      id: 'tx-coffee-1212',
      type: 'expense',
      vendor: 'Blue Bottle Coffee',
      amountCents: 1850,
      date: '2026-12-12',
      categoryName: catDining,
      paymentMethodName: pm2,
      addedBy: secondary.id,
      payers: [secondary.id],
      splits: splitTwo,
      notes: 'Morning cortado + Almond croissant',
      attachmentName: 'Receipt_BlueBottle.png',
    },
    {
      id: 'tx-transfer-1212',
      type: 'transfer',
      vendor: `Settle Up -> ${secondary.name}`,
      amountCents: 4200,
      date: '2026-12-12',
      categoryName: 'Transfer',
      paymentMethodName: pm3,
      addedBy: primary.id,
      payers: [],
      splits: [],
      fromId: primary.id,
      toId: secondary.id,
      notes: 'Dinner split reimbursement',
    },
    {
      id: 'tx-hidden-1211',
      type: 'expense',
      vendor: 'Uber Airport',
      amountCents: 6400,
      date: '2026-12-11',
      categoryName: catTransport,
      paymentMethodName: pm2,
      addedBy: secondary.id,
      payers: [secondary.id],
      splits: splitOthersOnly,
      notes: 'Ride share between other household members',
      attachmentName: 'Uber_Trip_1211.pdf',
    },
    {
      id: 'tx-wf-1210',
      type: 'expense',
      vendor: 'Whole Foods Market',
      amountCents: 12640,
      date: '2026-12-10',
      categoryName: catHome,
      paymentMethodName: pm1,
      addedBy: primary.id,
      payers: [primary.id],
      splits: splitFour,
      notes: 'Household staples and dinner hosting',
      attachmentName: 'Receipt_WF_1210.jpg',
    },
  ];
}

export function canViewLedgerItem(item: LedgerEntry, actorId: string): boolean {
  if (item.type === 'expense') {
    return item.payers.includes(actorId) || item.splits.includes(actorId);
  }
  if (item.type === 'income') {
    return item.recipientId === actorId || item.addedBy === actorId;
  }
  return item.fromId === actorId || item.toId === actorId || item.addedBy === actorId;
}
