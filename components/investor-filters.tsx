'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { filtersToParams, type InvestorFilters, paramsToFilters } from '@/lib/investors/filters';

const TYPES = [
  'VC',
  'Angel Investor',
  'Private Equity',
  'Corporate VC',
  'Family Office',
  'Hedge Fund',
  'Private Investment Firm',
  'Other',
];
const STAGES = [
  'Pre-Seed',
  'Seed',
  'Series A',
  'Series B',
  'Series C',
  'Series D',
  'Growth',
  'Late Stage',
  'Pre-IPO',
  'Buyout',
];

export function InvestorFiltersBar() {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startTransition] = useTransition();
  const filters = paramsToFilters(sp);

  const set = (next: InvestorFilters) => {
    const params = filtersToParams(next);
    startTransition(() => router.replace(`?${params.toString()}`, { scroll: false }));
  };

  const toggleArray = (current: string[], value: string) =>
    current.includes(value) ? current.filter((x) => x !== value) : [...current, value];

  return (
    <aside className="space-y-6 rounded-lg border bg-card p-4">
      <div className="space-y-2">
        <Label htmlFor="search">Recherche (nom)</Label>
        <Input
          id="search"
          value={filters.search}
          onChange={(e) => set({ ...filters, search: e.target.value })}
          placeholder="Elaia, Partech…"
        />
      </div>

      <FilterGroup
        label="Type"
        options={TYPES}
        selected={filters.types}
        onToggle={(v) => set({ ...filters, types: toggleArray(filters.types, v) })}
      />

      <FilterGroup
        label="Stage"
        options={STAGES}
        selected={filters.stages}
        onToggle={(v) => set({ ...filters, stages: toggleArray(filters.stages, v) })}
      />

      <div className="space-y-2">
        <Label>Pays (ISO2, virgules)</Label>
        <Input
          value={filters.countries.join(',')}
          onChange={(e) =>
            set({
              ...filters,
              countries: e.target.value
                .split(',')
                .map((s) => s.trim().toUpperCase())
                .filter(Boolean),
            })
          }
          placeholder="FR, GB, DE"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="tmin">Min ticket €</Label>
          <Input
            id="tmin"
            type="number"
            value={filters.ticketMinEur ?? ''}
            onChange={(e) =>
              set({
                ...filters,
                ticketMinEur: e.target.value ? Number(e.target.value) : null,
              })
            }
          />
        </div>
        <div>
          <Label htmlFor="tmax">Max ticket €</Label>
          <Input
            id="tmax"
            type="number"
            value={filters.ticketMaxEur ?? ''}
            onChange={(e) =>
              set({
                ...filters,
                ticketMaxEur: e.target.value ? Number(e.target.value) : null,
              })
            }
          />
        </div>
      </div>

      <Button
        variant="outline"
        className="w-full"
        onClick={() => router.replace('?', { scroll: false })}
      >
        Reset
      </Button>
    </aside>
  );
}

function FilterGroup({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (v: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-1">
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onToggle(opt)}
            className={`rounded-full border px-2 py-0.5 text-xs ${
              selected.includes(opt) ? 'bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}
