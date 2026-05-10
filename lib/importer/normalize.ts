import { toISO2 } from './countries';
import { DEFAULT_CURRENCY, toEUR } from './currencies';
import type { InvestorRow } from './schema';

/** A raw row from xlsx — keys are the column headers (Investor, Type, City, …). */
export type RawRow = Record<string, unknown>;

export function trimOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length === 0 ? null : s;
}

export function splitArrayCell(v: unknown): string[] {
  const s = trimOrNull(v);
  if (!s) return [];
  return s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

function toIntOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Normalize one raw row into an InvestorRow. Throws if `Investor` (the only
 * required field) is missing. Currency is assumed `DEFAULT_CURRENCY` unless
 * a `Currency` column is present.
 */
export function normalizeRow(raw: RawRow): InvestorRow {
  const name = trimOrNull(raw.Investor ?? raw.name);
  if (!name) throw new Error('Row is missing the Investor (name) field');

  const currency = (trimOrNull(raw.Currency) ?? DEFAULT_CURRENCY).toUpperCase();
  const minTicket = toIntOrNull(raw.MinInvestmentSize ?? raw.min_ticket);
  const maxTicket = toIntOrNull(raw.MaxInvestmentSize ?? raw.max_ticket);

  const country = toISO2(trimOrNull(raw.Country));

  return {
    source_id: trimOrNull(raw.Profile ?? raw.source_id),
    name,
    type: trimOrNull(raw.Type),
    address: trimOrNull(raw.Address),
    city: trimOrNull(raw.City),
    country,
    website: trimOrNull(raw.Website),
    linkedin: trimOrNull(raw.LinkedIn),
    contact_email: trimOrNull(raw.ContactEmail)?.toLowerCase() ?? null,
    contact_phone: trimOrNull(raw.ContactPhone),
    description: trimOrNull(raw.Description),
    year_founded: toIntOrNull(raw.YearFounded),
    min_ticket_eur: toEUR(minTicket, currency),
    max_ticket_eur: toEUR(maxTicket, currency),
    stages: splitArrayCell(raw.Stages),
    asset_classes: splitArrayCell(raw.AssetClass),
    industry_focus: splitArrayCell(raw.IndustryFocus),
    geo_focus: splitArrayCell(raw.GeographicalFocus),
    requirements: splitArrayCell(raw.Requirements),
    portfolio: splitArrayCell(raw.PortfolioCompanies),
    raw: raw as Record<string, unknown>,
  };
}
