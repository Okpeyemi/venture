'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

export function RetryEmbedButton({ missionId }: { missionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function retry() {
    startTransition(async () => {
      try {
        const res = await fetch(`/api/missions/${missionId}/embed`, { method: 'POST' });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error ?? 'Échec inconnu');
        toast.success('Pitch embeddé');
        router.refresh();
      } catch (e) {
        toast.error(`Échec embedding : ${(e as Error).message}`);
      }
    });
  }

  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={retry}>
      {pending ? 'Embedding…' : "Re-essayer l'embedding"}
    </Button>
  );
}
