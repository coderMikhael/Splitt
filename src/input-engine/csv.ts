import Papa from 'papaparse';
import { computeConfigHash, type ConfigCatalogForAI, type ExtractResponse, type ExtractedTransaction } from './schema';

export const CSV_MODEL_VERSION = 'csv-deterministic-v1';

const SUMMARY_SKIP_RE = /^(opening|beginning|previous|closing|ending)\s+balance$|^total(\s+balance)?$/i;

/**
 * Parses a currency string (e.g. "$1,234.56", "(45.00)", "-12.3") into integer cents
 * without floating-point arithmetic.
 */
export function parseDollarToCents(raw: string | undefined | null): number | undefined {
  if (!raw) return undefined;
  let s = raw.trim();
  if (!s) return undefined;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  s = s.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;

  const [wholePart, fracPart = ''] = s.split('.');
  const cents = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return undefined;
  return negative ? -cents : cents;
}

/**
 * Normalizes common CSV date formats (YYYY-MM-DD, MM/DD/YYYY, M/D/YY) to ISO YYYY-MM-DD.
 */
export function normalizeCsvDate(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (mdy) {
    const month = mdy[1].padStart(2, '0');
    const day = mdy[2].padStart(2, '0');
    const year = mdy[3].length === 2 ? `20${mdy[3]}` : mdy[3];
    return `${year}-${month}-${day}`;
  }
  return undefined;
}

function pickField(row: Record<string, string>, candidates: string[]): string | undefined {
  const entries = Object.entries(row);
  for (const candidate of candidates) {
    const found = entries.find(([k]) => k.trim().toLowerCase() === candidate);
    if (found && found[1]?.trim()) return found[1].trim();
  }
  return undefined;
}

function inferType(rawType: string | undefined, amountCents: number | undefined, vendor: string | undefined): ExtractedTransaction['type'] {
  if (rawType) {
    const t = rawType.trim().toLowerCase();
    if (t === 'expense' || t === 'debit' || t === 'purchase') return 'Expense';
    if (t === 'income' || t === 'deposit' || t === 'payroll') return 'Income';
    if (t === 'transfer' || t === 'payment') return 'Transfer';
    if (t === 'refund' || t === 'credit') return 'Expense';
  }
  if (vendor && /payment\s*-\s*thank\s*you|autopay|online\s+transfer/i.test(vendor)) {
    return 'Transfer';
  }
  if (amountCents !== undefined) return 'Expense';
  return null;
}

export function extractFromCsv(
  bytes: Uint8Array,
  filename: string,
  config: ConfigCatalogForAI
): ExtractResponse {
  const configHash = computeConfigHash(config);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return {
      ok: false,
      modelVersion: CSV_MODEL_VERSION,
      transactions: [],
      failureReason: `CSV file "${filename}" is not valid UTF-8 text.`,
      configHash,
    };
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return {
      ok: false,
      modelVersion: CSV_MODEL_VERSION,
      transactions: [],
      failureReason: `CSV file "${filename}" is empty.`,
      configHash,
    };
  }

  const parsed = Papa.parse<Record<string, string>>(trimmed, {
    header: true,
    skipEmptyLines: 'greedy',
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    return {
      ok: false,
      modelVersion: CSV_MODEL_VERSION,
      transactions: [],
      failureReason: `Could not parse CSV "${filename}": ${parsed.errors[0]?.message ?? 'invalid format'}.`,
      configHash,
    };
  }

  if (!parsed.meta.fields || parsed.meta.fields.length < 2) {
    return {
      ok: false,
      modelVersion: CSV_MODEL_VERSION,
      transactions: [],
      failureReason: `CSV "${filename}" has no recognizable column headers.`,
      configHash,
    };
  }

  const transactions: ExtractedTransaction[] = [];

  for (const row of parsed.data) {
    const vendor = pickField(row, ['vendor', 'description', 'merchant', 'payee', 'memo', 'name', 'source']);
    if (vendor && SUMMARY_SKIP_RE.test(vendor)) continue;

    const txDate = normalizeCsvDate(pickField(row, ['date', 'transaction date', 'tx_date', 'posted date', 'post date']));
    const rawAmount = pickField(row, ['amount', 'total', 'value']);
    const rawDebit = pickField(row, ['debit', 'withdrawal', 'outflow']);
    const rawCredit = pickField(row, ['credit', 'deposit', 'inflow']);

    let amountCents = parseDollarToCents(rawAmount);
    if (amountCents === undefined) {
      const debit = parseDollarToCents(rawDebit);
      const credit = parseDollarToCents(rawCredit);
      if (debit !== undefined && debit !== 0) amountCents = Math.abs(debit);
      else if (credit !== undefined && credit !== 0) amountCents = -Math.abs(credit);
    }

    if (!vendor && amountCents === undefined && !txDate) continue;

    const rawType = pickField(row, ['type', 'transaction type']);
    const type = inferType(rawType, amountCents, vendor);
    const categoryName = pickField(row, ['category', 'cat']);
    const payerName = pickField(row, ['payer', 'paid by', 'person']);
    const paymentMethodName = pickField(row, ['payment method', 'card', 'account', 'method']);
    const explanationNote = pickField(row, ['note', 'notes', 'comment']);

    const tx: ExtractedTransaction = {
      type,
      ...(txDate ? { txDate } : {}),
      ...(vendor ? { vendorOrSource: vendor } : {}),
      ...(amountCents !== undefined ? { amountCents } : {}),
      ...(categoryName ? { categoryName } : {}),
      ...(payerName || paymentMethodName
        ? {
            payments: [
              {
                ...(payerName ? { payerName } : {}),
                ...(paymentMethodName ? { paymentMethodName } : {}),
                ...(amountCents !== undefined ? { amountCents } : {}),
              },
            ],
          }
        : {}),
      ...(explanationNote ? { explanationNote } : {}),
    };

    transactions.push(tx);
  }

  if (transactions.length === 0) {
    return {
      ok: false,
      modelVersion: CSV_MODEL_VERSION,
      transactions: [],
      failureReason: `CSV "${filename}" contained no extractable transaction rows.`,
      configHash,
    };
  }

  return {
    ok: true,
    modelVersion: CSV_MODEL_VERSION,
    summarySentence: `Imported ${transactions.length} row${transactions.length === 1 ? '' : 's'} from ${filename}.`,
    transactions,
    configHash,
  };
}
