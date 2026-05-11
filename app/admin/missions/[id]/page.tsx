import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MissionStatusDropdown } from '@/components/mission-status-badge';
import { RetryEmbedButton } from '@/components/retry-embed-button';
import { Button } from '@/components/ui/button';
import type { MissionStatus } from '@/lib/missions/schema';
import { getMission, updateStatus } from '../actions';

export const dynamic = 'force-dynamic';

export default async function MissionOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = await getMission(id);
  if (!m) notFound();

  const change = async (next: MissionStatus) => {
    'use server';
    await updateStatus(id, next);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <Link href="/admin/missions" className="text-sm text-muted-foreground hover:underline">
            ← Toutes les missions
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{m.title}</h1>
          <p className="text-muted-foreground">
            {m.client_founder_name} · {m.client_startup_name}
          </p>
        </div>
        <MissionStatusDropdown status={m.status} onChange={change} />
      </div>

      {!m.pitch_embedded && (
        <div className="flex items-center justify-between gap-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          <span>
            Le pitch n'est pas encore embeddé. Le matching ne sera pas fiable tant que ce n'est pas
            fait.
          </span>
          <RetryEmbedButton missionId={id} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Stat label="Statut" value={m.status} />
        <Stat label="Stage" value={m.raise_stage ?? '—'} />
        <Stat
          label="Levée"
          value={m.raise_amount_eur ? `${(m.raise_amount_eur / 1_000_000).toFixed(1)}M€` : '—'}
        />
        <Stat label="Industries cibles" value={m.target_industries.join(', ') || '—'} />
        <Stat label="Géographies cibles" value={m.target_geographies.join(', ') || '—'} />
        <Stat
          label="Ticket cible"
          value={
            m.target_min_ticket || m.target_max_ticket
              ? `${m.target_min_ticket ? `${(m.target_min_ticket / 1_000).toLocaleString()}k` : '?'} – ${m.target_max_ticket ? `${(m.target_max_ticket / 1_000).toLocaleString()}k` : '?'} €`
              : '—'
          }
        />
        <Stat
          label="Shortlist"
          value={`${m.shortlist_count} target${m.shortlist_count > 1 ? 's' : ''}`}
        />
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Pitch</h2>
        <p className="whitespace-pre-wrap text-sm">{m.pitch}</p>
      </section>

      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href={`/admin/missions/${id}/edit`}>Modifier</Link>
        </Button>
        <Button asChild>
          <Link href={`/admin/missions/${id}/targeting`}>
            {m.shortlist_count > 0 ? 'Continuer le ciblage' : 'Lancer le ciblage'}
          </Link>
        </Button>
        {m.shortlist_count > 0 && (
          <Button asChild variant="outline">
            <Link href={`/admin/missions/${id}/shortlist`}>Voir la shortlist</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
    </div>
  );
}
