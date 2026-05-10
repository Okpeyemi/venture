import { z } from 'zod';

export const InvestorFiltersSchema = z.object({
  countries: z.array(z.string().length(2)).default([]),
  types: z.array(z.string()).default([]),
  stages: z.array(z.string()).default([]),
  industries: z.array(z.string()).default([]),
  geographies: z.array(z.string()).default([]),
  ticketMinEur: z.number().int().nullable().default(null),
  ticketMaxEur: z.number().int().nullable().default(null),
  search: z.string().default(''),
});

export type InvestorFilters = z.infer<typeof InvestorFiltersSchema>;

export function emptyFilters(): InvestorFilters {
  return {
    countries: [],
    types: [],
    stages: [],
    industries: [],
    geographies: [],
    ticketMinEur: null,
    ticketMaxEur: null,
    search: '',
  };
}

/** Encode filters into URLSearchParams (for share/bookmark). */
export function filtersToParams(f: InvestorFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.countries.length) p.set('country', f.countries.join(','));
  if (f.types.length) p.set('type', f.types.join(','));
  if (f.stages.length) p.set('stage', f.stages.join(','));
  if (f.industries.length) p.set('industry', f.industries.join(','));
  if (f.geographies.length) p.set('geo', f.geographies.join(','));
  if (f.ticketMinEur !== null) p.set('tmin', String(f.ticketMinEur));
  if (f.ticketMaxEur !== null) p.set('tmax', String(f.ticketMaxEur));
  if (f.search) p.set('q', f.search);
  return p;
}

export function paramsToFilters(p: URLSearchParams): InvestorFilters {
  return {
    countries: p.get('country')?.split(',').filter(Boolean) ?? [],
    types: p.get('type')?.split(',').filter(Boolean) ?? [],
    stages: p.get('stage')?.split(',').filter(Boolean) ?? [],
    industries: p.get('industry')?.split(',').filter(Boolean) ?? [],
    geographies: p.get('geo')?.split(',').filter(Boolean) ?? [],
    ticketMinEur: p.get('tmin') ? Number(p.get('tmin')) : null,
    ticketMaxEur: p.get('tmax') ? Number(p.get('tmax')) : null,
    search: p.get('q') ?? '',
  };
}
