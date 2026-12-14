import { createHash } from 'node:crypto';
import { Type, type Schema } from '@google/genai';
import { z } from 'zod';

export const GEMINI_MODEL = 'gemini-2.5-flash';
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB per SPLITT_SPEC §5.3
export const GEMINI_TIMEOUT_MS = 30_000; // 30s per SPLITT_SPEC §5.3

export interface ConfigCatalogForAI {
  people: { name: string; handle?: string; aliases: string[]; displayOrder?: number }[];
  categories: string[];
  paymentMethods: { ownerName: string; name: string; accountName?: string | null; aliases: string[] }[];
}

export interface ExtractFileInput {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}

export interface ExtractRequest {
  inputOrigin: 'AI' | 'CSV';
  text?: string;
  file?: ExtractFileInput;
  config: ConfigCatalogForAI;
  apiKey?: string;
}

export interface ExtractedPayment {
  payerName?: string;
  paymentMethodName?: string;
  amountCents?: number;
}

export interface ExtractedSplit {
  personName: string;
  amountCents?: number;
}

export interface ExtractedItem {
  description: string;
  quantity?: number;
  amountCents: number;
}

export interface ExtractedTransaction {
  type: 'Expense' | 'Income' | 'Transfer' | null;
  txDate?: string;
  vendorOrSource?: string;
  amountCents?: number;
  categoryName?: string;
  payments?: ExtractedPayment[];
  splitNames?: ExtractedSplit[];
  items?: ExtractedItem[];
  fromName?: string;
  fromPaymentMethodName?: string;
  toName?: string;
  toPaymentMethodName?: string;
  receivedInMethodName?: string;
  explanationNote?: string;
  pageNumber?: number;
}

export interface ExtractResponse {
  ok: boolean;
  modelVersion?: string;
  summarySentence?: string;
  transactions: ExtractedTransaction[];
  failureReason?: string;
  configHash?: string;
  cacheHit?: boolean;
}

export const ConfigCatalogForAISchema = z.object({
  people: z.array(
    z.object({
      name: z.string(),
      handle: z.string().optional(),
      aliases: z.array(z.string()),
      displayOrder: z.number().int().optional(),
    })
  ),
  categories: z.array(z.string()),
  paymentMethods: z.array(
    z.object({
      ownerName: z.string(),
      name: z.string(),
      accountName: z.string().nullable().optional(),
      aliases: z.array(z.string()),
    })
  ),
});

export const ExtractedTransactionSchema: z.ZodType<ExtractedTransaction> = z.object({
  type: z.enum(['Expense', 'Income', 'Transfer']).nullable(),
  txDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
    .optional(),
  vendorOrSource: z.string().optional(),
  amountCents: z.number().int().optional(),
  categoryName: z.string().optional(),
  payments: z
    .array(
      z.object({
        payerName: z.string().optional(),
        paymentMethodName: z.string().optional(),
        amountCents: z.number().int().optional(),
      })
    )
    .optional(),
  splitNames: z
    .array(
      z.object({
        personName: z.string(),
        amountCents: z.number().int().optional(),
      })
    )
    .optional(),
  items: z
    .array(
      z.object({
        description: z.string(),
        quantity: z.number().optional(),
        amountCents: z.number().int(),
      })
    )
    .optional(),
  fromName: z.string().optional(),
  fromPaymentMethodName: z.string().optional(),
  toName: z.string().optional(),
  toPaymentMethodName: z.string().optional(),
  receivedInMethodName: z.string().optional(),
  explanationNote: z.string().optional(),
  pageNumber: z.number().int().positive().optional(),
});

export const GeminiExtractionPayloadSchema = z.object({
  summarySentence: z.string().optional(),
  transactions: z.array(ExtractedTransactionSchema),
});

export const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summarySentence: { type: Type.STRING, nullable: true },
    transactions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: ['Expense', 'Income', 'Transfer'],
            nullable: true,
          },
          txDate: { type: Type.STRING, nullable: true },
          vendorOrSource: { type: Type.STRING, nullable: true },
          amountCents: { type: Type.INTEGER, nullable: true },
          categoryName: { type: Type.STRING, nullable: true },
          payments: {
            type: Type.ARRAY,
            nullable: true,
            items: {
              type: Type.OBJECT,
              properties: {
                payerName: { type: Type.STRING, nullable: true },
                paymentMethodName: { type: Type.STRING, nullable: true },
                amountCents: { type: Type.INTEGER, nullable: true },
              },
            },
          },
          splitNames: {
            type: Type.ARRAY,
            nullable: true,
            items: {
              type: Type.OBJECT,
              properties: {
                personName: { type: Type.STRING },
                amountCents: { type: Type.INTEGER, nullable: true },
              },
              required: ['personName'],
            },
          },
          items: {
            type: Type.ARRAY,
            nullable: true,
            items: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                quantity: { type: Type.NUMBER, nullable: true },
                amountCents: { type: Type.INTEGER },
              },
              required: ['description', 'amountCents'],
            },
          },
          fromName: { type: Type.STRING, nullable: true },
          fromPaymentMethodName: { type: Type.STRING, nullable: true },
          toName: { type: Type.STRING, nullable: true },
          toPaymentMethodName: { type: Type.STRING, nullable: true },
          receivedInMethodName: { type: Type.STRING, nullable: true },
          explanationNote: { type: Type.STRING, nullable: true },
          pageNumber: { type: Type.INTEGER, nullable: true },
        },
        required: ['type'],
      },
    },
  },
  required: ['transactions'],
};

/**
 * Deterministic SHA-256 hash of active ConfigCatalogForAI so callers and
 * Gemini context caching can skip re-sending unchanged config snapshots.
 */
export function computeConfigHash(config: ConfigCatalogForAI): string {
  const canonical = {
    people: [...config.people]
      .map((p) => ({
        name: p.name.trim(),
        handle: p.handle?.trim() ?? '',
        aliases: [...p.aliases].map((a) => a.trim()).sort(),
        displayOrder: p.displayOrder ?? 0,
      }))
      .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name)),
    categories: [...config.categories].map((c) => c.trim()).sort(),
    paymentMethods: [...config.paymentMethods]
      .map((m) => ({
        ownerName: m.ownerName.trim(),
        name: m.name.trim(),
        accountName: m.accountName?.trim() ?? '',
        aliases: [...m.aliases].map((a) => a.trim()).sort(),
      }))
      .sort((a, b) => a.ownerName.localeCompare(b.ownerName) || a.name.localeCompare(b.name)),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 16);
}
