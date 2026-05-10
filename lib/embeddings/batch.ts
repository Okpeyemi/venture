import { defaultVoyageClient, embedTexts, type VoyageInputType } from './voyage';

/** Voyage's per-request limit is 128 inputs (voyage-3). Stay under 100 for safety. */
export const VOYAGE_BATCH_SIZE = 100;

export type BatchProgress = {
  done: number;
  total: number;
  failed: number;
};

/**
 * Embeds a list of texts in batches with exponential-backoff retries on
 * network/5xx/429 errors. Each batch's embeddings are written via `onBatch`
 * before moving to the next — callers can persist partials and resume safely.
 *
 * Returns the total number of successfully embedded items.
 */
export async function embedBatched(
  texts: readonly { id: string; text: string }[],
  onBatch: (batch: { id: string; vec: number[] }[]) => Promise<void>,
  opts: {
    inputType?: VoyageInputType;
    batchSize?: number;
    onProgress?: (p: BatchProgress) => void;
    maxRetriesPerBatch?: number;
  } = {},
): Promise<number> {
  const inputType = opts.inputType ?? 'document';
  const batchSize = opts.batchSize ?? VOYAGE_BATCH_SIZE;
  const maxRetries = opts.maxRetriesPerBatch ?? 4;
  const client = defaultVoyageClient(inputType);

  let done = 0;
  let failed = 0;

  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);

    let attempt = 0;
    while (attempt <= maxRetries) {
      try {
        const vecs = await embedTexts(
          slice.map((s) => s.text),
          client,
        );
        const out = slice.map((s, k) => ({ id: s.id, vec: vecs[k] }));
        await onBatch(out);
        done += slice.length;
        opts.onProgress?.({ done, total: texts.length, failed });
        break;
      } catch (err) {
        attempt++;
        if (attempt > maxRetries) {
          failed += slice.length;
          opts.onProgress?.({ done, total: texts.length, failed });
          // eslint-disable-next-line no-console
          console.error(`[embed] batch ${i}-${i + slice.length} failed permanently:`, err);
          break;
        }
        const delayMs = Math.min(30_000, 500 * 2 ** (attempt - 1));
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  return done;
}
