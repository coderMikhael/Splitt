'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  createAccountAction,
  createPaymentMethodAction,
  replacePaymentMethodAction,
  setAccountActiveAction,
  setPaymentMethodActiveAction,
  updateAccountAction,
  updatePaymentMethodAction,
} from '@/modules/config/actions';
import type { FinancialAccount, PaymentMethod, Person } from '@/modules/config/types';

type ConfigViewProps = {
  actor: Person;
  accounts: FinancialAccount[];
  paymentMethods: PaymentMethod[];
};

function parseAliasString(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ConfigView({ actor, accounts, paymentMethods }: ConfigViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Account inline states
  const [addingAccount, setAddingAccount] = useState(false);
  const [newAcctName, setNewAcctName] = useState('');
  const [newAcctInst, setNewAcctInst] = useState('');
  const [editingAcctId, setEditingAcctId] = useState<string | null>(null);
  const [editAcctName, setEditAcctName] = useState('');
  const [editAcctInst, setEditAcctInst] = useState('');
  const [showInactiveAccounts, setShowInactiveAccounts] = useState(false);

  // Payment method inline states
  const [addingMethod, setAddingMethod] = useState(false);
  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodAcctId, setNewMethodAcctId] = useState('');
  const [newMethodLast4, setNewMethodLast4] = useState('');
  const [newMethodAliases, setNewMethodAliases] = useState('');

  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [editMethodName, setEditMethodName] = useState('');
  const [editMethodAcctId, setEditMethodAcctId] = useState('');
  const [editMethodLast4, setEditMethodLast4] = useState('');
  const [editMethodAliases, setEditMethodAliases] = useState('');
  const [showInactiveMethods, setShowInactiveMethods] = useState(false);

  // Replace Card modal state
  const replaceDialogRef = useRef<HTMLDialogElement>(null);
  const [replacingMethod, setReplacingMethod] = useState<PaymentMethod | null>(null);
  const [replaceName, setReplaceName] = useState('');
  const [replaceLast4, setReplaceLast4] = useState('');
  const [replaceAliases, setReplaceAliases] = useState('');
  const [replaceAcctId, setReplaceAcctId] = useState('');

  useEffect(() => {
    const dialog = replaceDialogRef.current;
    if (!dialog) return;
    if (replacingMethod) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [replacingMethod]);

  const activeAccounts = accounts.filter((a) => a.isActive);
  const inactiveAccounts = accounts.filter((a) => !a.isActive);
  const activeMethods = paymentMethods.filter((m) => m.isActive);
  const inactiveMethods = paymentMethods.filter((m) => !m.isActive);

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const methodById = new Map(paymentMethods.map((m) => [m.id, m]));

  function runMutation(task: () => Promise<{ ok: boolean; error?: string }>, onSuccess?: () => void) {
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

  function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    runMutation(
      () =>
        createAccountAction({
          name: newAcctName,
          institution: newAcctInst || null,
        }),
      () => {
        setNewAcctName('');
        setNewAcctInst('');
        setAddingAccount(false);
      }
    );
  }

  function startEditAccount(acct: FinancialAccount) {
    setEditingAcctId(acct.id);
    setEditAcctName(acct.name);
    setEditAcctInst(acct.institution ?? '');
  }

  function handleSaveAccount(e: React.FormEvent, accountId: string) {
    e.preventDefault();
    runMutation(
      () =>
        updateAccountAction(accountId, {
          name: editAcctName,
          institution: editAcctInst || null,
        }),
      () => setEditingAcctId(null)
    );
  }

  function handleAddMethod(e: React.FormEvent) {
    e.preventDefault();
    runMutation(
      () =>
        createPaymentMethodAction({
          name: newMethodName,
          financialAccountId: newMethodAcctId || null,
          last4: newMethodLast4 || null,
          aliases: parseAliasString(newMethodAliases),
        }),
      () => {
        setNewMethodName('');
        setNewMethodAcctId('');
        setNewMethodLast4('');
        setNewMethodAliases('');
        setAddingMethod(false);
      }
    );
  }

  function startEditMethod(method: PaymentMethod) {
    setEditingMethodId(method.id);
    setEditMethodName(method.name);
    setEditMethodAcctId(method.financialAccountId ?? '');
    setEditMethodLast4(method.last4 ?? '');
    setEditMethodAliases(method.aliases.join(', '));
  }

  function handleSaveMethod(e: React.FormEvent, methodId: string) {
    e.preventDefault();
    runMutation(
      () =>
        updatePaymentMethodAction(methodId, {
          name: editMethodName,
          financialAccountId: editMethodAcctId || null,
          last4: editMethodLast4 || null,
          aliases: parseAliasString(editMethodAliases),
        }),
      () => setEditingMethodId(null)
    );
  }

  function openReplaceDialog(method: PaymentMethod) {
    setReplacingMethod(method);
    setReplaceName(method.name);
    setReplaceLast4('');
    setReplaceAliases(method.aliases.join(', '));
    setReplaceAcctId(method.financialAccountId ?? '');
  }

  function handleReplaceCard(e: React.FormEvent) {
    e.preventDefault();
    if (!replacingMethod) return;
    runMutation(
      () =>
        replacePaymentMethodAction(replacingMethod.id, {
          name: replaceName,
          last4: replaceLast4 || null,
          aliases: parseAliasString(replaceAliases),
          financialAccountId: replaceAcctId || null,
        }),
      () => setReplacingMethod(null)
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[20px] font-bold tracking-[-0.018em] text-[#0d0f14]">
          Accounts &amp; Payment Methods
        </h2>
        <span className="rounded-full bg-[var(--bg-chrome)] px-3 py-1 text-[12.5px] font-semibold text-[#6c7385]">
          {actor.name} · {actor.handle}
        </span>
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

      {/* Payment Methods */}
      <section aria-labelledby="methods-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 id="methods-heading" className="text-[15.5px] font-bold text-[#0d0f14]">
              Payment Methods
            </h3>
            <span className="tabular-nums rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[12.5px] font-semibold text-[#6c7385]">
              {activeMethods.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAddingMethod((v) => !v);
              setEditingMethodId(null);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0d0f14] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-[#22252e]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Add method</span>
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] divide-y divide-[var(--border)]">
          {addingMethod && (
            <form onSubmit={handleAddMethod} className="bg-[var(--bg-chrome)]/45 p-4 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Method name (e.g. Chase Sapphire)"
                  value={newMethodName}
                  onChange={(e) => setNewMethodName(e.target.value)}
                  className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-5"
                />
                <select
                  aria-label="Linked financial account"
                  value={newMethodAcctId}
                  onChange={(e) => setNewMethodAcctId(e.target.value)}
                  className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 font-medium text-[#0d0f14] sm:col-span-4"
                >
                  <option value="">Standalone (Cash / None)</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="Last 4"
                  value={newMethodLast4}
                  onChange={(e) => setNewMethodLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  className="tabular-nums min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-3"
                />
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <input
                  type="text"
                  placeholder="AI aliases (comma-separated, e.g. CSR, Sapphire)"
                  value={newMethodAliases}
                  onChange={(e) => setNewMethodAliases(e.target.value)}
                  className="min-h-[42px] py-2 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAddingMethod(false)}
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

          {activeMethods.length === 0 && !addingMethod ? (
            <div className="px-4 py-8 text-center text-[13.5px] font-medium text-[#6c7385]">
              No active payment methods yet.
            </div>
          ) : (
            activeMethods.map((method) => {
              const linkedAcct = method.financialAccountId
                ? accountById.get(method.financialAccountId)
                : null;
              const replacedFrom = method.replacedFromId
                ? methodById.get(method.replacedFromId)
                : null;

              if (editingMethodId === method.id) {
                return (
                  <form
                    key={method.id}
                    onSubmit={(e) => handleSaveMethod(e, method.id)}
                    className="bg-[var(--bg-chrome)]/40 p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <input
                        type="text"
                        required
                        autoFocus
                        value={editMethodName}
                        onChange={(e) => setEditMethodName(e.target.value)}
                        className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-5"
                      />
                      <select
                        aria-label="Linked financial account"
                        value={editMethodAcctId}
                        onChange={(e) => setEditMethodAcctId(e.target.value)}
                        className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 font-medium text-[#0d0f14] sm:col-span-4"
                      >
                        <option value="">Standalone (Cash / None)</option>
                        {activeAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        placeholder="Last 4"
                        value={editMethodLast4}
                        onChange={(e) =>
                          setEditMethodLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                        }
                        className="tabular-nums min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:col-span-3"
                      />
                    </div>
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <input
                        type="text"
                        placeholder="AI aliases (comma-separated)"
                        value={editMethodAliases}
                        onChange={(e) => setEditMethodAliases(e.target.value)}
                        className="min-h-[42px] py-2 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingMethodId(null)}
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
                  key={method.id}
                  className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                        <CreditCard className="h-4 w-4" strokeWidth={1.75} />
                      </div>
                      <span className="text-[15px] font-semibold text-[#0d0f14]">
                        {method.name}
                      </span>
                      {method.last4 && (
                        <span className="tabular-nums text-[13px] font-medium text-[#6c7385]">
                          •••• {method.last4}
                        </span>
                      )}
                      {linkedAcct ? (
                        <span className="rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[12px] font-medium text-[#6c7385]">
                          {linkedAcct.name}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[12px] font-medium text-[#6c7385]">
                          Standalone
                        </span>
                      )}
                    </div>

                    {(method.aliases.length > 0 || replacedFrom) && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-10 text-[12px] font-medium text-[#6c7385]">
                        {method.aliases.map((alias) => (
                          <span
                            key={alias}
                            className="rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 font-semibold text-[#0d0f14]"
                          >
                            {alias}
                          </span>
                        ))}
                        {replacedFrom && (
                          <span className="tabular-nums text-[#6c7385]">
                            Replaced {replacedFrom.last4 ? `•••• ${replacedFrom.last4}` : replacedFrom.name}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1 pl-10 sm:pl-0">
                    <button
                      type="button"
                      onClick={() => startEditMethod(method)}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14]"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openReplaceDialog(method)}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Replace</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        runMutation(() => setPaymentMethodActiveAction(method.id, false))
                      }
                      aria-label={`Deactivate ${method.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="sr-only sm:not-sr-only">Deactivate</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {inactiveMethods.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowInactiveMethods((v) => !v)}
              className="inline-flex items-center gap-1.5 py-1 text-[12.5px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
            >
              {showInactiveMethods ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span className="tabular-nums">Inactive methods ({inactiveMethods.length})</span>
            </button>

            {showInactiveMethods && (
              <div className="mt-1.5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)]/70 divide-y divide-[var(--border)]">
                {inactiveMethods.map((method) => (
                  <div
                    key={method.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#6c7385]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate line-through">{method.name}</span>
                      {method.last4 && <span className="tabular-nums">•••• {method.last4}</span>}
                    </div>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        runMutation(() => setPaymentMethodActiveAction(method.id, true))
                      }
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

      {/* Financial Accounts */}
      <section aria-labelledby="accounts-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 id="accounts-heading" className="text-[15.5px] font-bold text-[#0d0f14]">
              Financial Accounts
            </h3>
            <span className="tabular-nums rounded-full bg-[var(--bg-chrome)] px-2.5 py-0.5 text-[12.5px] font-semibold text-[#6c7385]">
              {activeAccounts.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAddingAccount((v) => !v);
              setEditingAcctId(null);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#eaecf0] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#0d0f14] transition-colors duration-150 hover:bg-[#f9fafb]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Add account</span>
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] divide-y divide-[var(--border)]">
          {addingAccount && (
            <form
              onSubmit={handleAddAccount}
              className="flex flex-col gap-2.5 bg-[var(--bg-chrome)]/45 p-4 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                required
                autoFocus
                placeholder="Account name (e.g. Chase Sapphire Reserve)"
                value={newAcctName}
                onChange={(e) => setNewAcctName(e.target.value)}
                className="min-h-[42px] py-2 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
              />
              <input
                type="text"
                placeholder="Institution (optional)"
                value={newAcctInst}
                onChange={(e) => setNewAcctInst(e.target.value)}
                className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:w-44"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddingAccount(false)}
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

          {activeAccounts.length === 0 && !addingAccount ? (
            <div className="px-4 py-8 text-center text-[13.5px] font-medium text-[#6c7385]">
              No active financial accounts yet.
            </div>
          ) : (
            activeAccounts.map((acct) => {
              const linkedCount = activeMethods.filter(
                (m) => m.financialAccountId === acct.id
              ).length;

              if (editingAcctId === acct.id) {
                return (
                  <form
                    key={acct.id}
                    onSubmit={(e) => handleSaveAccount(e, acct.id)}
                    className="flex flex-col gap-2.5 bg-[var(--bg-chrome)]/40 p-4 sm:flex-row sm:items-center"
                  >
                    <input
                      type="text"
                      required
                      autoFocus
                      value={editAcctName}
                      onChange={(e) => setEditAcctName(e.target.value)}
                      className="min-h-[42px] py-2 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                    />
                    <input
                      type="text"
                      placeholder="Institution"
                      value={editAcctInst}
                      onChange={(e) => setEditAcctInst(e.target.value)}
                      className="min-h-[42px] py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14] sm:w-44"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingAcctId(null)}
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
                <div
                  key={acct.id}
                  className="flex items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14]">
                      <Landmark className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[15px] font-semibold text-[#0d0f14]">
                          {acct.name}
                        </span>
                        {acct.institution && (
                          <span className="text-[12.5px] font-medium text-[#6c7385]">
                            {acct.institution}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <span className="tabular-nums mr-2 hidden text-[12.5px] font-medium text-[#6c7385] sm:inline">
                      {linkedCount} {linkedCount === 1 ? 'method' : 'methods'}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEditAccount(acct)}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--bg-chrome)] hover:text-[#0d0f14]"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => runMutation(() => setAccountActiveAction(acct.id, false))}
                      aria-label={`Deactivate ${acct.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-[#6c7385] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="sr-only sm:not-sr-only">Deactivate</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {inactiveAccounts.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowInactiveAccounts((v) => !v)}
              className="inline-flex items-center gap-1.5 py-1 text-[12.5px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
            >
              {showInactiveAccounts ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span className="tabular-nums">Inactive accounts ({inactiveAccounts.length})</span>
            </button>

            {showInactiveAccounts && (
              <div className="mt-1.5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)]/70 divide-y divide-[var(--border)]">
                {inactiveAccounts.map((acct) => (
                  <div
                    key={acct.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#6c7385]"
                  >
                    <span className="truncate line-through">{acct.name}</span>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => runMutation(() => setAccountActiveAction(acct.id, true))}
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

      {/* Replace Card Modal (<dialog>) */}
      <dialog
        ref={replaceDialogRef}
        onCancel={(e) => {
          e.preventDefault();
          setReplacingMethod(null);
        }}
        className="m-auto w-[min(460px,calc(100vw-2rem))] rounded-[28px] border border-[var(--border)] bg-[var(--bg-surface)] p-0 text-[var(--ink)] shadow-2xl"
      >
        {replacingMethod && (
          <form onSubmit={handleReplaceCard} className="space-y-4 p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold text-[#0d0f14]">Replace Card</h2>
              <button
                type="button"
                onClick={() => setReplacingMethod(null)}
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f4f6] text-[#0d0f14] hover:bg-[#e5e7eb]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-[13.5px]">
              <div className="flex items-center justify-between rounded-2xl bg-[var(--bg-chrome)] px-3.5 py-2.5 text-[12.5px] font-medium text-[#6c7385]">
                <span>Deactivating</span>
                <span className="tabular-nums font-semibold text-[#0d0f14]">
                  {replacingMethod.name}
                  {replacingMethod.last4 ? ` •••• ${replacingMethod.last4}` : ''}
                </span>
              </div>

              <label className="block space-y-1">
                <span className="text-[12.5px] font-semibold text-[#6c7385]">New card name</span>
                <input
                  type="text"
                  required
                  value={replaceName}
                  onChange={(e) => setReplaceName(e.target.value)}
                  className="min-h-[42px] py-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[12.5px] font-semibold text-[#6c7385]">New last 4</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    autoFocus
                    placeholder="1234"
                    value={replaceLast4}
                    onChange={(e) =>
                      setReplaceLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    className="tabular-nums min-h-[42px] py-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[12.5px] font-semibold text-[#6c7385]">Account</span>
                  <select
                    value={replaceAcctId}
                    onChange={(e) => setReplaceAcctId(e.target.value)}
                    className="min-h-[42px] py-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 font-medium text-[#0d0f14]"
                  >
                    <option value="">Standalone</option>
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[12.5px] font-semibold text-[#6c7385]">
                  AI aliases (comma-separated)
                </span>
                <input
                  type="text"
                  value={replaceAliases}
                  onChange={(e) => setReplaceAliases(e.target.value)}
                  className="min-h-[42px] py-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 font-medium text-[#0d0f14]"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReplacingMethod(null)}
                className="min-h-[40px] rounded-full border border-[#eaecf0] bg-white px-4 text-[13px] font-semibold text-[#6c7385] hover:text-[#0d0f14]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="min-h-[40px] rounded-full bg-[#0d0f14] px-5 text-[13px] font-semibold text-white hover:bg-[#22252e] disabled:opacity-60"
              >
                Replace card
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
