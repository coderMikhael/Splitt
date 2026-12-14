import { extractFromCsv } from './csv';
import { extractWithGemini, type GeminiDeps } from './gemini';
import {
  computeConfigHash,
  MAX_UPLOAD_BYTES,
  type ExtractRequest,
  type ExtractResponse,
} from './schema';

export * from './schema';
export { extractFromCsv, parseDollarToCents, normalizeCsvDate, CSV_MODEL_VERSION } from './csv';
export { extractWithGemini, SYSTEM_INSTRUCTION, clearGeminiConfigCacheForTests } from './gemini';
export type { GeminiClientLike, GeminiDeps } from './gemini';

const SUPPORTED_MIME_TYPES = new Set([
  'text/csv',
  'application/csv',
  'text/plain',
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
]);

export interface ExtractDependencies extends GeminiDeps {}

function isCsvInput(req: ExtractRequest): boolean {
  if (req.inputOrigin === 'CSV') return true;
  if (!req.file) return false;
  const mime = req.file.mimeType.toLowerCase();
  const name = req.file.filename.toLowerCase();
  return mime === 'text/csv' || mime === 'application/csv' || name.endsWith('.csv');
}

/**
 * Stateless Input -> Structured Output extraction engine.
 * Zero DB, storage, auth, Inbox, or Ledger dependencies.
 */
export async function extractInput(
  req: ExtractRequest,
  deps: ExtractDependencies = {}
): Promise<ExtractResponse> {
  const configHash = computeConfigHash(req.config);

  if (!req.text?.trim() && !req.file) {
    return {
      ok: false,
      transactions: [],
      failureReason: 'No text or file provided for extraction.',
      configHash,
    };
  }

  if (req.file) {
    if (req.file.bytes.byteLength === 0) {
      return {
        ok: false,
        transactions: [],
        failureReason: `Uploaded file "${req.file.filename}" is empty.`,
        configHash,
      };
    }

    if (req.file.bytes.byteLength > MAX_UPLOAD_BYTES) {
      return {
        ok: false,
        transactions: [],
        failureReason: `File "${req.file.filename}" exceeds the 10 MB upload limit.`,
        configHash,
      };
    }

    const mime = req.file.mimeType.toLowerCase().split(';')[0].trim();
    if (mime && !SUPPORTED_MIME_TYPES.has(mime)) {
      return {
        ok: false,
        transactions: [],
        failureReason: `Unsupported file type "${req.file.mimeType}" for "${req.file.filename}".`,
        configHash,
      };
    }
  }

  if (isCsvInput(req)) {
    if (!req.file) {
      return {
        ok: false,
        transactions: [],
        failureReason: 'CSV extraction requires a file upload.',
        configHash,
      };
    }
    return extractFromCsv(req.file.bytes, req.file.filename, req.config);
  }

  return extractWithGemini(req, deps);
}
