'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Hash,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Tag,
  Users,
  X,
} from 'lucide-react';
import {
  createCategoryAction,
  createPersonAction,
  queryAuditLogsAction,
  reorderPeopleAction,
  setCategoryActiveAction,
  setPersonActiveAction,
  updateCategoryAction,
  updatePersonAction,
} from '@/modules/config/actions';
import type {
  AuditLogEntry,
  Category,
  ConfigCatalogForAI,
  Person,
  Role,
} from '@/modules/config/types';

type AdminViewProps = {
  actor: Person;
  people: Person[];
  categories: Category[];
  auditLogs: AuditLogEntry[];
  auditLogTotal: number;
  catalogForAI: ConfigCatalogForAI;
};

function parseAliasString(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminView({
  people,
  categories,
  auditLogs,
  auditLogTotal,
  catalogForAI,
}: AdminViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<'people' | 'categories'>('people');
  const [error, setError] = useState<string | null>(null);

  // People states
  const [addingPerson, setAddingPerson] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHandle, setNewHandle] = useState('');
  const [newAliases, setNewAliases] = useState('');
  const [newHasAccount, setNewHasAccount] = useState(false);
  const [newRole, setNewRole] = useState<Role>('user');

  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editAliases, setEditAliases] = useState('');
  const [editHasAccount, setEditHasAccount] = useState(true);
  const [editRole, setEditRole] = useState<Role>('user');
  const [showInactivePeople, setShowInactivePeople] = useState(false);

  // Categories states
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');
  const [showInactiveCategories, setShowInactiveCategories] = useState(false);

  // Utility drawers
  const [showCatalog, setShowCatalog] = useState(false);
  const [copiedCatalog, setCopiedCatalog] = useState(false);
  const [showAudit, setShowAudit] = useState(true);
  const [pagedAuditLogs, setPagedAuditLogs] = useState<AuditLogEntry[]>(auditLogs);
  const [pagedAuditTotal, setPagedAuditTotal] = useState<number>(auditLogTotal);
  const [auditPage, setAuditPage] = useState<number>(1);
  const [auditPageSize, setAuditPageSize] = useState<number>(10);
  const [auditSearch, setAuditSearch] = useState<string>('');
  const [selectedAuditLog, setSelectedAuditLog] = useState<AuditLogEntry | null>(null);
  const [copiedAuditJson, setCopiedAuditJson] = useState(false);

  function loadAuditPage(nextPage: number, nextSize: number, nextSearch: string) {
    startTransition(async () => {
      const res = await queryAuditLogsAction({
        limit: nextSize,
        offset: (nextPage - 1) * nextSize,
        search: nextSearch || undefined,
      });
      if (res.ok) {
        setPagedAuditLogs(res.data.items);
        setPagedAuditTotal(res.data.total);
        setAuditPage(nextPage);
        setAuditPageSize(nextSize);
        setAuditSearch(nextSearch);
      }
    });
  }

  const activePeople = people.filter((p) => p.isActive);
  const inactivePeople = people.filter((p) => !p.isActive);
  const activeAdminCount = activePeople.filter((p) => p.hasAccount && p.role === 'admin').length;

  const activeCategories = categories.filter((c) => c.isActive);
  const inactiveCategories = categories.filter((c) => !c.isActive);

  function runMutation(
    task: () => Promise<{ ok: boolean; error?: string }>,
    onSuccess?: () => void
  ) {
    setError(null);
    startTransition(async () => {
      const res = await task();
      if (!res.ok) {
        setError(res.error ?? 'Action failed');
        return;
      }
      onSuccess?.();
      router.refresh();
    });
  }

  function handleAddPerson(e: React.FormEvent) {
    e.preventDefault();
    runMutation(
      () =>
        createPersonAction({
          name: newName,
          handle: newHandle || undefined,
          aliases: parseAliasString(newAliases),
          hasAccount: newHasAccount,
          role: newHasAccount ? newRole : 'user',
        }),
      () => {
        setNewName('');
        setNewHandle('');
        setNewAliases('');
        setNewHasAccount(false);
        setNewRole('user');
        setAddingPerson(false);
      }
    );
  }

  function startEditPerson(person: Person) {
    setEditingPersonId(person.id);
    setEditName(person.name);
    setEditHandle(person.handle);
    setEditAliases(person.aliases.join(', '));
    setEditHasAccount(person.hasAccount);
    setEditRole(person.role);
  }

  function handleSavePerson(e: React.FormEvent, personId: string) {
    e.preventDefault();
    runMutation(
      () =>
        updatePersonAction(personId, {
          name: editName,
          handle: editHandle,
          aliases: parseAliasString(editAliases),
          hasAccount: editHasAccount,
          role: editHasAccount ? editRole : 'user',
        }),
      () => setEditingPersonId(null)
    );
  }

  function movePerson(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= activePeople.length) return;
    const ids = activePeople.map((p) => p.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(targetIndex, 0, moved);
    runMutation(() => reorderPeopleAction(ids));
  }

  function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    runMutation(
      () => createCategoryAction({ name: newCategoryName }),
      () => {
        setNewCategoryName('');
        setAddingCategory(false);
      }
    );
  }

  function handleSaveCategory(e: React.FormEvent, categoryId: string) {
    e.preventDefault();
    runMutation(
      () => updateCategoryAction(categoryId, { name: editCategoryName }),
      () => setEditingCategoryId(null)
    );
  }

  async function handleCopyCatalog() {
    await navigator.clipboard.writeText(JSON.stringify(catalogForAI, null, 2));
    setCopiedCatalog(true);
    setTimeout(() => setCopiedCatalog(false), 1800);
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[20px] font-bold tracking-[-0.018em] text-[#0d0f14]">
          Workspace Admin
        </h2>

        <div
          role="tablist"
          aria-label="Admin sections"
          className="inline-flex rounded-full border border-[var(--border)] bg-[var(--bg-chrome)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'people'}
            onClick={() => setTab('people')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors duration-150 ${
              tab === 'people'
                ? 'bg-[var(--bg-surface)] text-[#0d0f14] shadow-2xs'
                : 'text-[#6c7385] hover:text-[#0d0f14]'
            }`}
          >
            <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>People</span>
            <span className="tabular-nums text-[12.5px] font-semibold text-[#6c7385]">
              {activePeople.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'categories'}
            onClick={() => setTab('categories')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors duration-150 ${
              tab === 'categories'
                ? 'bg-[var(--bg-surface)] text-[#0d0f14] shadow-2xs'
                : 'text-[#6c7385] hover:text-[#0d0f14]'
            }`}
          >
            <Tag className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Categories</span>
            <span className="tabular-nums text-[12.5px] font-semibold text-[#6c7385]">
              {activeCategories.length}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#f5c2c0] bg-[var(--danger-soft)] px-4 py-3 text-[13px] font-medium text-[var(--danger)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="rounded-full p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* People Tab */}
      {tab === 'people' && (
        <section aria-labelledby="people-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h3 id="people-heading" className="text-[15.5px] font-bold text-[#0d0f14]">
                People &amp; Tie-Breaker Order
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setAddingPerson((v) => !v);
                setEditingPersonId(null);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0d0f14] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-[#22252e]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Add person</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] divide-y divide-[var(--border)]">
            {addingPerson && (
              <form onSubmit={handleAddPerson} className="bg-[var(--bg-chrome)]/45 p-4 space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Name (e.g. Rohan)"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-4"
                  />
                  <input
                    type="text"
                    placeholder="@Handle (optional)"
                    value={newHandle}
                    onChange={(e) => setNewHandle(e.target.value)}
                    className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-3"
                  />
                  <input
                    type="text"
                    placeholder="AI aliases (comma-separated)"
                    value={newAliases}
                    onChange={(e) => setNewAliases(e.target.value)}
                    className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-5"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--bg-surface)] p-0.5 text-[12px]">
                      <button
                        type="button"
                        onClick={() => {
                          setNewHasAccount(false);
                          setNewRole('user');
                        }}
                        className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                          !newHasAccount
                            ? 'bg-[#0d0f14] text-white'
                            : 'text-[#6c7385]'
                        }`}
                      >
                        Split-only
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewHasAccount(true)}
                        className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                          newHasAccount
                            ? 'bg-[#0d0f14] text-white'
                            : 'text-[#6c7385]'
                        }`}
                      >
                        App Account
                      </button>
                    </div>

                    {newHasAccount && (
                      <select
                        aria-label="Role"
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as Role)}
                        className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingPerson(false)}
                      className="min-h-[40px] rounded-full border border-[#eaecf0] bg-white px-4 text-[13px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isPending}
                      className="min-h-[40px] rounded-full bg-[#0d0f14] px-4 text-[13px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-60"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </form>
            )}

            {activePeople.map((person, index) => {
              const isLastAdmin =
                person.hasAccount && person.role === 'admin' && activeAdminCount <= 1;

              if (editingPersonId === person.id) {
                return (
                  <form
                    key={person.id}
                    onSubmit={(e) => handleSavePerson(e, person.id)}
                    className="bg-[var(--bg-chrome)]/40 p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <input
                        type="text"
                        required
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 sm:col-span-4"
                      />
                      <input
                        type="text"
                        value={editHandle}
                        onChange={(e) => setEditHandle(e.target.value)}
                        className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 sm:col-span-3"
                      />
                      <input
                        type="text"
                        placeholder="AI aliases (comma-separated)"
                        value={editAliases}
                        onChange={(e) => setEditAliases(e.target.value)}
                        className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 sm:col-span-5"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--bg-surface)] p-0.5 text-[12px]">
                          <button
                            type="button"
                            disabled={isLastAdmin}
                            onClick={() => {
                              setEditHasAccount(false);
                              setEditRole('user');
                            }}
                            className={`rounded-full px-3 py-1 font-medium transition-colors disabled:opacity-40 ${
                              !editHasAccount
                                ? 'bg-[#0b0c0f] text-white'
                                : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            Split-only
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditHasAccount(true)}
                            className={`rounded-full px-3 py-1 font-medium transition-colors ${
                              editHasAccount
                                ? 'bg-[#0b0c0f] text-white'
                                : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            App Account
                          </button>
                        </div>

                        {editHasAccount && (
                          <select
                            aria-label="Role"
                            value={editRole}
                            disabled={isLastAdmin}
                            onChange={(e) => setEditRole(e.target.value as Role)}
                            className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] disabled:opacity-50"
                          >
                            <option value="user">User</option>
                            <option value="admin">Admin</option>
                          </select>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingPersonId(null)}
                          className="min-h-[40px] rounded-full border border-[#eaecf0] bg-white px-4 text-[13px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isPending}
                          className="min-h-[40px] rounded-full bg-[#0d0f14] px-4 text-[13px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-60"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </form>
                );
              }

              return (
                <div
                  key={person.id}
                  className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                      <span className="tabular-nums w-6 text-[12px] font-semibold text-[#6c7385]">
                        #{index + 1}
                      </span>
                      <button
                        type="button"
                        disabled={isPending || index === 0}
                        onClick={() => movePerson(index, -1)}
                        aria-label={`Move ${person.name} up`}
                        className="rounded-full p-1 text-[#6c7385] hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        disabled={isPending || index === activePeople.length - 1}
                        onClick={() => movePerson(index, 1)}
                        aria-label={`Move ${person.name} down`}
                        className="rounded-full p-1 text-[#6c7385] hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-[#0d0f14]">
                          {person.name}
                        </span>
                        <span className="text-[12.5px] font-medium text-[#6c7385]">
                          {person.handle}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                            person.hasAccount
                              ? 'bg-[var(--bg-chrome)] text-[#0d0f14]'
                              : 'bg-[var(--bg-chrome)] text-[#6c7385]'
                          }`}
                        >
                          {person.hasAccount ? 'App Account' : 'Split-only'}
                        </span>
                        {person.hasAccount && person.role === 'admin' && (
                          <span className="rounded-full bg-[#0d0f14] px-2.5 py-0.5 text-[11.5px] font-semibold text-white">
                            Admin
                          </span>
                        )}
                      </div>

                      {person.aliases.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {person.aliases.map((alias) => (
                            <span
                              key={alias}
                              className="rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[11.5px] font-medium text-[#6c7385]"
                            >
                              {alias}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1 pl-16 sm:pl-0">
                    <button
                      type="button"
                      onClick={() => startEditPerson(person)}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14]"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPending || isLastAdmin}
                      onClick={() => runMutation(() => setPersonActiveAction(person.id, false))}
                      aria-label={`Deactivate ${person.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-35"
                    >
                      <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="sr-only sm:not-sr-only">Deactivate</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {inactivePeople.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowInactivePeople((v) => !v)}
                className="inline-flex items-center gap-1.5 py-1 text-[12.5px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
              >
                {showInactivePeople ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <span className="tabular-nums">Inactive people ({inactivePeople.length})</span>
              </button>

              {showInactivePeople && (
                <div className="mt-1.5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)]/70 divide-y divide-[var(--border)]">
                  {inactivePeople.map((person) => (
                    <div
                      key={person.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#6c7385]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="line-through">{person.name}</span>
                        <span>{person.handle}</span>
                      </div>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => runMutation(() => setPersonActiveAction(person.id, true))}
                        className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#0d0f14] hover:bg-[var(--bg-chrome)]"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        <span>Reactivate</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Categories Tab */}
      {tab === 'categories' && (
        <section aria-labelledby="categories-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 id="categories-heading" className="text-[15.5px] font-bold text-[#0d0f14]">
              Global Categories
            </h3>
            <button
              type="button"
              onClick={() => {
                setAddingCategory((v) => !v);
                setEditingCategoryId(null);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0d0f14] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-[#22252e]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Add category</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] divide-y divide-[var(--border)]">
            {addingCategory && (
              <form
                onSubmit={handleAddCategory}
                className="flex flex-col gap-2.5 bg-[var(--bg-chrome)]/45 p-4 sm:flex-row sm:items-center"
              >
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Category name (e.g. Subscriptions)"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="min-h-[42px] py-2 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAddingCategory(false)}
                    className="min-h-[40px] rounded-full border border-[#eaecf0] bg-white px-4 text-[13px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPending}
                    className="min-h-[40px] rounded-full bg-[#0d0f14] px-4 text-[13px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-60"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {activeCategories.map((cat) => {
              if (editingCategoryId === cat.id) {
                return (
                  <form
                    key={cat.id}
                    onSubmit={(e) => handleSaveCategory(e, cat.id)}
                    className="flex flex-col gap-2.5 bg-[var(--bg-chrome)]/40 p-4 sm:flex-row sm:items-center"
                  >
                    <input
                      type="text"
                      required
                      autoFocus
                      value={editCategoryName}
                      onChange={(e) => setEditCategoryName(e.target.value)}
                      className="min-h-[42px] py-2 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCategoryId(null)}
                        className="min-h-[40px] rounded-full border border-[#eaecf0] bg-white px-4 text-[13px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isPending}
                        className="min-h-[40px] rounded-full bg-[#0d0f14] px-4 text-[13px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-60"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                );
              }

              return (
                <div key={cat.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                      <Hash className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </div>
                    <span className="text-[15px] font-semibold text-[#0d0f14]">{cat.name}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCategoryId(cat.id);
                        setEditCategoryName(cat.name);
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14]"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Rename</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => runMutation(() => setCategoryActiveAction(cat.id, false))}
                      aria-label={`Deactivate ${cat.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="sr-only sm:not-sr-only">Deactivate</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {inactiveCategories.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowInactiveCategories((v) => !v)}
                className="inline-flex items-center gap-1.5 py-1 text-[12.5px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
              >
                {showInactiveCategories ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <span className="tabular-nums">
                  Inactive categories ({inactiveCategories.length})
                </span>
              </button>

              {showInactiveCategories && (
                <div className="mt-1.5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)]/70 divide-y divide-[var(--border)]">
                  {inactiveCategories.map((cat) => (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#6c7385]"
                    >
                      <span className="line-through">#{cat.name}</span>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => runMutation(() => setCategoryActiveAction(cat.id, true))}
                        className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#0d0f14] hover:bg-[var(--bg-chrome)]"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        <span>Reactivate</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* System Inspection: AI Catalog Preview & Audit Log */}
      <div className="space-y-4 border-t border-[var(--border)] pt-6">
        <div>
          <button
            type="button"
            onClick={() => setShowCatalog((v) => !v)}
            className="flex w-full items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3 text-left text-[14px] font-semibold text-[#0d0f14] transition-colors hover:bg-[var(--bg-chrome)]/40"
          >
            <span className="inline-flex items-center gap-2">
              <Code2 className="h-4 w-4 text-[#6c7385]" strokeWidth={1.75} />
              <span>AI Catalog Preview</span>
            </span>
            {showCatalog ? (
              <ChevronDown className="h-4 w-4 text-[#6c7385]" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[#6c7385]" />
            )}
          </button>

          {showCatalog && (
            <div className="mt-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-chrome)]/60 px-4 py-2.5">
                <span className="tabular-nums text-[12.5px] font-medium text-[#6c7385]">
                  {catalogForAI.people.length} people · {catalogForAI.categories.length} categories ·{' '}
                  {catalogForAI.paymentMethods.length} methods
                </span>
                <button
                  type="button"
                  onClick={handleCopyCatalog}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] hover:bg-[var(--bg-surface)] hover:text-[#0d0f14]"
                >
                  {copiedCatalog ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#16a34a]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-72 overflow-auto p-3.5 font-mono text-[12px] leading-relaxed text-[#0d0f14]">
                {JSON.stringify(catalogForAI, null, 2)}
              </pre>
            </div>
          )}
        </div>

        <section aria-labelledby="audit-log-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                const next = !showAudit;
                setShowAudit(next);
                if (next) loadAuditPage(auditPage, auditPageSize, auditSearch);
              }}
              className="flex w-full items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3 text-left text-[14px] font-semibold text-[#0d0f14] transition-colors hover:bg-[var(--bg-chrome)]/40"
            >
              <span id="audit-log-heading" className="inline-flex items-center gap-2">
                <History className="h-4 w-4 text-[#6c7385]" strokeWidth={1.75} />
                <span>Audit Log</span>
                <span className="tabular-nums rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[12px] font-semibold text-[#6c7385]">
                  {pagedAuditTotal}
                </span>
              </span>
              {showAudit ? (
                <ChevronDown className="h-4 w-4 text-[#6c7385]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[#6c7385]" />
              )}
            </button>
          </div>

          {showAudit && (
            <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[var(--bg-chrome)]/40 px-4 py-3">
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => loadAuditPage(1, auditPageSize, e.target.value)}
                  placeholder="Filter by actor, action, target…"
                  aria-label="Filter audit logs"
                  className="min-h-[42px] py-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:w-64"
                />
                <select
                  aria-label="Audit logs per page"
                  value={auditPageSize}
                  onChange={(e) => loadAuditPage(1, Number(e.target.value), auditSearch)}
                  className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                >
                  {[5, 10, 25, 50].map((size) => (
                    <option key={size} value={size}>
                      {size} / page
                    </option>
                  ))}
                </select>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {pagedAuditLogs.length === 0 ? (
                  <div className="px-4 py-8 text-center text-[13.5px] font-medium text-[#6c7385]">
                    No matching audit entries.
                  </div>
                ) : (
                  pagedAuditLogs.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        setSelectedAuditLog(entry);
                        setCopiedAuditJson(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#f8f9fb] active:scale-[0.995]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                          <History className="h-4 w-4" strokeWidth={1.75} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[14.5px]">
                            <span className="font-semibold text-[#0d0f14]">
                              {entry.actorName ?? entry.actorPersonId}
                            </span>
                            <span className="rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#4b5162]">
                              {entry.action}
                            </span>
                            <span className="text-[13px] font-medium text-[#6c7385]">
                              {entry.entityType.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[12.5px] font-medium text-[#6c7385] tabular-nums">
                            {formatShortTime(entry.createdAt)}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#6c7385]" />
                    </button>
                  ))
                )}
              </div>
              <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2.5 text-[12.5px] font-medium text-[#6c7385]">
                <span className="tabular-nums">
                  {pagedAuditTotal === 0
                    ? '0 of 0'
                    : `${(auditPage - 1) * auditPageSize + 1}–${Math.min(
                        auditPage * auditPageSize,
                        pagedAuditTotal
                      )} of ${pagedAuditTotal}`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isPending || auditPage <= 1}
                    onClick={() => loadAuditPage(auditPage - 1, auditPageSize, auditSearch)}
                    className="h-8 rounded-full border border-[var(--border)] px-3 text-[12.5px] font-semibold text-[#0d0f14] disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={isPending || auditPage * auditPageSize >= pagedAuditTotal}
                    onClick={() => loadAuditPage(auditPage + 1, auditPageSize, auditSearch)}
                    className="h-8 rounded-full border border-[var(--border)] px-3 text-[12.5px] font-semibold text-[#0d0f14] disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Audit Log Detail Bottom Sheet / Modal (zero inline row expansion) */}
      {selectedAuditLog ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-detail-title"
          className="fixed inset-0 z-50 flex items-end justify-center md:items-center"
        >
          <button
            type="button"
            aria-label="Close audit log detail"
            onClick={() => setSelectedAuditLog(null)}
            className="anim-backdrop fixed inset-0 bg-[#0d0f14]/55 backdrop-blur-[2px]"
          />

          <div className="anim-sheet relative z-10 w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] bg-white px-5 pt-4 pb-8 shadow-2xl">
            <div className="mb-3 flex justify-center md:hidden" aria-hidden="true">
              <div className="h-1 w-10 rounded-full bg-[#e2e5ea]" />
            </div>

            {/* Left-aligned modal header matching IMG_5610 */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                  <History className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="audit-detail-title"
                    className="truncate text-[16.5px] font-semibold capitalize leading-[1.25] text-[#0d0f14]"
                  >
                    {selectedAuditLog.action.replace('_', ' ')} ·{' '}
                    {selectedAuditLog.entityType.replace('_', ' ')}
                  </h2>
                  <p className="mt-0.5 text-[13px] font-medium text-[#6c7385] tabular-nums">
                    {formatShortTime(selectedAuditLog.createdAt)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close audit log detail"
                onClick={() => setSelectedAuditLog(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14] transition-colors hover:bg-[#e5e7eb]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex justify-start">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(JSON.stringify(selectedAuditLog, null, 2));
                  setCopiedAuditJson(true);
                  setTimeout(() => setCopiedAuditJson(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#eaecf0] bg-white px-4 py-2 text-[13px] font-semibold text-[#0d0f14] transition-colors hover:bg-[#f9fafb]"
              >
                {copiedAuditJson ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#16a34a]" />
                    <span>Copied JSON</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-6">
              <h3 className="mb-2.5 text-[17px] font-bold text-[#0d0f14]">Details</h3>
              <dl className="space-y-2.5 text-[15px]">
                <div className="flex items-start justify-between gap-4 py-1">
                  <dt className="font-medium text-[#6c7385]">Log ID</dt>
                  <dd className="font-semibold text-[#0d0f14] tabular-nums break-all text-right">
                    {selectedAuditLog.id}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-1">
                  <dt className="font-medium text-[#6c7385]">Actor</dt>
                  <dd className="font-semibold text-[#0d0f14]">
                    {selectedAuditLog.actorName ?? selectedAuditLog.actorPersonId}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-1">
                  <dt className="font-medium text-[#6c7385]">Entity Type</dt>
                  <dd className="font-semibold capitalize text-[#0d0f14]">
                    {selectedAuditLog.entityType.replace('_', ' ')}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-1">
                  <dt className="font-medium text-[#6c7385]">Entity ID</dt>
                  <dd className="font-semibold text-[#0d0f14] tabular-nums break-all text-right">
                    {selectedAuditLog.entityId}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-1">
                  <dt className="font-medium text-[#6c7385]">Action</dt>
                  <dd className="font-semibold capitalize text-[#0d0f14]">
                    {selectedAuditLog.action.replace('_', ' ')}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-1">
                  <dt className="font-medium text-[#6c7385]">Timestamp</dt>
                  <dd className="font-semibold text-[#0d0f14] tabular-nums text-right">
                    {selectedAuditLog.createdAt}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="mt-6">
              <h3 className="mb-2.5 text-[17px] font-bold text-[#0d0f14]">Changes</h3>
              {Object.entries(selectedAuditLog.diff ?? {}).length === 0 ? (
                <p className="text-[13.5px] font-medium text-[#6c7385]">No field diff recorded</p>
              ) : (
                <dl className="space-y-2.5 text-[15px]">
                  {Object.entries(selectedAuditLog.diff ?? {}).map(([field, val]) => (
                    <div key={field} className="flex items-start justify-between gap-4 py-1">
                      <dt className="font-medium text-[#6c7385] break-all">{field}</dt>
                      <dd className="max-w-[62%] break-words text-right font-semibold text-[#0d0f14]">
                        {typeof val === 'object' && val !== null
                          ? JSON.stringify(val)
                          : String(val)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
