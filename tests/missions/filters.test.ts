import { describe, expect, it } from 'vitest';
import {
  emptyFilters,
  filtersToParams,
  hasAnyFilter,
  paramsToFilters,
} from '@/lib/missions/filters';

describe('emptyFilters', () => {
  it('returns sensible defaults', () => {
    const f = emptyFilters();
    expect(f.stages).toEqual([]);
    expect(f.ticketMin).toBeNull();
    expect(f.limit).toBe(500);
    expect(f.ignoreFilters).toBe(false);
  });
});

describe('filters URL roundtrip', () => {
  it('roundtrips empty filters', () => {
    const f = emptyFilters();
    const p = filtersToParams(f);
    expect(paramsToFilters(p)).toEqual(f);
  });

  it('roundtrips fully populated filters', () => {
    const f = {
      stages: ['Seed', 'Series A'] as (
        | 'Pre-Seed'
        | 'Seed'
        | 'Series A'
        | 'Series B'
        | 'Series C'
        | 'Growth'
      )[],
      industries: ['Technology', 'Financial Services'],
      geographies: ['France', 'Germany'],
      ticketMin: 100_000,
      ticketMax: 2_000_000,
      ignoreFilters: true,
      limit: 800,
    };
    const p = filtersToParams(f);
    const back = paramsToFilters(p);
    expect(back.stages).toEqual(f.stages);
    expect(back.industries).toEqual(f.industries);
    expect(back.geographies).toEqual(f.geographies);
    expect(back.ticketMin).toBe(f.ticketMin);
    expect(back.ticketMax).toBe(f.ticketMax);
    expect(back.ignoreFilters).toBe(true);
    expect(back.limit).toBe(800);
  });

  it('drops unknown stages from URL', () => {
    const p = new URLSearchParams({ stage: 'Seed,not_a_stage' });
    const f = paramsToFilters(p);
    expect(f.stages).toEqual(['Seed']);
  });

  it('caps limit at 1000', () => {
    const p = new URLSearchParams({ limit: '5000' });
    expect(paramsToFilters(p).limit).toBe(1000);
  });

  it('parses ignore=1 as true', () => {
    expect(paramsToFilters(new URLSearchParams({ ignore: '1' })).ignoreFilters).toBe(true);
    expect(paramsToFilters(new URLSearchParams({ ignore: 'true' })).ignoreFilters).toBe(false);
  });

  it('returns null for non-numeric tmin/tmax', () => {
    const f = paramsToFilters(new URLSearchParams({ tmin: 'abc', tmax: 'xyz' }));
    expect(f.ticketMin).toBeNull();
    expect(f.ticketMax).toBeNull();
  });
});

describe('hasAnyFilter', () => {
  it('false on empty filters', () => {
    expect(hasAnyFilter(emptyFilters())).toBe(false);
  });
  it('true when stages set', () => {
    expect(hasAnyFilter({ ...emptyFilters(), stages: ['Seed'] })).toBe(true);
  });
  it('true when ticketMin set', () => {
    expect(hasAnyFilter({ ...emptyFilters(), ticketMin: 100_000 })).toBe(true);
  });
});
