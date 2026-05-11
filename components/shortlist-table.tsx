'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ConsultantAngleEditor } from '@/components/consultant-angle-editor';
import { MatchScoreBar } from '@/components/match-score-bar';
import { TierBadge } from '@/components/tier-badge';
import { updateTarget } from '@/app/admin/missions/actions';
import type { ScoreBreakdown, Tier } from '@/lib/missions/scoring';

export type ShortlistRow = {
  id: string;
  investor_id: string;
  investor_name: string;
  investor_country: string | null;
  investor_type: string | null;
  tier: Tier | null;
  tier_override: Tier | null;
  score: number;
  score_breakdown: ScoreBreakdown;
  consultant_angle: string | null;
  consultant_notes: string | null;
};

export function ShortlistTable({ rows }: { rows: ShortlistRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
        Shortlist vide — passe par le ciblage pour ajouter des fonds.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <ShortlistRowCard key={r.id} row={r} />
      ))}
    </div>
  );
}

function ShortlistRowCard({ row }: { row: ShortlistRow }) {
  const [pending, startTransition] = useTransition();
  const effectiveTier = row.tier_override ?? row.tier;

  function setTierOverride(value: string) {
    const next = value === 'auto' ? null : (Number(value) as Tier);
    startTransition(async () => {
      try {
        await updateTarget(row.id, { tier_override: next });
        toast.success(`Tier → ${next ?? 'auto'}`);
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <article className="space-y-3 rounded-md border p-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{row.investor_name}</h3>
          <p className="text-xs text-muted-foreground">
            {row.investor_type ?? '—'} · {row.investor_country ?? '—'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <MatchScoreBar breakdown={row.score_breakdown} />
          <TierBadge tier={effectiveTier} />
          <Select
            value={row.tier_override === null ? 'auto' : String(row.tier_override)}
            onValueChange={setTierOverride}
            disabled={pending}
          >
            <SelectTrigger className="w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto ({row.tier ?? '—'})</SelectItem>
              <SelectItem value="1">Forcer T1</SelectItem>
              <SelectItem value="2">Forcer T2</SelectItem>
              <SelectItem value="3">Forcer T3</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
            Angle (visible client en Plan 4)
          </p>
          <ConsultantAngleEditor
            targetId={row.id}
            initial={row.consultant_angle}
            fieldName="consultant_angle"
            placeholder="Pourquoi cet investisseur en particulier ? Quel angle pour l'email ? (~150-300 mots)"
          />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
            Notes privées
          </p>
          <ConsultantAngleEditor
            targetId={row.id}
            initial={row.consultant_notes}
            fieldName="consultant_notes"
            placeholder="Notes internes (jamais visibles client)."
          />
        </div>
      </div>
    </article>
  );
}
