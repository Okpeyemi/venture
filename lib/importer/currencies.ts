/**
 * Static FX rates used to normalize ticket sizes to EUR at import time.
 * Updated manually (rare). For the MVP this is more than precise enough —
 * we are bucketing tickets into "fits the mission's range" boolean checks,
 * not doing accounting.
 *
 * Snapshot date: 2026-05-01.
 */
const RATES_TO_EUR: Record<string, number> = {
  EUR: 1.0,
  USD: 0.92, // 1 USD = 0.92 EUR
  GBP: 1.18, // 1 GBP = 1.18 EUR
  CHF: 1.04,
  CAD: 0.67,
  AUD: 0.61,
  JPY: 0.006,
  CNY: 0.13,
  HKD: 0.118,
  SGD: 0.68,
  INR: 0.011,
  AED: 0.25,
  SAR: 0.245,
  ILS: 0.246,
  ZAR: 0.05,
  BRL: 0.18,
  MXN: 0.054,
  KRW: 0.00065,
  TWD: 0.029,
  THB: 0.026,
  PLN: 0.23,
  SEK: 0.087,
  NOK: 0.087,
  DKK: 0.134,
};

/** Default currency assumed for sources that don't specify one (investorlist.com → USD). */
export const DEFAULT_CURRENCY = 'USD';

export function toEUR(
  amount: number | null | undefined,
  currency: string = DEFAULT_CURRENCY,
): number | null {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return null;
  const code = currency.toUpperCase().trim();
  const rate = RATES_TO_EUR[code];
  if (rate === undefined) return null;
  return Math.round(amount * rate);
}

export function isKnownCurrency(code: string): boolean {
  return code.toUpperCase().trim() in RATES_TO_EUR;
}
