import { describe, expect, it } from 'vitest';
import { createConfigModule } from '@/modules/config';
import { SqliteConfigStore } from '@/modules/config/sqlite-store';
import type { GeminiClientLike } from '@/input-engine';
import { runIntakeExtraction } from './service';

function setupConfig() {
  const store = new SqliteConfigStore(':memory:');
  const mod = createConfigModule(store);
  const kp = mod.getDefaultActor();
  const admin = mod.getAdminSnapshot(kp.id);
  const existingHali = admin.people.find((p) => p.name === 'Hali')!;
  const hali = mod.updatePerson(kp.id, existingHali.id, { aliases: ['Hal'] });
  const groceries = admin.categories.find((c) => c.name === 'Groceries')!;
  const cfg = mod.getConfigSnapshot(kp.id);
  const existingSapphire = cfg.paymentMethods.find((m) => m.name === 'Chase Sapphire');
  const sapphire =
    existingSapphire ??
    mod.createPaymentMethod(kp.id, {
      financialAccountId: cfg.accounts[0]?.id ?? null,
      name: 'Chase Sapphire',
      aliases: ['Sapphire'],
      last4: '4242',
    });
  return { mod, kp, hali, groceries, sapphire };
}

describe('intake service (Config + AI Engine integration)', () => {
  it('pulls active Config catalog, runs Gemini, maps plain names to DB UUIDs, and sets Check 0', async () => {
    const { mod, kp, hali, groceries, sapphire } = setupConfig();

    const mockClient: GeminiClientLike = {
      async generateContent() {
        return JSON.stringify({
          summarySentence: 'Costco, $60.00, paid by KP, split equally between KP and Hali.',
          transactions: [
            {
              type: 'Expense',
              txDate: '2026-03-10',
              vendorOrSource: 'Costco',
              amountCents: 6000,
              categoryName: 'Groceries',
              payments: [{ payerName: 'KP', paymentMethodName: 'Sapphire', amountCents: 6000 }],
              splitNames: [{ personName: 'KP' }, { personName: 'Hal' }],
            },
          ],
        });
      },
    };

    const res = await runIntakeExtraction(
      kp.id,
      { inputOrigin: 'AI', text: 'Costco $60 paid by KP on Sapphire split with Hal', apiKey: 'k' },
      { configModule: mod, engineDeps: { client: mockClient } }
    );

    expect(res.ok).toBe(true);
    expect(res.holdChecks).toEqual([0]);
    expect(res.drafts[0]?.mapped.categoryId).toBe(groceries.id);
    expect(res.drafts[0]?.mapped.payments[0]).toEqual({
      payerPersonId: kp.id,
      paymentMethodId: sapphire.id,
      amountCents: 6000,
    });
    expect(res.drafts[0]?.mapped.splits).toEqual([
      { personId: kp.id },
      { personId: hali.id },
    ]);
    expect(res.drafts[0]?.labels.categoryName).toBe('Groceries');
    expect(res.drafts[0]?.labels.payments[0]?.paymentMethodName).toBe('Chase Sapphire');
  });

  it('flags Check 0 + Check 6 when AI returns last-4-only method or unknown person', async () => {
    const { mod, kp } = setupConfig();

    const mockClient: GeminiClientLike = {
      async generateContent() {
        return JSON.stringify({
          transactions: [
            {
              type: 'Expense',
              txDate: '2026-03-10',
              vendorOrSource: 'Target',
              amountCents: 2500,
              payments: [{ payerName: 'KP', paymentMethodName: '4242', amountCents: 2500 }],
              splitNames: [{ personName: 'Stranger' }],
            },
          ],
        });
      },
    };

    const res = await runIntakeExtraction(
      kp.id,
      { inputOrigin: 'AI', text: 'Target $25 on 4242 split with Stranger', apiKey: 'k' },
      { configModule: mod, engineDeps: { client: mockClient } }
    );

    expect(res.ok).toBe(true);
    // Check 0 (AI), Check 1 (incomplete payment method), Check 2 (no valid split), Check 6 (last-4 + unknown person)
    expect(res.drafts[0]?.holdChecks).toEqual([0, 1, 2, 6]);
  });

  it('processes CSV upload deterministically against live Config allowlist', async () => {
    const { mod, kp, groceries, sapphire } = setupConfig();
    const csv = [
      'Date,Description,Amount,Category,Paid By,Payment Method',
      '2026-03-12,Whole Foods,$34.50,Groceries,KP,Chase Sapphire',
    ].join('\n');

    const res = await runIntakeExtraction(
      kp.id,
      {
        inputOrigin: 'CSV',
        file: { bytes: new TextEncoder().encode(csv), mimeType: 'text/csv', filename: 'wf.csv' },
      },
      { configModule: mod }
    );

    expect(res.ok).toBe(true);
    expect(res.drafts[0]?.mapped.categoryId).toBe(groceries.id);
    expect(res.drafts[0]?.mapped.payments[0]?.paymentMethodId).toBe(sapphire.id);
    // Check 0 (CSV) + Check 2 (no split participants in CSV row)
    expect(res.drafts[0]?.holdChecks).toEqual([0, 2]);
  });
});
