'use client';

import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  Check,
  FileSpreadsheet,
  Inbox,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildInitialEntries,
  canViewLedgerItem,
  type LedgerTxType,
} from '@/lib/ledger-data';
import { reconcileStatementDrafts, type ReconcileResult } from '@/lib/reconcile';
import type { Category, PaymentMethod, Person } from '@/modules/config/types';
import type { HoldCheckCode, IntakeDraft, IntakeResult } from '@/modules/intake/service';

type AddViewProps = {
  actor: Person;
  appUsers: Person[];
  people: Person[];
  categories: Category[];
  paymentMethods: PaymentMethod[];
  configSummary: {
    peopleCount: number;
    categoryCount: number;
    methodCount: number;
    configHash: string;
  };
};

type InboxBadgeCode = HoldCheckCode | 3;

type InboxItem = {
  id: string;
  vendor: string;
  amountCents: number;
  type: LedgerTxType;
  date: string;
  addedDate: string;
  categoryName: string;
  paymentMethodName: string;
  splitNames: string[];
  holdCodes: InboxBadgeCode[];
  notes?: string;
  origin: 'AI' | 'CSV' | 'Statement' | 'Manual';
  reconcileCandidateCount?: number;
};

type InboxFilter = 'all' | 'unmatched' | 'confirm' | 'incomplete' | 'nosplit';
type ReconcileFilter = 'all' | 'unmatched' | 'matched';

function fmtCents(cents: number, signedPrefix?: '+' | '-'): string {
  const absDollars = (Math.abs(cents) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${signedPrefix ?? ''}$${absDollars}`;
}

function formatDayHeading(isoDate: string): string {
  if (isoDate === '2026-12-13') return 'Today · Dec 13';
  if (isoDate === '2026-12-12') return 'Yesterday · Dec 12';
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function badgeLabelForCode(code: InboxBadgeCode): string {
  if (code === 3) return 'Unmatched';
  if (code === 0) return 'Needs confirm';
  if (code === 1) return 'Incomplete';
  if (code === 2) return 'No split';
  if (code === 6) return 'Unknown config';
  return 'Needs review';
}

function isBlockingCode(code: InboxBadgeCode): boolean {
  // Vendor/amount completeness is checked directly; 6 & 8 require valid category selection.
  return code === 6 || code === 8;
}

function primaryInboxLabel(item: InboxItem): string {
  if (item.holdCodes.includes(3)) return 'Unmatched';
  if (item.holdCodes.includes(1)) return 'Incomplete';
  if (item.holdCodes.includes(2) || (item.type === 'expense' && item.splitNames.length === 0)) {
    return 'No split';
  }
  if (item.holdCodes.includes(6)) return 'Unknown config';
  if (item.holdCodes.includes(8)) return 'Needs review';
  return 'Needs confirm';
}

function draftToInboxItem(
  draft: IntakeDraft,
  index: number,
  options: {
    origin: InboxItem['origin'];
    extraHoldCode?: InboxBadgeCode;
    fallbackMethodName?: string;
    reconcileCandidateCount?: number;
  },
): InboxItem {
  const type: LedgerTxType =
    draft.mapped.type === 'Income'
      ? 'income'
      : draft.mapped.type === 'Transfer'
        ? 'transfer'
        : 'expense';

  const holdSet = new Set<InboxBadgeCode>(draft.holdChecks);
  if (options.extraHoldCode !== undefined) {
    holdSet.add(options.extraHoldCode);
  }
  if (!holdSet.has(3) && holdSet.size === 0) {
    holdSet.add(0);
  }

  const paymentMethod =
    draft.labels.payments.find((p) => p.paymentMethodName)?.paymentMethodName ??
    draft.labels.receivedInMethodName ??
    draft.labels.fromMethodName ??
    options.fallbackMethodName ??
    'Unspecified';

  return {
    id: `inb-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    vendor: draft.mapped.vendorOrSource?.trim() || 'Untitled transaction',
    amountCents: Math.abs(draft.mapped.amountCents ?? 0),
    type,
    date: draft.mapped.txDate || '2026-12-13',
    addedDate: '2026-12-13',
    categoryName: draft.labels.categoryName || 'Uncategorized',
    paymentMethodName: paymentMethod,
    splitNames: draft.labels.splitNames.map((s) => s.personName),
    holdCodes: Array.from(holdSet),
    notes: draft.mapped.unmatchedNotes.join('; ') || undefined,
    origin: options.origin,
    reconcileCandidateCount: options.reconcileCandidateCount,
  };
}

