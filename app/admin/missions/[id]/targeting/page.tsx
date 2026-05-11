import { Suspense } from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { TargetingFilters } from '@/components/targeting-filters';
import { TargetingTable } from '@/components/targeting-table';
import { getMission } from '../../actions';
import { adminSupabase } from '@/lib/supabase/admin';
import { matchMissionCandidates } from '@/lib/missions/match';
import {
  filtersToParams,
  hasAnyFilter,
  paramsToFilters,
} from '@/lib/missions/filters';
import type { TargetingFilters as Filters } from '@/lib/missions/filters';

export const dynamic = 'force-dynamic';

async function getInitiallySelectedIds(missionId: string): Promise<string[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('mission_targets')
    .select('investor_id')
    .eq('mission_id', missionId);
  if (error) throw error;
  return ((data ?? []) as Array<{ investor_id: string }>).map((r) => r.investor_id);
}

export default async function TargetingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const m = await getMission(id);
  if (!m) notFound();

  // First-load hydration: if no searchParams at all and the mission has criteria,
  // redirect to the same URL with mission.target_* encoded as filters.
  const hasAnyParam = Object.keys(sp).length > 0;
  if (!hasAnyParam) {
    const hydrated: Filters = {
      stages: m.raise_stage ? [m.raise_stage as Filters['stages'][number]] : [],
      industries: m.target_industries,
      geographies: m.target_geographies,
      ticketMin: m.target_min_ticket,
      ticketMax: m.target_max_ticket,
      ignoreFilters: false,
      limit: 500,
    };
    if (hasAnyFilter(hydrated)) {
      const qs = filtersToParams(hydrated).toString();
      redirect(`/admin/missions/${id}/targeting?${qs}`);
    }
  }

  // Convert sp → URLSearchParams safely.
  const params2 = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (Array.isArray(v)) {
      for (const x of v) params2.append(k, x);
    } else if (v) {
      params2.set(k, v);
    }
  }
  const filters = paramsToFilters(params2);

  if (!m.pitch_embedded) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">{m.title} · Ciblage</h1>
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          Le pitch n'a pas encore été embeddé. Recharge la page dans quelques secondes, ou va sur{' '}
          <Link href={`/admin/missions/${id}/edit`} className="underline">
            la page Modifier
          </Link>{' '}
          pour le re-déclencher.
        </div>
      </div>
    );
  }

  let rows: Awaited<ReturnType<typeof matchMissionCandidates>> = [];
  let rpcError: string | null = null;
  try {
    rows = await matchMissionCandidates(id, filters);
  } catch (e) {
    rpcError = (e as Error).message;
  }
  const initiallySelectedIds = await getInitiallySelectedIds(id);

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
          <h1 className="mt-2 text-2xl font-semibold">{m.title} · Ciblage</h1>
          <p className="text-muted-foreground">
            {rows.length} candidats · filtres {filters.ignoreFilters ? 'désactivés' : 'actifs'}
          </p>
        </div>
      </div>

      {rpcError && (
        <p className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
          Erreur RPC : {rpcError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
        <Suspense
          fallback={
            <div className="rounded-md border p-4 text-sm text-muted-foreground">
              Chargement filtres…
            </div>
          }
        >
          <TargetingFilters pathname={`/admin/missions/${id}/targeting`} />
        </Suspense>
        <TargetingTable
          missionId={id}
          rows={rows}
          initiallySelectedIds={initiallySelectedIds}
        />
      </div>
    </div>
  );
}
