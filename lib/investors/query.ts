import { adminSupabase } from '@/lib/supabase/admin';
import type { InvestorFilters } from './filters';

export type InvestorListItem = {
  id: string;
  name: string;
  type: string | null;
  city: string | null;
  country: string | null;
  stages: string[];
  industry_focus: string[];
  min_ticket_eur: number | null;
  max_ticket_eur: number | null;
  lat: number | null;
  lng: number | null;
};

const COLUMNS =
  'id, name, type, city, country, stages, industry_focus, min_ticket_eur, max_ticket_eur, lat, lng';

export async function listInvestors(
  filters: InvestorFilters,
  opts: { limit?: number; offset?: number } = {},
): Promise<{ rows: InvestorListItem[]; total: number }> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  let q = sb.from('investors').select(COLUMNS, { count: 'exact' });

  if (filters.countries.length) q = q.in('country', filters.countries);
  if (filters.types.length) q = q.in('type', filters.types);
  if (filters.stages.length) q = q.overlaps('stages', filters.stages);
  if (filters.industries.length) q = q.overlaps('industry_focus', filters.industries);
  if (filters.geographies.length) q = q.overlaps('geo_focus', filters.geographies);
  if (filters.ticketMinEur !== null) q = q.gte('max_ticket_eur', filters.ticketMinEur);
  if (filters.ticketMaxEur !== null) q = q.lte('min_ticket_eur', filters.ticketMaxEur);
  if (filters.search) q = q.ilike('name', `%${filters.search}%`);

  q = q.order('name').range(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 200) - 1);

  const { data, count, error } = await q;
  if (error) throw error;
  return { rows: (data ?? []) as InvestorListItem[], total: count ?? 0 };
}