function buildSeedInbox(
  actor: Person,
  categories: Category[],
  paymentMethods: PaymentMethod[],
): InboxItem[] {
  const cat1 = categories[1]?.name ?? 'Dining';
  const cat2 = categories[2]?.name ?? 'Transit';
  const pm1 = paymentMethods[0]?.name ?? 'Apple Pay';
  const pm2 = paymentMethods[1]?.name ?? 'Chase Sapphire';

  return [
    {
      id: 'inb-seed-1',
      vendor: 'Tartine Bakery',
      amountCents: 2840,
      type: 'expense',
      date: '2026-12-13',
      addedDate: '2026-12-13',
      categoryName: cat1,
      paymentMethodName: pm1,
      splitNames: [actor.name],
      holdCodes: [0],
      origin: 'AI',
      notes: 'Morning pastries with coffee',
    },
    {
      id: 'inb-seed-2',
      vendor: 'Lyft Commute',
      amountCents: 0,
      type: 'expense',
      date: '2026-12-12',
      addedDate: '2026-12-12',
      categoryName: cat2,
      paymentMethodName: pm2,
      splitNames: [actor.name],
      holdCodes: [1],
      origin: 'AI',
      notes: 'Amount missing from receipt capture',
    },
    {
      id: 'inb-seed-3',
      vendor: 'Corner Hardware',
      amountCents: 3420,
      type: 'expense',
      date: '2026-12-12',
      addedDate: '2026-12-12',
      categoryName: categories[3]?.name ?? 'Home & Utilities',
      paymentMethodName: pm1,
      splitNames: [],
      holdCodes: [2],
      origin: 'Manual',
      notes: 'Missing household split selection',
    },
  ];
}

