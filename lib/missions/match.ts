import { adminSupabase } from '@/lib/supabase/admin';
import type { TargetingFilters } from './filters';
import type { ScoreBreakdown, Tier } from './scoring';
import { computeTier } from './scoring';

export type MatchedCandidate = {
  investor_id: string;
  total_score: number;
  stage_score: number;
  industry_score: number;
  geo_score: number;
  ticket_score: number;
  semantic_score: number;
  tier: Tier | null;
};

export type MatchedRow = MatchedCandidate & {
  name: string;
  type: string | null;
  city: string | null;
  country: string | null;
  stages: string[];
  industry_focus: string[];
  geo_focus: string[];
  min_ticket_eur: number | null;
  max_ticket_eur: number | null;
};

const INVESTOR_COLS =
  'id, name, type, city, country, stages, industry_focus, geo_focus, min_ticket_eur, max_ticket_eur';

/**
 * Calls the match_mission_candidates RPC and joins the result with the investors table
 * (in two queries — RPC for ranking, then a single .in() lookup for display columns).
 *
 * The mission MUST have pitch_embedding set; otherwise the RPC throws.
 */
export async function matchMissionCandidates(
  missionId: string,
  filters: TargetingFilters,
): Promise<MatchedRow[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  const { data: ranked, error: rpcErr } = await sb.rpc('match_mission_candidates', {
    p_mission_id: missionId,
    p_ignore_filters: filters.ignoreFilters,
    p_limit: filters.limit,
  });
  if (rpcErr) throw rpcErr;
  const rows = (ranked ?? []) as Array<Omit<MatchedCandidate, 'tier'>>;
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.investor_id);
  // Batch the .in() lookup: 500 UUIDs in a single query exceeds the URL length
  // limit of the PostgREST gateway. 100-per-batch keeps each request well under
  // ~4KB and runs the 5 batches in parallel.
  const BATCH = 100;
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += BATCH) batches.push(ids.slice(i, i + BATCH));
  const byId = new Map<string, Record<string, unknown>>();
  await Promise.all(
    batches.map(async (batch) => {
      const { data: investors, error: invErr } = await sb
        .from('investors')
        .select(INVESTOR_COLS)
        .in('id', batch);
      if (invErr) throw invErr;
      for (const inv of investors as Array<Record<string, unknown>>) {
        byId.set(inv.id as string, inv);
      }
    }),
  );

  return rows
    .map((r) => {
      const inv = byId.get(r.investor_id);
      if (!inv) return null;
      return {
        ...r,
        tier: computeTier(Number(r.total_score)),
        name: inv.name as string,
        type: (inv.type as string | null) ?? null,
        city: (inv.city as string | null) ?? null,
        country: (inv.country as string | null) ?? null,
        stages: (inv.stages as string[] | null) ?? [],
        industry_focus: (inv.industry_focus as string[] | null) ?? [],
        geo_focus: (inv.geo_focus as string[] | null) ?? [],
        min_ticket_eur: (inv.min_ticket_eur as number | null) ?? null,
        max_ticket_eur: (inv.max_ticket_eur as number | null) ?? null,
      } as MatchedRow;
    })
    .filter((x): x is MatchedRow => x !== null);
}

export function buildScoreBreakdown(c: MatchedCandidate): ScoreBreakdown {
  return {
    stage: Number(c.stage_score),
    industry: Number(c.industry_score),
    geo: Number(c.geo_score),
    ticket: Number(c.ticket_score),
    semantic: Number(c.semantic_score),
    total: Number(c.total_score),
  };
}
