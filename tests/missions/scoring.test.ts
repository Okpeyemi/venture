import { describe, expect, it } from 'vitest';
import {
  computeTier,
  scoreCandidate,
  scoreGeo,
  scoreIndustry,
  scoreSemantic,
  scoreStage,
  scoreTicket,
} from '@/lib/missions/scoring';

describe('scoreStage', () => {
  it('returns 25 when investor stages contain mission stage', () => {
    expect(scoreStage('seed', ['seed', 'series_a'])).toBe(25);
  });
  it('returns 0 when no match', () => {
    expect(scoreStage('series_b', ['seed'])).toBe(0);
  });
  it('returns 12.5 (neutral) when mission stage is null', () => {
    expect(scoreStage(null, ['seed'])).toBe(12.5);
  });
  it('returns 0 when investor has no stages', () => {
    expect(scoreStage('seed', [])).toBe(0);
  });
});

describe('scoreIndustry', () => {
  it('returns 25 when all mission industries are covered', () => {
    expect(scoreIndustry(['fintech', 'saas'], ['fintech', 'saas', 'ai'])).toBe(25);
  });
  it('returns 12.5 (proportional) when half are covered', () => {
    expect(scoreIndustry(['fintech', 'saas'], ['fintech'])).toBe(12.5);
  });
  it('returns 0 when none are covered', () => {
    expect(scoreIndustry(['fintech'], ['biotech'])).toBe(0);
  });
  it('returns 12.5 (neutral) when mission has no target industries', () => {
    expect(scoreIndustry([], ['fintech'])).toBe(12.5);
  });
  it('returns 0 when investor has no industry focus', () => {
    expect(scoreIndustry(['fintech'], [])).toBe(0);
  });
});

describe('scoreGeo', () => {
  it('returns 15 when intersection is non-empty', () => {
    expect(scoreGeo(['FR', 'DE'], ['FR'])).toBe(15);
  });
  it('returns 0 when disjoint', () => {
    expect(scoreGeo(['US'], ['FR'])).toBe(0);
  });
  it('returns 7.5 (neutral) when mission has no target geos', () => {
    expect(scoreGeo([], ['FR'])).toBe(7.5);
  });
});

describe('scoreTicket', () => {
  it('returns 20 when investor range fits inside mission range', () => {
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 200_000, max: 800_000 })).toBe(20);
  });
  it('returns 15 when ranges overlap', () => {
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 800_000, max: 2_000_000 })).toBe(
      15,
    );
  });
  it('returns 10 when investor min is within 50% above mission max', () => {
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 1_400_000, max: 5_000_000 })).toBe(
      10,
    );
  });
  it('returns 0 when far above mission max', () => {
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 5_000_000, max: 10_000_000 })).toBe(
      0,
    );
  });
  it('returns 10 (neutral) when mission has no ticket bounds', () => {
    expect(scoreTicket({ min: null, max: null }, { min: 1_000, max: 5_000 })).toBe(10);
  });
});

describe('scoreSemantic', () => {
  it('returns 15 at perfect cosine 1.0', () => {
    expect(scoreSemantic(1)).toBe(15);
  });
  it('returns 0 at cosine 0', () => {
    expect(scoreSemantic(0)).toBe(0);
  });
  it('clamps negative cosine to 0', () => {
    expect(scoreSemantic(-0.5)).toBe(0);
  });
  it('returns 7.5 at cosine 0.5', () => {
    expect(scoreSemantic(0.5)).toBe(7.5);
  });
});

describe('computeTier', () => {
  it.each([
    [80, 1],
    [75, 1],
    [74.99, 2],
    [60, 2],
    [59.99, 3],
    [45, 3],
    [44.99, null],
    [0, null],
  ])('score %d → tier %s', (score, expected) => {
    expect(computeTier(score)).toBe(expected);
  });
});

describe('scoreCandidate (integration)', () => {
  it('sums all 5 components', () => {
    const result = scoreCandidate({
      mission: {
        raiseStage: 'seed',
        targetIndustries: ['fintech'],
        targetGeographies: ['FR'],
        targetMinTicket: 100_000,
        targetMaxTicket: 1_000_000,
      },
      investor: {
        stages: ['seed'],
        industryFocus: ['fintech'],
        geoFocus: ['FR'],
        minTicketEur: 200_000,
        maxTicketEur: 800_000,
      },
      cosineSimilarity: 1,
    });
    expect(result.stage).toBe(25);
    expect(result.industry).toBe(25);
    expect(result.geo).toBe(15);
    expect(result.ticket).toBe(20);
    expect(result.semantic).toBe(15);
    expect(result.total).toBe(100);
  });
});