export function AddView({
  actor,
  appUsers,
  people,
  categories,
  paymentMethods,
  configSummary,
}: AddViewProps) {
  const ledgerSnapshot = useMemo(
    () =>
      buildInitialEntries(actor, appUsers, people, categories, paymentMethods).filter((e) =>
        canViewLedgerItem(e, actor.id),
      ),
    [actor, appUsers, people, categories, paymentMethods],
  );

  // Composer state
  const [quickText, setQuickText] = useState('');
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [composerNotice, setComposerNotice] = useState<string | null>(null);

  // Inbox queue + confirmed session state
  const [inboxItems, setInboxItems] = useState<InboxItem[]>(() =>
    buildSeedInbox(actor, categories, paymentMethods),
  );
  const [confirmedCount, setConfirmedCount] = useState(0);
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');

  // Review modal state
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [editVendor, setEditVendor] = useState('');
  const [editAmountDollars, setEditAmountDollars] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editMethod, setEditMethod] = useState('');
  const [editType, setEditType] = useState<LedgerTxType>('expense');
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Ephemeral statement reconciliation modal state (zero persistence)
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileMethod, setReconcileMethod] = useState(
    () => paymentMethods[0]?.name ?? 'Apple Pay',
  );
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);
  const [reconcileFileName, setReconcileFileName] = useState<string | null>(null);
  const [reconcileFilter, setReconcileFilter] = useState<ReconcileFilter>('all');
  const [reconcileResult, setReconcileResult] = useState<ReconcileResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleInbox = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    return inboxItems.filter((item) => {
      if (inboxFilter === 'unmatched' && !item.holdCodes.includes(3)) return false;
      if (inboxFilter === 'confirm' && (!item.holdCodes.includes(0) || item.holdCodes.includes(3))) {
        return false;
      }
      if (inboxFilter === 'incomplete' && !item.holdCodes.includes(1) && item.amountCents > 0) {
        return false;
      }
      if (
        inboxFilter === 'nosplit' &&
        !item.holdCodes.includes(2) &&
        !(item.type === 'expense' && item.splitNames.length === 0)
      ) {
        return false;
      }
      if (q) {
        const hay =
          `${item.vendor} ${item.categoryName} ${item.paymentMethodName} ${item.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inboxItems, inboxFilter, inboxSearch]);

  const groupedInbox = useMemo(() => {
    const byDate = new Map<string, InboxItem[]>();
    for (const item of visibleInbox) {
      const list = byDate.get(item.addedDate);
      if (list) list.push(item);
      else byDate.set(item.addedDate, [item]);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, items]) => ({ date, label: formatDayHeading(date), items }));
  }, [visibleInbox]);

  const reviewItem = useMemo(
    () => (reviewId ? inboxItems.find((i) => i.id === reviewId) ?? null : null),
    [inboxItems, reviewId],
  );

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed) {
      setComposerError('Describe an expense, income, or transfer to extract into Inbox.');
      return;
    }

    setComposerBusy(true);
    setComposerError(null);
    setComposerNotice(null);

    try {
      const res = await fetch('/api/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, inputOrigin: 'AI' }),
      });
      const data = (await res.json()) as IntakeResult;
      const drafts = Array.isArray(data.drafts) ? data.drafts : [];
      if (drafts.length === 0) {
        setComposerError(data.failureReason || 'Could not extract a transaction from that note.');
        return;
      }

      const queued = drafts.map((d, idx) =>
        draftToInboxItem(d, idx, {
          origin: data.inputOrigin,
          fallbackMethodName: paymentMethods[0]?.name,
        }),
      );
      setInboxItems((prev) => [...queued, ...prev]);
      setQuickText('');
      setComposerNotice(`Added ${queued.length} ${queued.length === 1 ? 'entry' : 'entries'} to Inbox`);
    } catch {
      setComposerError('Network error while contacting intake engine.');
    } finally {
      setComposerBusy(false);
    }
  }

  function openReview(item: InboxItem) {
    setReviewId(item.id);
    setEditVendor(item.vendor);
    setEditAmountDollars(item.amountCents > 0 ? (item.amountCents / 100).toFixed(2) : '');
    setEditDate(item.date);
    setEditCategory(item.categoryName);
    setEditMethod(item.paymentMethodName);
    setEditType(item.type);
    setReviewError(null);
  }

  function closeReview() {
    setReviewId(null);
    setReviewError(null);
  }

  function handleConfirmItem(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewItem) return;
    const vendorTrimmed = editVendor.trim();
    const dollars = Number.parseFloat(editAmountDollars);

    if (!vendorTrimmed) {
      setReviewError('Merchant or description is required before confirming.');
      return;
    }
    if (!Number.isFinite(dollars) || dollars <= 0) {
      setReviewError('Enter an amount greater than $0.00 before confirming.');
      return;
    }
    const blockingCodes = reviewItem.holdCodes.filter(isBlockingCode);
    if (blockingCodes.length > 0 && editCategory === 'Uncategorized') {
      setReviewError('Select a valid category before confirming.');
      return;
    }

    setInboxItems((prev) => prev.filter((item) => item.id !== reviewItem.id));
    setConfirmedCount((c) => c + 1);
    setComposerNotice(`Confirmed "${vendorTrimmed}" (${fmtCents(Math.round(dollars * 100))})`);
    closeReview();
  }

  function handleDiscardItem(id: string) {
    setInboxItems((prev) => prev.filter((item) => item.id !== id));
    closeReview();
  }

  function openReconcileModal() {
    setReconcileOpen(true);
    setReconcileError(null);
    setReconcileFilter('all');
    setReconcileResult(null);
    setReconcileFileName(null);
  }

  function closeReconcileModal() {
    setReconcileOpen(false);
    setReconcileBusy(false);
    setReconcileError(null);
    setReconcileResult(null);
    setReconcileFileName(null);
  }

  async function runEphemeralStatementIntake(file: File) {
    setReconcileBusy(true);
    setReconcileError(null);
    setReconcileFileName(file.name);

    try {
      const isCsv =
        file.name.toLowerCase().endsWith('.csv') || file.type.toLowerCase().includes('csv');
      const formData = new FormData();
      formData.append('inputOrigin', isCsv ? 'CSV' : 'AI');
      formData.append('text', `statement upload ${file.name}`);
      formData.append('file', file);

      const res = await fetch('/api/intake', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as IntakeResult;
      const drafts = Array.isArray(data.drafts) ? data.drafts : [];
      if (drafts.length === 0) {
        setReconcileError(
          data.failureReason || 'No statement rows could be extracted from that file.',
        );
        setReconcileResult(null);
        return;
      }

      const reconciled = reconcileStatementDrafts(drafts, ledgerSnapshot, {
        defaultMethodName: reconcileMethod,
        dateWindowDays: 3,
      });
      setReconcileResult(reconciled);
    } catch {
      setReconcileError('Unable to parse uploaded statement file.');
    } finally {
      setReconcileBusy(false);
    }
  }

  function handleStatementFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void runEphemeralStatementIntake(file);
  }

  function handleSampleStatement() {
    const catGroceries = categories[0]?.name ?? 'Groceries';
    const catDining = categories[1]?.name ?? 'Dining';
    const catTransport = categories[2]?.name ?? 'Transit';
    const catHome = categories[3]?.name ?? 'Home & Utilities';

    const csv = [
      'Date,Description,Amount,Category',
      `2026-12-13,Opening Balance,$1200.00,${catHome}`,
      `2026-12-13,TRADER JOES #102,$84.50,${catGroceries}`,
      `2026-12-10,WHOLEFDS MARKET,$126.40,${catHome}`,
      `2026-12-13,NETFLIX.COM,$22.99,${catHome}`,
      `2026-12-12,CHEVRON 0481,$48.10,${catTransport}`,
      `2026-12-11,SWEETGREEN #12,$19.45,${catDining}`,
      `2026-12-13,Closing Balance,$942.06,${catHome}`,
    ].join('\n');

    const sampleFile = new File([csv], 'sample-statement.csv', { type: 'text/csv' });
    void runEphemeralStatementIntake(sampleFile);
  }

  function toggleReconcileRow(rowId: string) {
    setReconcileResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rows: prev.rows.map((r) => (r.rowId === rowId ? { ...r, selected: !r.selected } : r)),
      };
    });
  }

  function handleCommitUnmatchedToInbox() {
    if (!reconcileResult) return;
    const selectedRows = reconcileResult.rows.filter((r) => r.status !== 'matched' && r.selected);
    if (selectedRows.length === 0) return;

    const addedItems = selectedRows.map((row, idx) =>
      draftToInboxItem(row.draft, idx, {
        origin: 'Statement',
        extraHoldCode: 3,
        fallbackMethodName: reconcileMethod,
        reconcileCandidateCount: row.candidateEntryIds.length,
      }),
    );

    setInboxItems((prev) => [...addedItems, ...prev]);
    setInboxFilter('unmatched');
    setComposerNotice(
      `Queued ${addedItems.length} unmatched statement ${addedItems.length === 1 ? 'item' : 'items'} in Inbox (statement discarded).`,
    );
    closeReconcileModal();
  }

  const selectedUnmatchedCount = reconcileResult
    ? reconcileResult.rows.filter((r) => r.status !== 'matched' && r.selected).length
    : 0;

  const filteredReconcileRows = useMemo(() => {
    if (!reconcileResult) return [];
    if (reconcileFilter === 'unmatched') {
      return reconcileResult.rows.filter((r) => r.status !== 'matched');
    }
    if (reconcileFilter === 'matched') {
      return reconcileResult.rows.filter((r) => r.status === 'matched');
    }
    return reconcileResult.rows;
  }, [reconcileFilter, reconcileResult]);

  const unmatchedInboxCount = inboxItems.filter((i) => i.holdCodes.includes(3)).length;

  return (
    <div className="space-y-5">
      {/* Quick Add Composer */}
      <section
        aria-label="Quick capture composer"
        className="rounded-[24px] border border-[#eaecf0] bg-white p-4 shadow-[0_6px_22px_rgba(13,15,20,0.04)]"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0d0f14] text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[16px] font-bold leading-tight text-[#0d0f14]">
                Quick Capture
              </h2>
              <p className="text-[12.5px] font-medium text-[#6c7385]">
                Extract into Inbox before confirming
              </p>
            </div>
          </div>
          <span className="hidden sm:inline-flex rounded-full bg-[#f3f4f6] px-2.5 py-1 text-[12px] font-semibold text-[#6c7385]">
            {configSummary.peopleCount} people · {configSummary.categoryCount} categories
          </span>
        </div>

        <form onSubmit={handleQuickAdd} className="space-y-3">
          <textarea
            rows={2}
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="e.g. Trader Joe's $84.50 on Apple Pay split between KP and Hali"
            aria-label="Quick transaction note"
            className="w-full rounded-2xl border border-[#eaecf0] bg-[#f9fafb] px-3.5 py-3 font-medium text-[#0d0f14] placeholder:text-[#848d9a] focus:border-[#0d0f14] focus:bg-white focus:outline-none"
          />

          {composerError ? (
            <p
              role="alert"
              className="rounded-xl bg-[#fef3f2] px-3 py-2 text-[13px] font-medium text-[#b42318]"
            >
              {composerError}
            </p>
          ) : null}

          {composerNotice ? (
            <p className="rounded-xl bg-[#ecfdf5] px-3 py-2 text-[13px] font-semibold text-[#166534]">
              {composerNotice}
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[#6c7385]">
              {confirmedCount > 0 ? `${confirmedCount} confirmed today` : 'Saved on confirm'}
            </span>
            <button
              type="submit"
              disabled={composerBusy}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0d0f14] px-4 py-2 text-[13.5px] font-semibold text-white transition-all hover:bg-[#22252e] active:scale-95 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              <span>{composerBusy ? 'Extracting...' : 'Add to Inbox'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Ephemeral Statement Reconciliation Strip */}
      <section
        aria-label="Statement reconciliation"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#eaecf0] bg-[#f8f9fb] px-4 py-3.5"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#0d0f14] ring-1 ring-[#eaecf0]">
            <FileSpreadsheet className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-[#0d0f14]">Reconcile statement</p>
            <p className="text-[12.5px] font-medium text-[#6c7385]">
              Upload CSV / PDF · not saved
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openReconcileModal}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#0d0f14] px-4 py-2 text-[13px] font-semibold text-white transition-all hover:bg-[#22252e] active:scale-95"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Reconcile statement</span>
        </button>
      </section>

      {/* Inbox Queue Header, Search & Filter Chips */}
      <section aria-label="Inbox queue" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-[20px] font-bold tracking-[-0.018em] text-[#0d0f14]">Inbox</h2>
            <span className="rounded-full bg-[#f3f4f6] px-2.5 py-0.5 text-[12.5px] font-semibold text-[#6c7385] tabular-nums">
              {visibleInbox.length}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-[#eaecf0] bg-[#f9fafb] px-3 py-1.5">
          <Search className="h-4 w-4 shrink-0 text-[#6c7385]" />
          <input
            type="search"
            value={inboxSearch}
            onChange={(e) => setInboxSearch(e.target.value)}
            placeholder="Search Inbox entries..."
            aria-label="Search Inbox"
            className="w-full bg-transparent py-1 font-medium text-[#0d0f14] placeholder:text-[#848d9a] focus:outline-none"
          />
          {inboxSearch ? (
            <button
              type="button"
              onClick={() => setInboxSearch('')}
              aria-label="Clear Inbox search"
              className="rounded-full p-1 text-[#6c7385] hover:bg-[#e5e7eb] hover:text-[#0d0f14]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `All (${inboxItems.length})`],
              ['unmatched', `Unmatched (${unmatchedInboxCount})`],
              ['confirm', 'Needs confirm'],
              ['incomplete', 'Incomplete'],
              ['nosplit', 'No split'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setInboxFilter(key)}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                inboxFilter === key
                  ? 'bg-[#0d0f14] text-white'
                  : 'bg-[#f3f4f6] text-[#4b5162] hover:bg-[#e5e7eb]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {groupedInbox.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-[#eaecf0] bg-[#f9fafb] p-8 text-center">
            <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#6c7385] ring-1 ring-[#eaecf0]">
              <Inbox className="h-5 w-5" />
            </div>
            <p className="text-[15.5px] font-semibold text-[#0d0f14]">Nothing here right now</p>
            <p className="mt-1 text-[13.5px] font-medium text-[#6c7385]">
              Add an entry above or upload a statement to review unmatched rows.
            </p>
          </div>
        ) : (
          <div className="space-y-5 pt-1">
            {groupedInbox.map((group) => (
              <div key={group.date}>
                <h3 className="mt-2 mb-1.5 text-[11.5px] font-bold uppercase tracking-[0.055em] text-[#6c7385]">
                  {group.label}
                </h3>

                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const isIncome = item.type === 'income';
                    const isUnmatched = item.holdCodes.includes(3);
                    const statusLabel = primaryInboxLabel(item);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openReview(item)}
                        className="flex w-full items-center gap-3.5 rounded-2xl px-2 py-3 text-left transition-all duration-150 hover:bg-[#f8f9fb] active:scale-[0.995]"
                      >
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                            isIncome
                              ? 'bg-[#ecfdf5] text-[#16a34a]'
                              : 'bg-[#f3f4f6] text-[#0d0f14]'
                          }`}
                        >
                          {item.type === 'income' ? (
                            <ArrowDownLeft className="h-5 w-5" />
                          ) : item.type === 'transfer' ? (
                            <ArrowLeftRight className="h-5 w-5" />
                          ) : (
                            <Receipt className="h-5 w-5" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-[15.5px] font-semibold leading-[1.28] text-[#0d0f14]">
                              {item.vendor}
                            </p>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                isUnmatched
                                  ? 'bg-[#fff7ed] text-[#c2410c] ring-1 ring-[#fed7aa]'
                                  : 'bg-[#f3f4f6] text-[#4b5162]'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[13px] font-medium text-[#6c7385]">
                            {item.date} · {item.categoryName} · {item.paymentMethodName}
                          </p>
                        </div>

                        <span
                          className={`shrink-0 text-[15.5px] font-semibold leading-[1.28] tabular-nums ${
                            isIncome ? 'text-[#16a34a]' : 'text-[#0d0f14]'
                          }`}
                        >
                          {item.amountCents > 0
                            ? fmtCents(item.amountCents, isIncome ? '+' : '-')
                            : '$—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Inbox Item Review Modal */}
      {reviewItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inbox-review-title"
          className="fixed inset-0 z-50 flex items-end justify-center md:items-center"
        >
          <button
            type="button"
            aria-label="Close review modal"
            onClick={closeReview}
            className="anim-backdrop fixed inset-0 bg-[#0d0f14]/55 backdrop-blur-[2px]"
          />

          <div className="anim-sheet relative z-10 w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] bg-white px-5 pt-4 pb-8 shadow-2xl">
            <div className="mb-3 flex justify-center md:hidden" aria-hidden="true">
              <div className="h-1 w-10 rounded-full bg-[#e2e5ea]" />
            </div>

            {/* Left-aligned header matching IMG_5610 */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                  <Receipt className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="inbox-review-title"
                    className="truncate text-[16.5px] font-semibold leading-[1.25] text-[#0d0f14]"
                  >
                    {reviewItem.vendor}
                  </h2>
                  <p className="mt-0.5 truncate text-[13px] font-medium text-[#6c7385]">
                    {reviewItem.categoryName} · {reviewItem.origin}
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close review"
                onClick={closeReview}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14] hover:bg-[#e5e7eb]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 text-left">
              <div className="text-[36px] font-bold leading-tight tracking-[-0.018em] text-[#0d0f14] tabular-nums">
                {reviewItem.amountCents > 0
                  ? fmtCents(reviewItem.amountCents, reviewItem.type === 'income' ? '+' : '-')
                  : '$0.00'}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {reviewItem.holdCodes.map((code) => (
                  <span
                    key={code}
                    className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                      code === 3
                        ? 'bg-[#fff7ed] text-[#c2410c] ring-1 ring-[#fed7aa]'
                        : 'bg-[#f3f4f6] text-[#4b5162]'
                    }`}
                  >
                    {badgeLabelForCode(code)}
                  </span>
                ))}
              </div>
            </div>

            <form onSubmit={handleConfirmItem} className="mt-6 space-y-3.5">
              <h3 className="text-[17px] font-bold text-[#0d0f14]">Review & confirm</h3>

              {reviewError ? (
                <p
                  role="alert"
                  className="rounded-xl bg-[#fef3f2] px-3 py-2 text-[13px] font-medium text-[#b42318]"
                >
                  {reviewError}
                </p>
              ) : null}

              <label className="block">
                <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                  Merchant / Description
                </span>
                <input
                  type="text"
                  value={editVendor}
                  onChange={(e) => setEditVendor(e.target.value)}
                  className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                    Amount ($)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={editAmountDollars}
                    onChange={(e) => setEditAmountDollars(e.target.value)}
                    className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14] tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                    Date
                  </span>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                    Category
                  </span>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.name}
                      </option>
                    ))}
                    <option value="Uncategorized">Uncategorized</option>
                  </select>
                </label>

                <label className="block">
                  <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                    Type
                  </span>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as LedgerTxType)}
                    className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="transfer">Transfer</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                  Payment Method
                </span>
                <input
                  type="text"
                  value={editMethod}
                  onChange={(e) => setEditMethod(e.target.value)}
                  className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                />
              </label>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => handleDiscardItem(reviewItem.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#eaecf0] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0d0f14] hover:bg-[#f9fafb]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Discard</span>
                </button>
                <button
                  type="submit"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0d0f14] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[#22252e]"
                >
                  <Check className="h-4 w-4" />
                  <span>Confirm</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Ephemeral Statement Reconciliation Modal */}
      {reconcileOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reconcile-modal-title"
          className="fixed inset-0 z-50 flex items-end justify-center md:items-center"
        >
          <button
            type="button"
            aria-label="Close statement reconciliation"
            onClick={closeReconcileModal}
            className="anim-backdrop fixed inset-0 bg-[#0d0f14]/55 backdrop-blur-[2px]"
          />

          <div className="anim-sheet relative z-10 w-full max-w-[560px] max-h-[90dvh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] bg-white px-5 pt-4 pb-8 shadow-2xl">
            <div className="mb-3 flex justify-center md:hidden" aria-hidden="true">
              <div className="h-1 w-10 rounded-full bg-[#e2e5ea]" />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                  <FileSpreadsheet className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="reconcile-modal-title"
                    className="text-[17px] font-bold leading-[1.25] text-[#0d0f14]"
                  >
                    Reconcile statement
                  </h2>
                  <p className="mt-0.5 text-[13px] font-medium text-[#6c7385]">
                    Compare rows against Ledger · file is not saved
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close reconciliation"
                onClick={closeReconcileModal}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14] hover:bg-[#e5e7eb]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <label className="block">
                <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">
                  Card / Payment Method
                </span>
                <select
                  value={reconcileMethod}
                  onChange={(e) => setReconcileMethod(e.target.value)}
                  className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                >
                  {paymentMethods.map((pm) => (
                    <option key={pm.id} value={pm.name}>
                      {pm.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rounded-2xl border border-dashed border-[#d0d5dd] bg-[#f8f9fb] p-4 text-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.pdf,.txt,text/csv,application/pdf"
                  onChange={handleStatementFileChange}
                  aria-label="Upload statement file"
                  className="hidden"
                />
                <p className="text-[14.5px] font-semibold text-[#0d0f14]">
                  {reconcileFileName ? reconcileFileName : 'Upload CSV or PDF statement'}
                </p>
                <p className="mt-0.5 text-[12.5px] font-medium text-[#6c7385]">
                  Matched against visible Ledger entries within ±3 days
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={reconcileBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#0d0f14] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{reconcileBusy ? 'Extracting...' : 'Choose file'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={reconcileBusy}
                    onClick={handleSampleStatement}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#eaecf0] bg-white px-4 py-2 text-[13px] font-semibold text-[#0d0f14] hover:bg-[#f3f4f6] disabled:opacity-60"
                  >
                    <span>Try sample statement</span>
                  </button>
                </div>
              </div>

              {reconcileError ? (
                <p
                  role="alert"
                  className="rounded-xl bg-[#fef3f2] px-3 py-2 text-[13px] font-medium text-[#b42318]"
                >
                  {reconcileError}
                </p>
              ) : null}

              {reconcileResult ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl border border-[#eaecf0] bg-[#ecfdf5] px-4 py-3">
                      <p className="text-[12px] font-semibold text-[#166534]">Matched</p>
                      <p className="text-[22px] font-bold text-[#16a34a] tabular-nums">
                        {reconcileResult.matchedCount}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-[#eaecf0] bg-[#fff7ed] px-4 py-3">
                      <p className="text-[12px] font-semibold text-[#9a3412]">Unmatched</p>
                      <p className="text-[22px] font-bold text-[#c2410c] tabular-nums">
                        {reconcileResult.unmatchedCount}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['all', `All (${reconcileResult.rows.length})`],
                        ['unmatched', `Unmatched (${reconcileResult.unmatchedCount})`],
                        ['matched', `Matched (${reconcileResult.matchedCount})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReconcileFilter(key)}
                        className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                          reconcileFilter === key
                            ? 'bg-[#0d0f14] text-white'
                            : 'bg-[#f3f4f6] text-[#4b5162] hover:bg-[#e5e7eb]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5 max-h-[280px] overflow-y-auto pr-1">
                    {filteredReconcileRows.map((row) => {
                      const isMatched = row.status === 'matched';
                      const subtitle = isMatched
                        ? `${row.date} · Matched: ${row.matchedVendor}`
                        : row.status === 'ambiguous'
                          ? `${row.date} · Multiple Ledger matches`
                          : `${row.date} · Not in Ledger`;

                      return (
                        <label
                          key={row.rowId}
                          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 ${
                            isMatched
                              ? 'border-[#eaecf0] bg-[#f9fafb] opacity-80'
                              : 'border-[#eaecf0] bg-white cursor-pointer hover:bg-[#f8f9fb]'
                          }`}
                        >
                          {!isMatched ? (
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={() => toggleReconcileRow(row.rowId)}
                              aria-label={`Select ${row.vendor}`}
                              className="h-4 w-4 shrink-0 rounded accent-[#0d0f14]"
                            />
                          ) : (
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#16a34a] text-white">
                              <Check className="h-3 w-3" />
                            </span>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-[14.5px] font-semibold text-[#0d0f14]">
                                {row.vendor}
                              </p>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  isMatched
                                    ? 'bg-[#ecfdf5] text-[#16a34a]'
                                    : row.status === 'ambiguous'
                                      ? 'bg-[#fef3c7] text-[#b45309]'
                                      : 'bg-[#fff7ed] text-[#c2410c]'
                                }`}
                              >
                                {isMatched
                                  ? 'Matched'
                                  : row.status === 'ambiguous'
                                    ? 'Ambiguous'
                                    : 'Unmatched'}
                              </span>
                            </div>
                            <p className="truncate text-[12.5px] font-medium text-[#6c7385]">
                              {subtitle}
                            </p>
                          </div>

                          <span className="shrink-0 text-[14.5px] font-semibold text-[#0d0f14] tabular-nums">
                            {fmtCents(row.amountCents)}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={closeReconcileModal}
                      className="rounded-full border border-[#eaecf0] bg-white px-4 py-2.5 text-[13.5px] font-semibold text-[#0d0f14] hover:bg-[#f9fafb]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={selectedUnmatchedCount === 0}
                      onClick={handleCommitUnmatchedToInbox}
                      className="flex-1 rounded-full bg-[#0d0f14] px-4 py-2.5 text-[13.5px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-50"
                    >
                      Add {selectedUnmatchedCount} Unmatched to Inbox
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
