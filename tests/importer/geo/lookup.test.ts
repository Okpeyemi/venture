import { describe, it, expect, beforeEach } from 'vitest';
import { geocode } from '@/lib/importer/geo/lookup';
import { _resetCitiesCache } from '@/lib/importer/geo/cities500';

describe('geocode', () => {
  beforeEach(() => {
    _resetCitiesCache();
  });

  it('finds Paris, FR via the cities500 lookup', () => {
    const r = geocode('Paris', 'FR');
    expect(r).not.toBeNull();
    expect(r?.lat).toBeCloseTo(48.85, 0);
    expect(r?.lng).toBeCloseTo(2.35, 0);
  });

  it('finds New York, US (highest-population match)', () => {
    const r = geocode('New York', 'US');
    expect(r).not.toBeNull();
    expect(r?.lat).toBeCloseTo(40.7, 0);
    expect(r?.lng).toBeCloseTo(-74.0, 0);
  });

  it('falls back to country centroid for an unknown city', () => {
    const r = geocode('Zzcityzz', 'FR');
    expect(r).not.toBeNull();
    // FR centroid is ~46.2, 2.2; with jitter we accept ±0.5
    expect(r?.lat).toBeCloseTo(46.2, 0);
    expect(r?.lng).toBeCloseTo(2.2, 0);
  });

  it('returns null when both city and country are unknown', () => {
    const r = geocode('Zzcityzz', 'ZZ');
    expect(r).toBeNull();
  });

  it('returns country centroid when no city given', () => {
    const r = geocode(null, 'FR');
    expect(r).not.toBeNull();
  });

  it('jitter is deterministic for the same input', () => {
    const a = geocode('Zzcityzz', 'FR');
    const b = geocode('Zzcityzz', 'FR');
    expect(a).toEqual(b);
  });
});
