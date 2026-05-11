import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ShortlistTable, type ShortlistRow } from '@/components/shortlist-table';
import { adminSupabase } from '@/lib/supabase/admin';
import { computeTier } from '@/lib/missions/scoring';
import type { ScoreBreakdown, Tier } from '@/lib/missions/scoring';
import { getMission } from '../../actions';

export const dynamic = 'force-dynamic';

async function listShortlistRows(missionId: string): Promise<ShortlistRow[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('mission_targets')
    .select(
      'id, investor_id, tier, tier_override, score, score_breakdown, consultant_angle, consultant_notes, investors ( name, country, type )',
    )
    .eq('mission_id', missionId)
    .order('score', { ascending: false });
  if (error) throw error;
  return (data as Array<Record<string, unknown>>).map((row) => {
    const inv = (row.investors as Record<string, unknown> | null) ?? {};
    const breakdown = (row.score_breakdown as ScoreBreakdown | null) ?? {
      stage: 0,
      industry: 0,
      geo: 0,
      ticket: 0,
      semantic: 0,
      total: Number(row.score ?? 0),
    };
    const score = Number(row.score ?? 0);
    return {
      id: row.id as string,
      investor_id: row.investor_id as string,
      investor_name: (inv.name as string | null) ?? 'Inconnu',
      investor_country: (inv.country as string | null) ?? null,
      investor_type: (inv.type as string | null) ?? null,
      tier: ((row.tier as number | null) ?? computeTier(score)) as Tier | null,
      tier_override: (row.tier_override as Tier | null) ?? null,
      score,
      score_breakdown: breakdown,
      consultant_angle: (row.consultant_angle as string | null) ?? null,
      consultant_notes: (row.consultant_notes as string | null) ?? null,
    };
  });
}

export default async function ShortlistPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [m, rows] = await Promise.all([getMission(id), listShortlistRows(id)]);
  if (!m) notFound();

  const counts = { 1: 0, 2: 0, 3: 0, none: 0 };
  for (const r of rows) {
    const t = r.tier_override ?? r.tier;
    if (t === 1) counts[1] += 1;
    else if (t === 2) counts[2] += 1;
    else if (t === 3) counts[3] += 1;
    else counts.none += 1;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <Link
            href={`/admin/missions/${id}`}
            className="text-sm text-muted-foreground hover:underline"
          >
            ← Retour à la mission
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{m.title} · Shortlist</h1>
          <p className="text-muted-foreground">
            {rows.length} target{rows.length > 1 ? 's' : ''} · T1 {counts[1]} · T2 {counts[2]} ·
            T3 {counts[3]} · — {counts.none}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={`/admin/missions/${id}/targeting`}>← Modifier la sélection</Link>
        </Button>
      </div>

      <ShortlistTable rows={rows} />
    </div>
  );
}
