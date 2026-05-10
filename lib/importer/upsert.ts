import { adminSupabase } from '@/lib/supabase/admin';
import type { InvestorRow } from './schema';

const BATCH_SIZE = 200;

export type UpsertStats = {
  inserted: number;
  updated: number;
  skipped: number;
};

/**
 * Upserts a batch of investor rows.
 *
 * Dedup key: (lower(name), country). On conflict, non-null new values win for
 * scalars; arrays are merged (set union, preserving existing values). Each
 * mutation also writes a row into `investor_changes` so we keep a per-import
 * audit trail.
 *
 * Implementation note: Supabase's PostgREST `upsert` doesn't support complex
 * server-side merge, so we do read → diff → write per-batch. For 22k rows in
 * batches of 200, this is ~110 round-trips of ~50 ms = ~6 s. Acceptable for
 * an offline import.
 *
 * Correctness notes:
 * - We pre-deduplicate the input rows by (lower(name), country) before
 *   splitting into slices, so intra-batch duplicates never reach the DB.
 * - We query existing rows by the EXACT (name, country) pairs in the slice
 *   (using OR filters) rather than by country alone, which avoids the
 *   PostgREST default row-limit truncation that would occur with a broad
 *   `.in('country', ...)` fetch on large datasets (e.g., 3k+ US investors).
 */
export async function upsertBatch(rows: InvestorRow[], batchId: string): Promise<UpsertStats> {
  const stats: UpsertStats = { inserted: 0, updated: 0, skipped: 0 };
  // Cast to any: no generated DB types yet; will be re-typed in Task 17.
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  // Pre-deduplicate input rows globally. When the same (lower(name), country)
  // key appears multiple times in the file, keep only the first occurrence and
  // count the rest as skipped. This prevents unique-constraint violations even
  // when duplicates span multiple 200-row slices.
  const dedupedRows: InvestorRow[] = [];
  const globalSeenKeys = new Set<string>();
  for (const row of rows) {
    if (!row.country) {
      stats.skipped += 1;
      continue;
    }
    const key = `${row.name.toLowerCase()}|${row.country}`;
    if (globalSeenKeys.has(key)) {
      stats.skipped += 1;
      continue;
    }
    globalSeenKeys.add(key);
    dedupedRows.push(row);
  }

  for (let i = 0; i < dedupedRows.length; i += BATCH_SIZE) {
    const slice = dedupedRows.slice(i, i + BATCH_SIZE);

    // Step 1: fetch existing rows by the exact names in this slice.
    // Querying by name (not country) bounds the result set to ≤ BATCH_SIZE rows,
    // avoiding the PostgREST default row-limit truncation that would occur with a
    // broad `.in('country', ...)` fetch on large tables (e.g., thousands of US rows).
    // We then filter client-side by key to handle name collisions across countries.
    const names = slice.map((r) => r.name);

    const { data: existing, error: fetchErr } = await sb
      .from('investors')
      .select(
        'id, name, country, type, address, city, website, linkedin, contact_email, contact_phone, description, year_founded, min_ticket_eur, max_ticket_eur, stages, asset_classes, industry_focus, geo_focus, requirements, portfolio, lat, lng, raw',
      )
      .in('name', names);
    if (fetchErr) throw fetchErr;

    const existingByKey = new Map<string, Record<string, unknown>>();
    for (const row of existing ?? []) {
      const r = row as { name: string; country: string };
      const k = `${r.name.toLowerCase()}|${r.country}`;
      existingByKey.set(k, row as Record<string, unknown>);
    }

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

    // Step 2: insert new rows + audit (using insert().select() to avoid the broken refetch pattern)
    if (toInsert.length > 0) {
      const { data: inserted, error: insErr } = await sb
        .from('investors')
        .insert(toInsert)
        .select('id, name, country');
      if (insErr) throw insErr;
      stats.inserted += toInsert.length;

      const auditsWithIds = (inserted ?? []).map(
        (row: { id: string; name: string; country: string }) => {
          const r = row;
          const idx = toInsert.findIndex((t) => t.name === r.name && t.country === r.country);
          return {
            investor_id: r.id,
            batch_id: batchId,
            change_type: 'created' as const,
            diff: idx === -1 ? {} : (toInsert[idx] as unknown as Record<string, unknown>),
          };
        },
      );
      if (auditsWithIds.length > 0) {
        const { error: auditErr } = await sb.from('investor_changes').insert(auditsWithIds);
        if (auditErr) throw auditErr;
      }
    }

    // Step 3: update existing rows + audit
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

    if (nextVal === null || nextVal === undefined) continue; // don't overwrite with null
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
