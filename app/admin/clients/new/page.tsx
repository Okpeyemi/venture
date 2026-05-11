'use client';

import { ClientForm } from '@/components/client-form';
import { createClient } from '../actions';

export default function NewClientPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Nouveau client</h1>
      <ClientForm submitLabel="Créer le client" onSubmit={createClient} />
    </div>
  );
}
