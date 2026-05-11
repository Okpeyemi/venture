import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ClientForm } from '@/components/client-form';
import { adminSupabase } from '@/lib/supabase/admin';
import { getClient, updateClient } from '../actions';

export const dynamic = 'force-dynamic';

async function listMissionsForClient(clientId: string) {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('missions')
    .select('id, title, status, raise_stage, created_at')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data as Array<{
    id: string;
    title: string;
    status: string;
    raise_stage: string | null;
    created_at: string;
  }>;
}

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [client, missions] = await Promise.all([getClient(id), listMissionsForClient(id)]);
  if (!client) notFound();

  const update = async (input: Parameters<typeof updateClient>[1]) => {
    'use server';
    await updateClient(id, input);
    return undefined;
  };

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin/clients" className="text-sm text-muted-foreground hover:underline">
          ← Tous les clients
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{client.founder_name}</h1>
        <p className="text-muted-foreground">{client.startup_name}</p>
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Détails</h2>
        <ClientForm initial={client} submitLabel="Mettre à jour" onSubmit={update} />
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Missions</h2>
          <Link
            href={`/admin/missions/new?client=${id}`}
            className="text-sm text-primary hover:underline"
          >
            + Nouvelle mission
          </Link>
        </div>
        {missions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune mission pour ce client.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {missions.map((m) => (
              <li key={m.id} className="flex items-center justify-between p-3">
                <Link href={`/admin/missions/${m.id}`} className="font-medium hover:underline">
                  {m.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {m.raise_stage ?? '—'} · {m.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
