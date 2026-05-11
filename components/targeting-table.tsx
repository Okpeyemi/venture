'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { MatchScoreBar } from '@/components/match-score-bar';
import { TierBadge } from '@/components/tier-badge';
import { saveShortlist } from '@/app/admin/missions/actions';
import type { MatchedRow } from '@/lib/missions/match';
import type { SelectedTarget } from '@/lib/missions/schema';
import { buildScoreBreakdown } from '@/lib/missions/match';

type Props = {
  missionId: string;
  rows: MatchedRow[];
  initiallySelectedIds: string[];
};

export function TargetingTable({ missionId, rows, initiallySelectedIds }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initiallySelectedIds),
  );

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectByTier(tier: 1 | 2 | 3) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of rows) if (r.tier === tier) next.add(r.investor_id);
      return next;
    });
  }

  function clearAll() {
    setSelected(new Set());
  }

  function save() {
    const payload: SelectedTarget[] = rows
      .filter((r) => selected.has(r.investor_id))
      .map((r) => ({
        investor_id: r.investor_id,
        tier: r.tier,
        score: Number(r.total_score),
        score_breakdown: buildScoreBreakdown(r),
      }));

    startTransition(async () => {
      try {
        const result = await saveShortlist(missionId, payload);
        toast.success(
          `Shortlist sauvée : +${result.inserted} ajout, ${result.updated} màj, ${result.removed} retiré.`,
        );
        router.push(`/admin/missions/${missionId}/shortlist`);
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => selectByTier(1)}>
          Tout T1
        </Button>
        <Button size="sm" variant="outline" onClick={() => selectByTier(2)}>
          Tout T2
        </Button>
        <Button size="sm" variant="outline" onClick={() => selectByTier(3)}>
          Tout T3
        </Button>
        <Button size="sm" variant="ghost" onClick={clearAll}>
          Désélectionner
        </Button>
        <span className="ml-auto text-sm text-muted-foreground">
          {selected.size} sélectionné{selected.size > 1 ? 's' : ''} sur {rows.length}
        </span>
        <Button size="sm" disabled={pending} onClick={save}>
          {pending ? 'Sauvegarde…' : `Sauvegarder la shortlist (${selected.size})`}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          Aucun candidat ne matche les filtres. Élargis le ticket, retire une géographie, ou
          coche "Ignorer les filtres durs" pour explorer.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-8 pb-2"></th>
              <th className="pb-2">Tier</th>
              <th className="pb-2">Investor</th>
              <th className="pb-2">Type / Pays</th>
              <th className="pb-2">Score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const checked = selected.has(r.investor_id);
              return (
                <tr
                  key={r.investor_id}
                  className={`border-t ${r.tier === null ? 'opacity-50' : ''}`}
                >
                  <td className="py-2">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggle(r.investor_id)}
                    />
                  </td>
                  <td className="py-2">
                    <TierBadge tier={r.tier} />
                  </td>
                  <td className="py-2">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.industry_focus.slice(0, 3).join(', ') || '—'}
                    </p>
                  </td>
                  <td className="py-2 text-xs text-muted-foreground">
                    {r.type ?? '—'} · {r.country ?? '—'}
                  </td>
                  <td className="py-2">
                    <MatchScoreBar breakdown={buildScoreBreakdown(r)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
