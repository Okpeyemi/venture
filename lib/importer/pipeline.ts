import path from 'node:path';
import { embedBatched } from '@/lib/embeddings/batch';
import { adminSupabase } from '@/lib/supabase/admin';
import { geocode } from './geo/lookup';
import { normalizeRow } from './normalize';
import { parseXlsx, sha256File } from './parse';
import { type InvestorRow, InvestorRowSchema } from './schema';
import { fetchAllExisting, type UpsertStats, upsertBatch } from './upsert';

export type PipelineEvent =
  | { type: 'started'; filename: string; batchId: string }
  | { type: 'parse-progress'; rowsParsed: number }
  | { type: 'upsert-progress'; processed: number; total: number; stats: UpsertStats }
  | { type: 'embed-progress'; done: number; total: number; failed: number }
  | { type: 'finished'; stats: UpsertStats; embedded: number; durationMs: number }
  | { type: 'error'; message: string };

const PARSE_BATCH = 1000;
const UPSERT_CHUNK = 1000;
const MIN_DESCRIPTION_LENGTH = 30;

/**
 * Runs the full import pipeline for a single file. Yields progress events.
 * Idempotent: if the file's sha256 matches an existing import_batches row,
 * yields { type: 'error', message: 'already-imported' } and stops.
 */
export async function* runImport(
  filePath: string,
  opts: { force?: boolean } = {},
): AsyncGenerator<PipelineEvent, void, unknown> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client; will be re-typed when supabase Database types are generated
  const sb = adminSupabase() as any;
  const filename = path.basename(filePath);
  const fileHash = sha256File(filePath);
  const startedAt = Date.now();

  if (!opts.force) {
    const { data: existingBatch } = await sb
      .from('import_batches')
      .select('id')
      .eq('file_hash', fileHash)
      .maybeSingle();
    if (existingBatch) {
      yield {
        type: 'error',
        message: `File ${filename} (sha256 ${fileHash.slice(0, 12)}…) already imported.`,
      };
      return;
    }
  }

  const { data: batch, error: batchErr } = await sb
    .from('import_batches')
    .insert({ filename, file_hash: fileHash })
    .select('id')
    .single();
  if (batchErr || !batch) {
    yield {
      type: 'error',
      message: `Failed to create batch row: ${batchErr?.message ?? 'unknown'}`,
    };
    return;
  }
  const batchId = (batch as { id: string }).id;
  yield { type: 'started', filename, batchId };

  // Phase 1: parse + normalize + geocode in memory (~22k rows × ~1 KB = ~22 MB OK)
  const buffer: InvestorRow[] = [];
  let rowsParsed = 0;
  let parseErrors = 0;

  for await (const raw of parseXlsx(filePath)) {
    rowsParsed++;
    try {
      const normalized = normalizeRow(raw);
      const validated = InvestorRowSchema.parse(normalized);
      const ll = geocode(validated.city, validated.country ?? null);
      validated.lat = ll?.lat ?? null;
      validated.lng = ll?.lng ?? null;
      buffer.push(validated);
    } catch {
      parseErrors++;
    }
    if (rowsParsed % PARSE_BATCH === 0) {
      yield { type: 'parse-progress', rowsParsed };
    }
  }
  yield { type: 'parse-progress', rowsParsed };

  // Phase 2: upsert. Fetch all existing rows once (paginated) so each chunk
  // can do O(1) case-insensitive lookups against a shared map.
  const existingByKey = await fetchAllExisting();
  const overallStats: UpsertStats = { inserted: 0, updated: 0, skipped: parseErrors };
  for (let i = 0; i < buffer.length; i += UPSERT_CHUNK) {
    const chunk = buffer.slice(i, i + UPSERT_CHUNK);
    const stats = await upsertBatch(chunk, batchId, existingByKey);
    overallStats.inserted += stats.inserted;
    overallStats.updated += stats.updated;
    overallStats.skipped += stats.skipped;
    yield {
      type: 'upsert-progress',
      processed: i + chunk.length,
      total: buffer.length,
      stats: overallStats,
    };
  }

  // Update the batch row with final counts
  await sb
    .from('import_batches')
    .update({
      row_count: rowsParsed,
      inserted_count: overallStats.inserted,
      updated_count: overallStats.updated,
      skipped_count: overallStats.skipped,
    })
    .eq('id', batchId);

  // Phase 3: embeddings for any investor whose description is set and emb is null.
  // FIX: the original spec used `.gt('length(description)', 30)` which Supabase JS
  // doesn't support (it tries to filter on a column literally named that). The
  // JS-side filter below enforces the length constraint correctly.
  const { data: needsEmbedding } = await sb
    .from('investors')
    .select('id, description')
    .is('description_emb', null)
    .not('description', 'is', null);

  const targets = (needsEmbedding ?? [])
    .map((r: unknown) => r as { id: string; description: string })
    .filter(
      (r: { description: string | null }) =>
        !!r.description && r.description.length > MIN_DESCRIPTION_LENGTH,
    );

  if (targets.length === 0) {
    yield {
      type: 'finished',
      stats: overallStats,
      embedded: 0,
      durationMs: Date.now() - startedAt,
    };
    return;
  }

  let embedded = 0;
  let pendingProgress: { done: number; total: number; failed: number } | null = null;

  // Concurrency cap on per-row UPDATEs. Higher = faster but risks Supabase
  // connection-pool exhaustion. 10 keeps each batch under 1s wall-clock.
  const PERSIST_CONCURRENCY = 10;
  const persistAndCount = async (batchOut: { id: string; vec: number[] }[]) => {
    for (let i = 0; i < batchOut.length; i += PERSIST_CONCURRENCY) {
      const wave = batchOut.slice(i, i + PERSIST_CONCURRENCY);
      await Promise.all(
        wave.map(({ id, vec }) =>
          sb.from('investors').update({ description_emb: vec }).eq('id', id),
        ),
      );
    }
    embedded += batchOut.length;
    pendingProgress = { done: embedded, total: targets.length, failed: 0 };
  };

  // Process one Voyage batch at a time so we can yield between them.
  const VOYAGE_BATCH = 100;
  for (let i = 0; i < targets.length; i += VOYAGE_BATCH) {
    const slice = targets.slice(i, i + VOYAGE_BATCH);
    await embedBatched(
      slice.map((t: { id: string; description: string }) => ({ id: t.id, text: t.description })),
      persistAndCount,
    );
    if (pendingProgress) {
      yield {
        type: 'embed-progress',
        ...(pendingProgress as { done: number; total: number; failed: number }),
      };
      pendingProgress = null;
    }
  }

  yield {
    type: 'finished',
    stats: overallStats,
    embedded,
    durationMs: Date.now() - startedAt,
  };
}
