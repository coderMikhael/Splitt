import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearGeminiConfigCacheForTests,
  computeConfigHash,
  extractInput,
  MAX_UPLOAD_BYTES,
  parseDollarToCents,
  type ConfigCatalogForAI,
  type GeminiClientLike,
} from './index';

const sampleConfig: ConfigCatalogForAI = {
  people: [
    { name: 'KP', handle: '@KP', aliases: ['Khilan'], displayOrder: 1 },
    { name: 'Hali', handle: '@Hali', aliases: [], displayOrder: 2 },
  ],
  categories: ['Groceries', 'Dining'],
  paymentMethods: [
    { ownerName: 'KP', name: 'Chase Sapphire', accountName: 'Chase', aliases: ['Sapphire'] },
    { ownerName: 'Hali', name: 'Amex Gold', accountName: 'Amex', aliases: [] },
  ],
};

describe('input-engine purity boundary', () => {
  it('contains zero database, storage, auth, or Next.js imports', () => {
    const dir = __dirname;
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    const forbidden = /@\/db|@\/modules|@\/lib|better-sqlite3|next\//;
    for (const file of files) {
      const content = readFileSync(join(dir, file), 'utf8');
      expect(content, `${file} must remain stateless`).not.toMatch(forbidden);
    }
  });
});

describe('CSV deterministic extractor', () => {
  it('parses dollar amounts into integer cents without floating-point drift', () => {
    expect(parseDollarToCents('$1,234.56')).toBe(123456);
    expect(parseDollarToCents('-$10.50')).toBe(-1050);
    expect(parseDollarToCents('(45.00)')).toBe(-4500);
    expect(parseDollarToCents('19.9')).toBe(1990);
    expect(parseDollarToCents('invalid')).toBeUndefined();
  });

  it('extracts valid rows and skips opening/closing balance summary rows', async () => {
    const csv = [
      'Date,Description,Amount,Category,Paid By,Payment Method',
      '03/01/2026,Opening Balance,$500.00,,,',
      '2026-03-02,Trader Joes,$42.19,Groceries,KP,Chase Sapphire',
      '03/03/2026,Target Refund,-$12.50,Groceries,KP,Chase Sapphire',
      '03/31/2026,Closing Balance,$470.31,,,',
    ].join('\n');

    const res = await extractInput({
      inputOrigin: 'CSV',
      file: {
        bytes: new TextEncoder().encode(csv),
        mimeType: 'text/csv',
        filename: 'march.csv',
      },
      config: sampleConfig,
    });

    expect(res.ok).toBe(true);
    expect(res.transactions).toHaveLength(2);
    expect(res.transactions[0]).toMatchObject({
      type: 'Expense',
      txDate: '2026-03-02',
      vendorOrSource: 'Trader Joes',
      amountCents: 4219,
      categoryName: 'Groceries',
      payments: [{ payerName: 'KP', paymentMethodName: 'Chase Sapphire', amountCents: 4219 }],
    });
    expect(res.transactions[1]?.amountCents).toBe(-1250);
  });

  it('fails safely into Check 8 on empty or corrupted CSV', async () => {
    const res = await extractInput({
      inputOrigin: 'CSV',
      file: {
        bytes: new TextEncoder().encode('   '),
        mimeType: 'text/csv',
        filename: 'broken.csv',
      },
      config: sampleConfig,
    });

    expect(res.ok).toBe(false);
    expect(res.transactions).toEqual([]);
    expect(res.failureReason).toBeTruthy();
  });
});

describe('Gemini AI extractor', () => {
  beforeEach(() => {
    clearGeminiConfigCacheForTests();
  });

  it('rejects files larger than 10 MB under Check 8', async () => {
    const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    const res = await extractInput({
      inputOrigin: 'AI',
      file: { bytes: oversized, mimeType: 'application/pdf', filename: 'huge.pdf' },
      config: sampleConfig,
    });

    expect(res.ok).toBe(false);
    expect(res.failureReason).toContain('10 MB');
  });

  it('retries once on transient timeout/network errors and validates Zod schema', async () => {
    let calls = 0;
    const mockClient: GeminiClientLike = {
      async generateContent() {
        calls++;
        if (calls === 1) throw new Error('503 Service Unavailable');
        return JSON.stringify({
          summarySentence: 'Costco, $50.00, paid by KP, split equally between KP and Hali.',
          transactions: [
            {
              type: 'Expense',
              txDate: '2026-03-05',
              vendorOrSource: 'Costco',
              amountCents: 5000,
              categoryName: 'Groceries',
              payments: [{ payerName: 'KP', paymentMethodName: 'Chase Sapphire', amountCents: 5000 }],
              splitNames: [{ personName: 'KP' }, { personName: 'Hali' }],
            },
          ],
        });
      },
    };

    const res = await extractInput(
      {
        inputOrigin: 'AI',
        text: 'Costco $50 paid by KP on Sapphire split with Hali',
        config: sampleConfig,
        apiKey: 'test-key',
      },
      { client: mockClient }
    );

    expect(calls).toBe(2);
    expect(res.ok).toBe(true);
    expect(res.transactions[0]?.amountCents).toBe(5000);
  });

  it('recovers safely into Check 8 when Gemini returns malformed JSON', async () => {
    const mockClient: GeminiClientLike = {
      async generateContent() {
        return '{"transactions": [{"type": "Expense"'; // truncated
      },
    };

    const res = await extractInput(
      {
        inputOrigin: 'AI',
        text: 'Dinner $20',
        config: sampleConfig,
        apiKey: 'test-key',
      },
      { client: mockClient }
    );

    expect(res.ok).toBe(false);
    expect(res.transactions).toEqual([]);
    expect(res.failureReason).toContain('malformed');
  });

  it('reuses cached config context when unchanged and invalidates when config updates', async () => {
    const createCacheSpy = vi.fn(async () => 'cachedContents/cfg-1');
    const generateSpy = vi.fn(async () =>
      JSON.stringify({ transactions: [{ type: 'Expense', amountCents: 1000 }] })
    );

    const mockClient: GeminiClientLike = {
      createCachedConfig: createCacheSpy,
      generateContent: generateSpy,
    };

    const r1 = await extractInput(
      { inputOrigin: 'AI', text: 'Coffee $10', config: sampleConfig, apiKey: 'k1' },
      { client: mockClient }
    );
    const r2 = await extractInput(
      { inputOrigin: 'AI', text: 'Lunch $10', config: sampleConfig, apiKey: 'k1' },
      { client: mockClient }
    );

    expect(r1.cacheHit).toBe(false);
    expect(r2.cacheHit).toBe(true);
    expect(createCacheSpy).toHaveBeenCalledTimes(1);

    const updatedConfig: ConfigCatalogForAI = {
      ...sampleConfig,
      categories: [...sampleConfig.categories, 'Travel'],
    };
    expect(computeConfigHash(updatedConfig)).not.toBe(computeConfigHash(sampleConfig));

    const r3 = await extractInput(
      { inputOrigin: 'AI', text: 'Uber $10', config: updatedConfig, apiKey: 'k1' },
      { client: mockClient }
    );
    expect(r3.cacheHit).toBe(false);
    expect(createCacheSpy).toHaveBeenCalledTimes(2);
  });
});
