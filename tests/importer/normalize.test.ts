import { describe, expect, it } from 'vitest';
import { isISO2, toISO2 } from '@/lib/importer/countries';
import { isKnownCurrency, toEUR } from '@/lib/importer/currencies';
import { normalizeRow, splitArrayCell, trimOrNull } from '@/lib/importer/normalize';

describe('countries.toISO2', () => {
  it('maps full names to ISO2', () => {
    expect(toISO2('United States')).toBe('US');
    expect(toISO2('United Kingdom')).toBe('GB');
    expect(toISO2('France')).toBe('FR');
  });

  it('is case-insensitive and trims', () => {
    expect(toISO2('  united kingdom  ')).toBe('GB');
    expect(toISO2('GERMANY')).toBe('DE');
  });

  it('maps ISO2 to ISO2 (idempotent)', () => {
    expect(toISO2('US')).toBe('US');
    expect(toISO2('fr')).toBe('FR');
  });

  it('returns null for unknown / empty', () => {
    expect(toISO2('Atlantis')).toBeNull();
    expect(toISO2('')).toBeNull();
    expect(toISO2(null)).toBeNull();
    expect(toISO2(undefined)).toBeNull();
  });
});

describe('countries.isISO2', () => {
  it('recognizes known codes', () => {
    expect(isISO2('US')).toBe(true);
    expect(isISO2('us')).toBe(true);
  });
  it('rejects unknown codes', () => {
    expect(isISO2('ZZ')).toBe(false);
  });
});

describe('currencies.toEUR', () => {
  it('returns the same value for EUR', () => {
    expect(toEUR(1000, 'EUR')).toBe(1000);
  });
  it('converts USD to EUR', () => {
    expect(toEUR(1000, 'USD')).toBe(920);
  });
  it('defaults to USD when no currency given', () => {
    expect(toEUR(1000)).toBe(920);
  });
  it('rounds to integer (no fractional EUR cents stored)', () => {
    const v = toEUR(1234, 'GBP');
    expect(Number.isInteger(v)).toBe(true);
  });
  it('returns null for null / unknown currency', () => {
    expect(toEUR(null)).toBeNull();
    expect(toEUR(1000, 'XYZ')).toBeNull();
  });
});

describe('currencies.isKnownCurrency', () => {
  it('accepts USD and EUR', () => {
    expect(isKnownCurrency('USD')).toBe(true);
    expect(isKnownCurrency('eur')).toBe(true);
  });
  it('rejects unknown', () => {
    expect(isKnownCurrency('ZZZ')).toBe(false);
  });
});

describe('normalize.splitArrayCell', () => {
  it('splits on commas and trims', () => {
    expect(splitArrayCell('Seed, Series A, Growth')).toEqual(['Seed', 'Series A', 'Growth']);
  });
  it('drops empty entries', () => {
    expect(splitArrayCell('Seed,,Series A')).toEqual(['Seed', 'Series A']);
  });
  it('returns [] for null / empty', () => {
    expect(splitArrayCell(null)).toEqual([]);
    expect(splitArrayCell('  ')).toEqual([]);
  });
});

describe('normalize.trimOrNull', () => {
  it('trims', () => expect(trimOrNull('  x  ')).toBe('x'));
  it('returns null for empty / whitespace', () => {
    expect(trimOrNull('')).toBeNull();
    expect(trimOrNull('   ')).toBeNull();
    expect(trimOrNull(null)).toBeNull();
    expect(trimOrNull(undefined)).toBeNull();
  });
});

describe('normalize.normalizeRow', () => {
  it('produces an InvestorRow with country normalized to ISO2 and tickets in EUR', () => {
    const out = normalizeRow({
      Investor: 'Acme VC',
      Type: 'VC',
      City: 'Paris',
      Country: 'France',
      Stages: 'Seed, Series A',
      MinInvestmentSize: 100000, // USD assumed
      MaxInvestmentSize: 1000000,
      Description: '  A French VC.  ',
    });
    expect(out.name).toBe('Acme VC');
    expect(out.country).toBe('FR');
    expect(out.stages).toEqual(['Seed', 'Series A']);
    expect(out.min_ticket_eur).toBe(92000); // 100000 * 0.92
    expect(out.max_ticket_eur).toBe(920000);
    expect(out.description).toBe('A French VC.');
  });

  it('preserves the raw row in `raw`', () => {
    const out = normalizeRow({ Investor: 'X', UnknownColumn: 'preserved' });
    expect(out.raw?.UnknownColumn).toBe('preserved');
  });

  it('returns null country if unmappable', () => {
    const out = normalizeRow({ Investor: 'X', Country: 'Atlantis' });
    expect(out.country).toBeNull();
  });

  it('throws if Investor name is missing', () => {
    expect(() => normalizeRow({ Type: 'VC' })).toThrow(/name/i);
  });
});
