'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { emptyFilters, filtersToParams, paramsToFilters } from '@/lib/missions/filters';
import { RAISE_STAGES } from '@/lib/missions/schema';

const STAGE_LABEL: Record<(typeof RAISE_STAGES)[number], string> = {
  'Pre-Seed': 'Pre-Seed',
  Seed: 'Seed',
  'Series A': 'Series A',
  'Series B': 'Series B',
  'Series C': 'Series C',
  Growth: 'Growth',
};

export function TargetingFilters({ pathname }: { pathname: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const current = paramsToFilters(new URLSearchParams(sp.toString()));
  const [stages, setStages] = useState<string[]>(current.stages);
  const [industries, setIndustries] = useState(current.industries.join(', '));
  const [geos, setGeos] = useState(current.geographies.join(', '));
  const [tmin, setTmin] = useState(current.ticketMin?.toString() ?? '');
  const [tmax, setTmax] = useState(current.ticketMax?.toString() ?? '');
  const [ignore, setIgnore] = useState(current.ignoreFilters);

  function apply() {
    startTransition(() => {
      const next = filtersToParams({
        stages: stages.filter((s): s is (typeof RAISE_STAGES)[number] =>
          (RAISE_STAGES as readonly string[]).includes(s),
        ),
        industries: industries
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        geographies: geos
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ticketMin: tmin ? Number(tmin) : null,
        ticketMax: tmax ? Number(tmax) : null,
        ignoreFilters: ignore,
        limit: current.limit,
      });
      router.push(`${pathname}?${next.toString()}`);
    });
  }

  function reset() {
    startTransition(() => {
      const next = filtersToParams(emptyFilters());
      router.push(`${pathname}?${next.toString()}`);
    });
  }

  return (
    <aside className="space-y-5 rounded-md border p-4">
      <div>
        <h3 className="mb-2 text-sm font-semibold">Stages</h3>
        <div className="space-y-1.5">
          {RAISE_STAGES.map((s) => {
            const checked = stages.includes(s);
            const checkId = `stage-${s}`;
            return (
              <div key={s} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={checkId}
                  checked={checked}
                  onCheckedChange={(v) => {
                    setStages((prev) => (v ? [...prev, s] : prev.filter((x) => x !== s)));
                  }}
                />
                <Label htmlFor={checkId} className="cursor-pointer font-normal">
                  {STAGE_LABEL[s]}
                </Label>
              </div>
            );
          })}
        </div>
      </div>

      <Field label="Industries (csv)">
        <Input
          value={industries}
          onChange={(e) => setIndustries(e.target.value)}
          placeholder="Technology, Financial Services"
        />
      </Field>

      <Field label="Géographies (noms de pays, csv)">
        <Input value={geos} onChange={(e) => setGeos(e.target.value)} placeholder="France, Germany" />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Ticket min (€)">
          <Input value={tmin} onChange={(e) => setTmin(e.target.value)} type="number" min={1} />
        </Field>
        <Field label="Ticket max (€)">
          <Input value={tmax} onChange={(e) => setTmax(e.target.value)} type="number" min={1} />
        </Field>
      </div>

      <div className="flex items-center gap-2 text-sm">
        <Checkbox
          id="ignore-filters"
          checked={ignore}
          onCheckedChange={(v) => setIgnore(Boolean(v))}
        />
        <Label htmlFor="ignore-filters" className="cursor-pointer font-normal">
          Ignorer les filtres durs (explorer hors-cible)
        </Label>
      </div>

      <div className="flex gap-2">
        <Button size="sm" onClick={apply} disabled={pending}>
          Appliquer
        </Button>
        <Button size="sm" variant="outline" onClick={reset} disabled={pending}>
          Réinitialiser
        </Button>
      </div>
    </aside>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
