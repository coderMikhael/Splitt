'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  Car,
  Copy,
  FileText,
  Pencil,
  Receipt,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import {
  buildInitialEntries,
  canViewLedgerItem,
  type LedgerEntry,
  type LedgerTxType,
} from '@/lib/ledger-data';
import type { Category, PaymentMethod, Person } from '@/modules/config/types';

export type { LedgerEntry, LedgerTxType };

type HomeViewProps = {
  actor: Person;
  appUsers: Person[];
  allowActorSwitch?: boolean;
  people: Person[];
  categories: Category[];
  paymentMethods: PaymentMethod[];
};

type SortMode = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'vendor_asc';

function fmtCents(cents: number, signedPrefix?: '+' | '-'): string {
  const absDollars = (Math.abs(cents) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${signedPrefix ?? ''}$${absDollars}`;
}

function formatGroupHeading(isoDate: string): string {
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

function renderEntryIcon(entry: LedgerEntry, size: 'sm' | 'lg' = 'sm') {
  const iconCls = size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';
  if (entry.type === 'income') {
    return <ArrowDownLeft className={iconCls} />;
  }
  if (entry.type === 'transfer') {
    return <ArrowLeftRight className={iconCls} />;
  }
  const cat = entry.categoryName.toLowerCase();
  if (cat.includes('din') || cat.includes('food') || cat.includes('coffee')) {
    return <Utensils className={iconCls} />;
  }
  if (cat.includes('transit') || cat.includes('uber') || cat.includes('travel')) {
    return <Car className={iconCls} />;
  }
  if (cat.includes('groc') || cat.includes('shop')) {
    return <ShoppingBag className={iconCls} />;
  }
  return <Receipt className={iconCls} />;
}

export function HomeView({
  actor,
  appUsers,
  allowActorSwitch = false,
  people,
  categories,
  paymentMethods,
}: HomeViewProps) {
  const personDirectory = useMemo(() => {
    const map = new Map<string, Person>();
    for (const p of [...appUsers, ...people, actor]) {
      map.set(p.id, p);
    }
    return map;
  }, [actor, appUsers, people]);

  const allPeople = useMemo(() => Array.from(personDirectory.values()), [personDirectory]);

  const [entries, setEntries] = useState<LedgerEntry[]>(() =>
    buildInitialEntries(actor, appUsers, people, categories, paymentMethods),
  );

  // Filters, search, sorting
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | LedgerTxType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [personFilter, setPersonFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortMode>('date_desc');

  // Detail modal state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editVendor, setEditVendor] = useState('');
  const [editAmountDollars, setEditAmountDollars] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editMethod, setEditMethod] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const visibleEntries = useMemo(
    () => entries.filter((entry) => canViewLedgerItem(entry, actor.id)),
    [entries, actor.id],
  );

  const totals = useMemo(() => {
    let spentCents = 0;
    let incomeCents = 0;
    for (const entry of visibleEntries) {
      if (entry.type === 'expense') {
        spentCents += entry.amountCents;
      } else if (entry.type === 'income') {
        incomeCents += entry.amountCents;
      }
    }
    return { spentCents, incomeCents };
  }, [visibleEntries]);

  const uniqueCategories = useMemo(() => {
    const names = new Set<string>(categories.map((c) => c.name));
    for (const entry of visibleEntries) {
      names.add(entry.categoryName);
    }
    return Array.from(names);
  }, [categories, visibleEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleEntries.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && entry.categoryName !== categoryFilter) return false;
      if (personFilter !== 'all') {
        const involved =
          entry.addedBy === personFilter ||
          entry.payers.includes(personFilter) ||
          entry.splits.includes(personFilter) ||
          entry.recipientId === personFilter ||
          entry.fromId === personFilter ||
          entry.toId === personFilter;
        if (!involved) return false;
      }
      if (q) {
        const hay = `${entry.vendor} ${entry.categoryName} ${entry.paymentMethodName} ${entry.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'date_asc') return a.date.localeCompare(b.date);
      if (sortBy === 'amount_desc') return b.amountCents - a.amountCents;
      if (sortBy === 'amount_asc') return a.amountCents - b.amountCents;
      if (sortBy === 'vendor_asc') return a.vendor.localeCompare(b.vendor);
      return b.date.localeCompare(a.date);
    });
    return sorted;
  }, [visibleEntries, typeFilter, categoryFilter, personFilter, searchQuery, sortBy]);

  const groupedEntries = useMemo(() => {
    const groups: { date: string; label: string; items: LedgerEntry[] }[] = [];
    if (sortBy === 'date_desc' || sortBy === 'date_asc') {
      const byDate = new Map<string, LedgerEntry[]>();
      for (const item of filteredEntries) {
        const list = byDate.get(item.date);
        if (list) {
          list.push(item);
        } else {
          byDate.set(item.date, [item]);
        }
      }
      for (const [date, items] of byDate.entries()) {
        groups.push({ date, label: formatGroupHeading(date), items });
      }
    } else if (filteredEntries.length > 0) {
      groups.push({
        date: 'sorted',
        label: `Sorted results · ${filteredEntries.length}`,
        items: filteredEntries,
      });
    }
    return groups;
  }, [filteredEntries, sortBy]);

  const selectedEntry = useMemo(
    () => (selectedId ? visibleEntries.find((e) => e.id === selectedId) ?? null : null),
    [selectedId, visibleEntries],
  );

  function nameForId(id?: string): string {
    if (!id) return '—';
    return personDirectory.get(id)?.name ?? id;
  }

  function openDetail(entry: LedgerEntry) {
    setSelectedId(entry.id);
    setIsEditing(false);
    setConfirmDelete(false);
    setEditError(null);
  }

  function closeDetail() {
    setSelectedId(null);
    setIsEditing(false);
    setConfirmDelete(false);
    setEditError(null);
  }

  function startEdit(entry: LedgerEntry) {
    if (entry.addedBy !== actor.id) return;
    setEditVendor(entry.vendor);
    setEditAmountDollars((entry.amountCents / 100).toFixed(2));
    setEditDate(entry.date);
    setEditCategory(entry.categoryName);
    setEditMethod(entry.paymentMethodName);
    setEditNotes(entry.notes ?? '');
    setEditError(null);
    setConfirmDelete(false);
    setIsEditing(true);
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEntry || selectedEntry.addedBy !== actor.id) return;
    const trimmedVendor = editVendor.trim();
    const parsedDollars = Number.parseFloat(editAmountDollars);
    if (!trimmedVendor) {
      setEditError('Vendor or description is required.');
      return;
    }
    if (!Number.isFinite(parsedDollars) || parsedDollars <= 0) {
      setEditError('Amount must be greater than $0.00.');
      return;
    }
    const nextCents = Math.round(parsedDollars * 100);
    setEntries((prev) =>
      prev.map((item) =>
        item.id === selectedEntry.id
          ? {
              ...item,
              vendor: trimmedVendor,
              amountCents: nextCents,
              date: editDate || item.date,
              categoryName: editCategory || item.categoryName,
              paymentMethodName: editMethod || item.paymentMethodName,
              notes: editNotes.trim() || undefined,
            }
          : item,
      ),
    );
    setIsEditing(false);
    setEditError(null);
  }

  function handleRepeat(entry: LedgerEntry) {
    const newId = `tx-repeat-${Date.now()}`;
    const copy: LedgerEntry = {
      ...entry,
      id: newId,
      date: '2026-12-13',
      addedBy: actor.id,
      payers: entry.type === 'expense' ? (entry.payers.length ? [...entry.payers] : [actor.id]) : [],
      splits:
        entry.type === 'expense'
          ? Array.from(new Set(entry.splits.includes(actor.id) ? entry.splits : [...entry.splits, actor.id]))
          : [],
      recipientId: entry.type === 'income' ? actor.id : entry.recipientId,
    };
    setEntries((prev) => [copy, ...prev]);
    setSelectedId(newId);
    setIsEditing(false);
    setConfirmDelete(false);
  }

  function handleDelete(entry: LedgerEntry) {
    if (entry.addedBy !== actor.id) return;
    setEntries((prev) => prev.filter((item) => item.id !== entry.id));
    closeDetail();
  }

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (personFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'date_desc' ? 1 : 0);

  const headerRight = (
    <button
      type="button"
      aria-label="Toggle search"
      aria-expanded={searchOpen}
      onClick={() => setSearchOpen((prev) => !prev)}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/12 transition-colors hover:bg-white/18 active:scale-95"
    >
      <Search className="h-4 w-4" />
    </button>
  );

  const headerHero = (
    <div>
      <p className="text-[13.5px] font-medium text-white/65">Total Spent</p>
      <div className="mt-1 text-[38px] sm:text-[42px] font-semibold leading-tight tracking-[-0.015em] text-white tabular-nums">
        {fmtCents(totals.spentCents)}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <Link
          href="/add"
          className="inline-flex items-center gap-1.5 rounded-full bg-white/14 px-4 py-2 text-[13.5px] font-semibold text-white ring-1 ring-white/14 backdrop-blur-md transition-all hover:bg-white/22 active:scale-95"
        >
          <span>+ Add Entry</span>
        </Link>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-[13.5px] font-semibold text-white/95 ring-1 ring-white/12 backdrop-blur-md tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-[#16a34a]" aria-hidden="true" />
          <span>In +{fmtCents(totals.incomeCents)}</span>
        </div>
      </div>

      {searchOpen ? (
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-white/10 px-3 py-1.5 ring-1 ring-white/15 backdrop-blur-md">
          <Search className="h-4 w-4 shrink-0 text-white/60" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search merchant, category, notes..."
            aria-label="Search transactions"
            autoFocus
            className="w-full bg-transparent py-1 text-white placeholder:text-white/45 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="rounded-full p-1 text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <AppShell
      actor={actor}
      appUsers={appUsers}
      allowActorSwitch={allowActorSwitch}
      headerHero={headerHero}
      headerRight={headerRight}
    >
      {/* Sheet header row */}
      <div className="flex items-center justify-between gap-3 py-1">
        <div className="flex items-center gap-2">
          <h1 className="text-[20px] font-bold tracking-[-0.018em] text-[#0d0f14]">
            Transactions
          </h1>
          <span className="rounded-full bg-[#f3f4f6] px-2.5 py-0.5 text-[12.5px] font-semibold text-[#6c7385] tabular-nums">
            {filteredEntries.length}
          </span>
        </div>

        <button
          type="button"
          aria-label="Filter and sort transactions"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((prev) => !prev)}
          className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
            filterOpen || activeFilterCount > 0
              ? 'bg-[#0d0f14] text-white'
              : 'bg-[#f3f4f6] text-[#0d0f14] hover:bg-[#e5e7eb]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {activeFilterCount > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#16a34a] text-[10px] font-semibold text-white">
              {activeFilterCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* Collapsible Filter / Sort drawer */}
      {filterOpen ? (
        <section
          aria-label="Transaction filters"
          className="mt-3 rounded-2xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-3"
        >
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'expense', 'income', 'transfer'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setTypeFilter(kind)}
                className={`rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold capitalize transition-colors ${
                  typeFilter === kind
                    ? 'bg-[#0d0f14] text-white'
                    : 'bg-white text-[#4b5162] ring-1 ring-[#eaecf0] hover:bg-[#f3f4f6]'
                }`}
              >
                {kind === 'all' ? 'All types' : kind}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">Person</span>
              <select
                value={personFilter}
                onChange={(e) => setPersonFilter(e.target.value)}
                className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2 font-medium text-[#0d0f14]"
              >
                <option value="all">Everyone</option>
                {allPeople.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">Category</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2 font-medium text-[#0d0f14]"
              >
                <option value="all">All categories</option>
                {uniqueCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">Sort by</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2 font-medium text-[#0d0f14]"
              >
                <option value="date_desc">Date (Newest first)</option>
                <option value="date_asc">Date (Oldest first)</option>
                <option value="amount_desc">Amount (High to low)</option>
                <option value="amount_asc">Amount (Low to high)</option>
                <option value="vendor_asc">Vendor (A to Z)</option>
              </select>
            </label>
          </div>

          {activeFilterCount > 0 ? (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setCategoryFilter('all');
                  setPersonFilter('all');
                  setSortBy('date_desc');
                }}
                className="text-[13px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
              >
                Reset filters
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Grouped dividerless rows */}
      {groupedEntries.length === 0 ? (
        <div className="mt-10 rounded-2xl bg-[#f9fafb] p-8 text-center">
          <p className="text-[15.5px] font-semibold text-[#0d0f14]">No matching transactions</p>
          <p className="mt-1 text-[13.5px] font-medium text-[#6c7385]">
            Transactions involving {actor.name} will appear here once added or matched.
          </p>
        </div>
      ) : (
        <div className="mt-2 space-y-6">
          {groupedEntries.map((group) => (
            <section key={group.date}>
              <h2 className="mt-4 mb-1.5 text-[11.5px] font-bold uppercase tracking-[0.055em] text-[#6c7385]">
                {group.label}
              </h2>

              <div className="space-y-0.5">
                {group.items.map((entry) => {
                  const isIncome = entry.type === 'income';
                  const subtitle =
                    entry.type === 'expense'
                      ? `${entry.categoryName} · Split ${Math.max(1, entry.splits.length)}`
                      : entry.type === 'transfer'
                        ? `${entry.paymentMethodName} · ${nameForId(entry.fromId)} -> ${nameForId(entry.toId)}`
                        : `${entry.paymentMethodName} · Confirmed`;

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => openDetail(entry)}
                      className="flex w-full items-center gap-3.5 rounded-2xl px-2 py-3 text-left transition-all duration-150 hover:bg-[#f8f9fb] active:scale-[0.995]"
                    >
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                          isIncome
                            ? 'bg-[#ecfdf5] text-[#16a34a]'
                            : 'bg-[#f3f4f6] text-[#0d0f14]'
                        }`}
                      >
                        {renderEntryIcon(entry, 'sm')}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15.5px] font-semibold leading-[1.28] text-[#0d0f14]">
                          {entry.vendor}
                        </p>
                        <p className="mt-0.5 truncate text-[13px] font-medium text-[#6c7385]">
                          {subtitle}
                        </p>
                      </div>

                      <span
                        className={`shrink-0 text-[15.5px] font-semibold leading-[1.28] tabular-nums ${
                          isIncome ? 'text-[#16a34a]' : 'text-[#0d0f14]'
                        }`}
                      >
                        {fmtCents(entry.amountCents, isIncome ? '+' : '-')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Transaction Detail Sheet / Modal */}
      {selectedEntry ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ledger-detail-title"
          className="fixed inset-0 z-50 flex items-end justify-center md:items-center"
        >
          <button
            type="button"
            aria-label="Close transaction detail"
            onClick={closeDetail}
            className="anim-backdrop fixed inset-0 bg-[#0d0f14]/55 backdrop-blur-[2px]"
          />

          <div className="anim-sheet relative z-10 w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] bg-white px-5 pt-4 pb-8 shadow-2xl">
            <div className="mb-3 flex justify-center md:hidden" aria-hidden="true">
              <div className="h-1 w-10 rounded-full bg-[#e2e5ea]" />
            </div>

            {/* Left-aligned header bar: circular icon + merchant + category on left, X on right */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
                    selectedEntry.type === 'income'
                      ? 'bg-[#ecfdf5] text-[#16a34a]'
                      : 'bg-[#f3f4f6] text-[#0d0f14]'
                  }`}
                >
                  {renderEntryIcon(selectedEntry, 'lg')}
                </div>
                <div className="min-w-0">
                  <h2
                    id="ledger-detail-title"
                    className="truncate text-[16.5px] font-semibold leading-[1.25] text-[#0d0f14]"
                  >
                    {selectedEntry.vendor}
                  </h2>
                  <p className="mt-0.5 truncate text-[13px] font-medium text-[#6c7385]">
                    {selectedEntry.categoryName} · Added by {nameForId(selectedEntry.addedBy)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close detail"
                onClick={closeDetail}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14] transition-colors hover:bg-[#e5e7eb]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Left-aligned Amount Hero + Date */}
            <div className="mt-5 text-left">
              <div
                className={`text-[36px] font-bold leading-tight tracking-[-0.018em] tabular-nums ${
                  selectedEntry.type === 'income' ? 'text-[#16a34a]' : 'text-[#0d0f14]'
                }`}
              >
                {fmtCents(
                  selectedEntry.amountCents,
                  selectedEntry.type === 'income' ? '+' : '-',
                )}
              </div>

              <p className="mt-1.5 text-[13.5px] font-medium text-[#6c7385]">
                <span>{formatGroupHeading(selectedEntry.date)}</span> ·{' '}
                <span className="font-semibold text-[#16a34a]">Confirmed</span> ·{' '}
                <span>{selectedEntry.paymentMethodName}</span>
              </p>
            </div>

            {/* Action row: subtle outlined tiles; Edit/Delete only for creator */}
            {!isEditing ? (
              <div className="mt-5 flex items-center gap-2.5">
                {selectedEntry.addedBy === actor.id ? (
                  <button
                    type="button"
                    onClick={() => startEdit(selectedEntry)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#eaecf0] bg-white px-3 py-2.5 text-[13px] font-semibold text-[#0d0f14] transition-colors hover:bg-[#f9fafb]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => handleRepeat(selectedEntry)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#eaecf0] bg-white px-3 py-2.5 text-[13px] font-semibold text-[#0d0f14] transition-colors hover:bg-[#f9fafb]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Repeat</span>
                </button>

                {selectedEntry.addedBy === actor.id ? (
                  confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(selectedEntry)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#fecaca] bg-[#fef2f2] px-3 py-2.5 text-[13px] font-semibold text-[#b42318] transition-colors hover:bg-[#fee2e2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Confirm</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#eaecf0] bg-white px-3 py-2.5 text-[13px] font-semibold text-[#0d0f14] transition-colors hover:bg-[#f9fafb]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )
                ) : null}
              </div>
            ) : null}

            {/* Attachment Preview ABOVE Details */}
            {!isEditing && selectedEntry.attachmentName ? (
              <div className="mt-6">
                <h3 className="mb-2.5 text-[17px] font-bold text-[#0d0f14]">
                  Attachment
                </h3>
                <div className="rounded-2xl border border-[#eaecf0] bg-[#f8f9fb] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#0d0f14] ring-1 ring-[#eaecf0]">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[14.5px] font-semibold text-[#0d0f14]">
                          {selectedEntry.attachmentName}
                        </p>
                        <p className="text-[12.5px] font-medium text-[#6c7385]">
                          {selectedEntry.vendor} · {selectedEntry.date}
                        </p>
                      </div>
                    </div>
                    <span className="text-[13.5px] font-semibold text-[#0d0f14] tabular-nums">
                      {fmtCents(selectedEntry.amountCents)}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Read-only borderless Details OR Inline Edit Form */}
            {isEditing ? (
              <form onSubmit={saveEdit} className="mt-6 space-y-3.5">
                <h3 className="text-[16px] font-bold text-[#0d0f14]">Edit transaction</h3>
                {editError ? (
                  <p role="alert" className="rounded-xl bg-[#fef3f2] px-3 py-2 text-[13px] font-medium text-[#b42318]">
                    {editError}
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
                    <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">Date</span>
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
                      {uniqueCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </label>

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
                </div>

                <label className="block">
                  <span className="block text-[12.5px] font-semibold text-[#6c7385] mb-1">Notes</span>
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full rounded-xl border border-[#eaecf0] bg-white px-3 py-2.5 font-medium text-[#0d0f14]"
                  />
                </label>

                <div className="flex items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="flex-1 rounded-full border border-[#eaecf0] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0d0f14] hover:bg-[#f9fafb]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 rounded-full bg-[#0d0f14] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[#22252e]"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-6">
                <h3 className="mb-2.5 text-[17px] font-bold text-[#0d0f14]">Details</h3>
                <dl className="space-y-2.5 text-[15px]">
                  <div className="flex items-start justify-between gap-4 py-1">
                    <dt className="font-medium text-[#6c7385]">Type</dt>
                    <dd className="font-semibold capitalize text-[#0d0f14]">{selectedEntry.type}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-4 py-1">
                    <dt className="font-medium text-[#6c7385]">Date</dt>
                    <dd className="font-semibold text-[#0d0f14] tabular-nums">{selectedEntry.date}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-4 py-1">
                    <dt className="font-medium text-[#6c7385]">Category</dt>
                    <dd className="font-semibold text-[#0d0f14]">{selectedEntry.categoryName}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-4 py-1">
                    <dt className="font-medium text-[#6c7385]">Payment Method</dt>
                    <dd className="font-semibold text-[#0d0f14]">
                      {selectedEntry.paymentMethodName}
                    </dd>
                  </div>

                  {selectedEntry.type === 'expense' ? (
                    <>
                      <div className="flex items-start justify-between gap-4 py-1">
                        <dt className="font-medium text-[#6c7385]">Paid By</dt>
                        <dd className="text-right font-semibold text-[#0d0f14]">
                          {selectedEntry.payers.map((id) => nameForId(id)).join(', ') || '—'}
                        </dd>
                      </div>
                      <div className="flex items-start justify-between gap-4 py-1">
                        <dt className="font-medium text-[#6c7385]">Split Between</dt>
                        <dd className="text-right font-semibold text-[#0d0f14]">
                          {selectedEntry.splits.map((id) => nameForId(id)).join(', ') || '—'}
                        </dd>
                      </div>
                    </>
                  ) : null}

                  {selectedEntry.type === 'income' ? (
                    <div className="flex items-start justify-between gap-4 py-1">
                      <dt className="font-medium text-[#6c7385]">Recipient</dt>
                      <dd className="font-semibold text-[#0d0f14]">
                        {nameForId(selectedEntry.recipientId)}
                      </dd>
                    </div>
                  ) : null}

                  {selectedEntry.type === 'transfer' ? (
                    <div className="flex items-start justify-between gap-4 py-1">
                      <dt className="font-medium text-[#6c7385]">Route</dt>
                      <dd className="font-semibold text-[#0d0f14]">
                        {nameForId(selectedEntry.fromId)} -&gt; {nameForId(selectedEntry.toId)}
                      </dd>
                    </div>
                  ) : null}

                  <div className="flex items-start justify-between gap-4 py-1">
                    <dt className="font-medium text-[#6c7385]">Added By</dt>
                    <dd className="font-semibold text-[#0d0f14]">
                      {nameForId(selectedEntry.addedBy)}
                    </dd>
                  </div>

                  {selectedEntry.notes ? (
                    <div className="flex items-start justify-between gap-4 py-1">
                      <dt className="font-medium text-[#6c7385]">Notes</dt>
                      <dd className="max-w-[65%] text-right font-semibold text-[#0d0f14]">
                        {selectedEntry.notes}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
