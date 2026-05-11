import Link from 'next/link';
import { MissionStatusBadge } from '@/components/mission-status-badge';
import { Button } from '@/components/ui/button';
import { listMissions } from './actions';

export const dynamic = 'force-dynamic';

export default async function MissionsPage() {
  const missions = await listMissions();

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Missions</h1>
          <p className="text-muted-foreground">
            {missions.length} mandat{missions.length > 1 ? 's' : ''} de fundraising.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/missions/new">+ Nouvelle mission</Link>
        </Button>
      </div>

      {missions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune mission pour l'instant.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2">Mission</th>
              <th className="pb-2">Client</th>
              <th className="pb-2">Stage</th>
              <th className="pb-2">Statut</th>
              <th className="pb-2 text-right">Créée</th>
            </tr>
          </thead>
          <tbody>
            {missions.map((m) => (
              <tr key={m.id} className="border-t">
                <td className="py-2">
                  <Link href={`/admin/missions/${m.id}`} className="font-medium hover:underline">
                    {m.title}
                  </Link>
                  {!m.pitch_embedded && (
                    <span className="ml-2 text-xs text-amber-600">embedding manquant</span>
                  )}
                </td>
                <td className="py-2 text-muted-foreground">
                  {m.client_founder_name} · {m.client_startup_name}
                </td>
                <td className="py-2 text-muted-foreground">{m.raise_stage ?? '—'}</td>
                <td className="py-2">
                  <MissionStatusBadge status={m.status} />
                </td>
                <td className="py-2 text-right text-xs text-muted-foreground">
                  {new Date(m.created_at).toLocaleDateString('fr-FR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
