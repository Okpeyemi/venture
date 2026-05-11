import { z } from 'zod';
import { RAISE_STAGES } from './schema';

export const TargetingFiltersSchema = z.object({
  stages: z.array(z.enum(RAISE_STAGES)).default([]),
  industries: z.array(z.string()).default([]),
  geographies: z.array(z.string()).default([]),
  ticketMin: z.number().int().nonnegative().nullable().default(null),
  ticketMax: z.number().int().nonnegative().nullable().default(null),
  ignoreFilters: z.boolean().default(false),
  limit: z.number().int().positive().max(1000).default(500),
});
export type TargetingFilters = z.infer<typeof TargetingFiltersSchema>;

export function emptyFilters(): TargetingFilters {
  return {
    stages: [],
    industries: [],
    geographies: [],
    ticketMin: null,
    ticketMax: null,
    ignoreFilters: false,
    limit: 500,
  };
}

export function filtersToParams(f: TargetingFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.stages.length) p.set('stage', f.stages.join(','));
  if (f.industries.length) p.set('industry', f.industries.join(','));
  if (f.geographies.length) p.set('geo', f.geographies.join(','));
  if (f.ticketMin !== null) p.set('tmin', String(f.ticketMin));
  if (f.ticketMax !== null) p.set('tmax', String(f.ticketMax));
  if (f.ignoreFilters) p.set('ignore', '1');
  if (f.limit !== 500) p.set('limit', String(f.limit));
  return p;
}

function parseIntOrNull(raw: string | null): number | null {
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export function paramsToFilters(p: URLSearchParams): TargetingFilters {
  const stagesRaw = p.get('stage')?.split(',').filter(Boolean) ?? [];
  const stages = stagesRaw.filter((s): s is (typeof RAISE_STAGES)[number] =>
    (RAISE_STAGES as readonly string[]).includes(s),
  );
  const candidate = {
    stages,
    industries: p.get('industry')?.split(',').filter(Boolean) ?? [],
    geographies: p.get('geo')?.split(',').filter(Boolean) ?? [],
    ticketMin: parseIntOrNull(p.get('tmin')),
    ticketMax: parseIntOrNull(p.get('tmax')),
    ignoreFilters: p.get('ignore') === '1',
    limit: Math.min(Math.max(1, parseIntOrNull(p.get('limit')) ?? 500), 1000),
  };
  const parsed = TargetingFiltersSchema.safeParse(candidate);
  return parsed.success ? parsed.data : emptyFilters();
}

export function hasAnyFilter(f: TargetingFilters): boolean {
  return (
    f.stages.length > 0 ||
    f.industries.length > 0 ||
    f.geographies.length > 0 ||
    f.ticketMin !== null ||
    f.ticketMax !== null
  );
}
