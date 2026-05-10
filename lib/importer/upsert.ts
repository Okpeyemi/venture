import { adminSupabase } from '@/lib/supabase/admin';
import type { InvestorRow } from './schema';

const BATCH_SIZE = 200;
const PAGE_SIZE = 1000;

export type UpsertStats = {
  inserted: number;
  updated: number;
  skipped: number;
};

/** Fetches every existing investor row, paginated to bypass PostgREST's 1000-row default. */
export async function fetchAllExisting(): Promise<Map<string, Record<string, unknown>>> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const map = new Map<string, Record<string, unknown>>();
  let from = 0;
  while (true) {
    const { data, error } = await sb
      .from('investors')
      .select(
        'id, name, country, type, address, city, website, linkedin, contact_email, contact_phone, description, year_founded, min_ticket_eur, max_ticket_eur, stages, asset_classes, industry_focus, geo_focus, requirements, portfolio, lat, lng, raw',
      )
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as Array<{ name: string; country: string }>;
    if (rows.length === 0) break;
    for (const row of rows) {
      map.set(`${row.name.toLowerCase()}|${row.country}`, row as Record<string, unknown>);
    }
    if (rows.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return map;
}

/**
 * Upserts a batch of investor rows.
 *
 * Dedup key: (lower(name), country). Case-insensitive lookup against the
 * caller-supplied `existingByKey` map. On conflict, non-null new values win
 * for scalars; arrays are merged (set union). Each mutation also writes a
 * row into `investor_changes` for the per-import audit trail.
 *
 * The caller (runImport in pipeline.ts) owns the `existingByKey` map: builds
 * it once via fetchAllExisting() at the start of the run, then passes it to
 * each upsertBatch call. upsertBatch mutates the map after each successful
 * insert so subsequent chunks see the new keys.
 */
export async function upsertBatch(
  rows: InvestorRow[],
  batchId: string,
  existingByKey: Map<string, Record<string, unknown>>,
): Promise<UpsertStats> {
  const stats: UpsertStats = { inserted: 0, updated: 0, skipped: 0 };
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  // Pre-dedup the chunk: drop rows missing country, and collapse intra-chunk
  // duplicates on (lower(name), country). Cross-chunk dedup is handled by the
  // existingByKey map (populated by earlier chunks via the mutation below).
  const dedupedRows: InvestorRow[] = [];
  const chunkSeen = new Set<string>();
  for (const row of rows) {
    if (!row.country) {
      stats.skipped += 1;
      continue;
    }
    const key = `${row.name.toLowerCase()}|${row.country}`;
    if (chunkSeen.has(key)) {
      stats.skipped += 1;
      continue;
    }
    chunkSeen.add(key);
    dedupedRows.push(row);
  }

  for (let i = 0; i < dedupedRows.length; i += BATCH_SIZE) {
    const slice = dedupedRows.slice(i, i + BATCH_SIZE);

    const toInsert: Array<InvestorRow & { imported_from: string }> = [];
    const toUpdate: Array<{
      id: string;
      patch: Partial<InvestorRow>;
      diff: Record<string, { from: unknown; to: unknown }>;
      prev: Record<string, unknown>;
    }> = [];

    for (const row of slice) {
      const key = `${row.name.toLowerCase()}|${row.country}`;
      const existingRow = existingByKey.get(key);
      if (!existingRow) {
        toInsert.push({ ...row, imported_from: batchId });
      } else {
        const { patch, diff } = computeDiff(existingRow, row);
        if (Object.keys(patch).length === 0) continue;
        toUpdate.push({ id: existingRow.id as string, patch, diff, prev: existingRow });
      }
    }

    // Insert new rows + audit
    if (toInsert.length > 0) {
      const { data: inserted, error: insErr } = await sb
        .from('investors')
        .insert(toInsert)
        .select(
          'id, name, country, type, address, city, website, linkedin, contact_email, contact_phone, description, year_founded, min_ticket_eur, max_ticket_eur, stages, asset_classes, industry_focus, geo_focus, requirements, portfolio, lat, lng, raw',
        );
      if (insErr) throw insErr;
      stats.inserted += toInsert.length;

      const insertedRows = (inserted ?? []) as Array<
        Record<string, unknown> & { id: string; name: string; country: string }
      >;
      // Mutate the shared map so subsequent chunks see these new rows.
      for (const row of insertedRows) {
        existingByKey.set(`${row.name.toLowerCase()}|${row.country}`, row);
      }

      const auditsWithIds = insertedRows.map((row) => {
        const idx = toInsert.findIndex((t) => t.name === row.name && t.country === row.country);
        return {
          investor_id: row.id,
          batch_id: batchId,
          change_type: 'created' as const,
          diff: idx === -1 ? {} : (toInsert[idx] as unknown as Record<string, unknown>),
        };
      });
      if (auditsWithIds.length > 0) {
        const { error: auditErr } = await sb.from('investor_changes').insert(auditsWithIds);
        if (auditErr) throw auditErr;
      }
    }

    // Update existing rows + audit
    for (const u of toUpdate) {
      const { error: updErr } = await sb
        .from('investors')
        .update({ ...u.patch, imported_from: batchId, updated_at: new Date().toISOString() })
        .eq('id', u.id);
      if (updErr) throw updErr;
      stats.updated += 1;

      const { error: auditErr } = await sb.from('investor_changes').insert({
        investor_id: u.id,
        batch_id: batchId,
        change_type: 'updated' as const,
        diff: u.diff,
        prev_snapshot: u.prev,
      });
      if (auditErr) throw auditErr;
    }
  }

  return stats;
}

const ARRAY_FIELDS: Array<keyof InvestorRow> = [
  'stages',
  'asset_classes',
  'industry_focus',
  'geo_focus',
  'requirements',
  'portfolio',
];

function computeDiff(
  existing: Record<string, unknown>,
  next: InvestorRow,
): { patch: Partial<InvestorRow>; diff: Record<string, { from: unknown; to: unknown }> } {
  const patch: Record<string, unknown> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  for (const [field, nextVal] of Object.entries(next)) {
    if (field === 'raw' || field === 'name' || field === 'country') continue;
    const prev = existing[field];

    if (ARRAY_FIELDS.includes(field as keyof InvestorRow)) {
      const merged = unionStringArrays(
        Array.isArray(prev) ? (prev as string[]) : [],
        Array.isArray(nextVal) ? (nextVal as string[]) : [],
      );
      if (!arraysEqual(merged, (prev as string[]) ?? [])) {
        patch[field] = merged;
        diff[field] = { from: prev, to: merged };
      }
      continue;
    }

    if (nextVal === null || nextVal === undefined) continue;
    if (prev === nextVal) continue;
    patch[field] = nextVal;
    diff[field] = { from: prev, to: nextVal };
  }

  return { patch: patch as Partial<InvestorRow>, diff };
}

function unionStringArrays(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])];
}

function arraysEqual(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}
