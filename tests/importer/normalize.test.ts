import { describe, it, expect } from 'vitest';
import { toISO2, isISO2 } from '@/lib/importer/countries';
import { toEUR, isKnownCurrency } from '@/lib/importer/currencies';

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
