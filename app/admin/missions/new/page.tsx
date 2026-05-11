'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { MissionForm } from '@/components/mission-form';
import { createMission } from '../actions';

function NewMissionInner() {
  const sp = useSearchParams();
  const defaultClientId = sp.get('client');
  return (
    <MissionForm
      defaultClientId={defaultClientId}
      submitLabel="Créer la mission"
      onSubmit={createMission}
    />
  );
}

export default function NewMissionPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Nouvelle mission</h1>
      <p className="text-sm text-muted-foreground">
        Le pitch est embeddé automatiquement après création (~1s). Tu seras redirigé vers la page
        de ciblage.
      </p>
      <Suspense fallback={null}>
        <NewMissionInner />
      </Suspense>
    </div>
  );
}
