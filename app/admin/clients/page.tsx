import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { listClients } from './actions';

export const dynamic = 'force-dynamic';

export default async function ClientsPage() {
  const clients = await listClients();

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Clients</h1>
          <p className="text-muted-foreground">
            {clients.length} fondateur{clients.length > 1 ? 's' : ''} accompagné
            {clients.length > 1 ? 's' : ''}.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/clients/new">+ Nouveau client</Link>
        </Button>
      </div>

      {clients.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun client pour l'instant.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2">Fondateur</th>
              <th className="pb-2">Startup</th>
              <th className="pb-2">Email</th>
              <th className="pb-2 text-right">Créé</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id} className="border-t">
                <td className="py-2">
                  <Link href={`/admin/clients/${c.id}`} className="font-medium hover:underline">
                    {c.founder_name}
                  </Link>
                </td>
                <td className="py-2">{c.startup_name}</td>
                <td className="py-2 text-muted-foreground">{c.contact_email ?? '—'}</td>
                <td className="py-2 text-right text-xs text-muted-foreground">
                  {new Date(c.created_at).toLocaleDateString('fr-FR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
