import {
  extractInput,
  type ExtractDependencies,
  type ExtractFileInput,
  type ExtractRequest,
} from '@/input-engine';
import { mapExtractedTransactionToConfig, type MappedTransaction } from '@/lib/config-mapper';
import { getConfigModule, type ConfigModule } from '@/modules/config';

export type HoldCheckCode = 0 | 1 | 2 | 6 | 8;

export interface IntakeDraft {
  mapped: MappedTransaction;
  holdChecks: HoldCheckCode[];
  labels: {
    categoryName?: string;
    payments: Array<{ payerName?: string; paymentMethodName?: string; amountCents?: number }>;
    splitNames: Array<{ personName: string; amountCents?: number }>;
    fromPersonName?: string;
    fromMethodName?: string;
    toPersonName?: string;
    toMethodName?: string;
    receivedInMethodName?: string;
  };
}

export interface IntakeResult {
  ok: boolean;
  inputOrigin: 'AI' | 'CSV';
  modelVersion?: string;
  summarySentence?: string;
  configHash?: string;
  cacheHit?: boolean;
  drafts: IntakeDraft[];
  failureReason?: string;
  holdChecks: HoldCheckCode[];
}

export function evaluateHoldChecks(
  mapped: MappedTransaction,
  inputOrigin: 'AI' | 'CSV'
): HoldCheckCode[] {
  const checks = new Set<HoldCheckCode>();

  // Check 0: Only Manual forms can pass Check 0; AI and CSV always stay in Inbox.
  if (inputOrigin === 'AI' || inputOrigin === 'CSV') {
    checks.add(0);
  }

  // Check 1: Incomplete mandatory fields per SPLITT_SPEC §2.2
  if (mapped.type === null) {
    checks.add(1);
  } else if (mapped.type === 'Expense') {
    const hasCompletePayment = mapped.payments.some(
      (p) => Boolean(p.payerPersonId) && Boolean(p.paymentMethodId)
    );
    if (!mapped.txDate || !mapped.vendorOrSource || mapped.amountCents === undefined || !hasCompletePayment) {
      checks.add(1);
    }
    // Check 2: Expense must have >= 1 split participant
    if (mapped.splits.length === 0) {
      checks.add(2);
    }
  } else if (mapped.type === 'Income') {
    if (
      !mapped.txDate ||
      !mapped.vendorOrSource ||
      mapped.amountCents === undefined ||
      !mapped.receivedInMethodId
    ) {
      checks.add(1);
    }
  } else if (mapped.type === 'Transfer') {
    const isOwnAccount =
      Boolean(mapped.fromPersonId) &&
      Boolean(mapped.toPersonId) &&
      mapped.fromPersonId === mapped.toPersonId;
    if (
      !mapped.txDate ||
      mapped.amountCents === undefined ||
      !mapped.fromPersonId ||
      !mapped.fromPaymentMethodId ||
      !mapped.toPersonId ||
      (isOwnAccount && !mapped.toPaymentMethodId)
    ) {
      checks.add(1);
    }
  }

  // Check 6: Unknown/ambiguous Config match or last-4-only payment method
  if (mapped.triggersCheck6) {
    checks.add(6);
  }

  return [...checks].sort((a, b) => a - b);
}

export async function runIntakeExtraction(
  actorId: string,
  input: {
    inputOrigin?: 'AI' | 'CSV';
    text?: string;
    file?: ExtractFileInput;
    apiKey?: string;
  },
  deps: {
    configModule?: ConfigModule;
    engineDeps?: ExtractDependencies;
  } = {}
): Promise<IntakeResult> {
  const configMod = deps.configModule ?? getConfigModule();
  const catalogForAI = configMod.getCatalogForAI();
  const allowlist = configMod.getActiveAllowlist(actorId);

  const isCsv =
    input.inputOrigin === 'CSV' ||
    Boolean(
      input.file &&
        (input.file.mimeType.toLowerCase().includes('csv') ||
          input.file.filename.toLowerCase().endsWith('.csv'))
    );
  const inputOrigin: 'AI' | 'CSV' = isCsv ? 'CSV' : 'AI';

  const extractReq: ExtractRequest = {
    inputOrigin,
    text: input.text,
    file: input.file,
    config: catalogForAI,
    apiKey: input.apiKey,
  };

  const res = await extractInput(extractReq, deps.engineDeps);

  if (!res.ok) {
    return {
      ok: false,
      inputOrigin,
      modelVersion: res.modelVersion,
      configHash: res.configHash,
      cacheHit: res.cacheHit,
      drafts: [],
      failureReason: res.failureReason ?? 'Extraction failed.',
      holdChecks: [8],
    };
  }

  const peopleById = new Map(allowlist.people.map((p) => [p.id, p.name]));
  const catsById = new Map(allowlist.categories.map((c) => [c.id, c.name]));
  const methodsById = new Map(allowlist.paymentMethods.map((m) => [m.id, m.name]));

  const drafts: IntakeDraft[] = res.transactions.map((tx) => {
    const mapped = mapExtractedTransactionToConfig(tx, allowlist);
    const holdChecks = evaluateHoldChecks(mapped, inputOrigin);
    return {
      mapped,
      holdChecks,
      labels: {
        categoryName: mapped.categoryId ? catsById.get(mapped.categoryId) : undefined,
        payments: mapped.payments.map((p) => ({
          payerName: p.payerPersonId ? peopleById.get(p.payerPersonId) : undefined,
          paymentMethodName: p.paymentMethodId ? methodsById.get(p.paymentMethodId) : undefined,
          amountCents: p.amountCents,
        })),
        splitNames: mapped.splits.map((s) => ({
          personName: peopleById.get(s.personId) ?? s.personId,
          amountCents: s.amountCents,
        })),
        fromPersonName: mapped.fromPersonId ? peopleById.get(mapped.fromPersonId) : undefined,
        fromMethodName: mapped.fromPaymentMethodId
          ? methodsById.get(mapped.fromPaymentMethodId)
          : undefined,
        toPersonName: mapped.toPersonId ? peopleById.get(mapped.toPersonId) : undefined,
        toMethodName: mapped.toPaymentMethodId
          ? methodsById.get(mapped.toPaymentMethodId)
          : undefined,
        receivedInMethodName: mapped.receivedInMethodId
          ? methodsById.get(mapped.receivedInMethodId)
          : undefined,
      },
    };
  });

  const topChecks = new Set<HoldCheckCode>();
  drafts.forEach((d) => d.holdChecks.forEach((c) => topChecks.add(c)));

  return {
    ok: true,
    inputOrigin,
    modelVersion: res.modelVersion,
    summarySentence: res.summarySentence,
    configHash: res.configHash,
    cacheHit: res.cacheHit,
    drafts,
    holdChecks: [...topChecks].sort((a, b) => a - b),
  };
}
