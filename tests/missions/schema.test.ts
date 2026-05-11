import { describe, expect, it } from 'vitest';
import {
  ClientInputSchema,
  MissionInputSchema,
  SaveShortlistInputSchema,
  TargetPatchSchema,
} from '@/lib/missions/schema';

describe('ClientInputSchema', () => {
  it('accepts a minimal valid client', () => {
    const r = ClientInputSchema.safeParse({
      founder_name: 'Alice',
      startup_name: 'Acme',
    });
    expect(r.success).toBe(true);
  });
  it('rejects empty founder_name', () => {
    const r = ClientInputSchema.safeParse({ founder_name: '', startup_name: 'A' });
    expect(r.success).toBe(false);
  });
  it('accepts empty website string', () => {
    const r = ClientInputSchema.safeParse({
      founder_name: 'A',
      startup_name: 'B',
      startup_website: '',
    });
    expect(r.success).toBe(true);
  });
});

describe('MissionInputSchema', () => {
  const base = {
    client_id: '00000000-0000-0000-0000-000000000001',
    title: 'Series A Acme',
    pitch: 'Lorem ipsum '.repeat(10),
  };

  it('accepts a minimal valid mission', () => {
    const r = MissionInputSchema.safeParse(base);
    expect(r.success).toBe(true);
  });

  it('rejects pitch < 50 chars', () => {
    const r = MissionInputSchema.safeParse({ ...base, pitch: 'short' });
    expect(r.success).toBe(false);
  });

  it('rejects min > max ticket', () => {
    const r = MissionInputSchema.safeParse({
      ...base,
      target_min_ticket: 1_000_000,
      target_max_ticket: 100_000,
    });
    expect(r.success).toBe(false);
  });

  it('accepts equal min and max ticket', () => {
    const r = MissionInputSchema.safeParse({
      ...base,
      target_min_ticket: 500_000,
      target_max_ticket: 500_000,
    });
    expect(r.success).toBe(true);
  });

  it('rejects unknown raise_stage', () => {
    const r = MissionInputSchema.safeParse({ ...base, raise_stage: 'mega_round' });
    expect(r.success).toBe(false);
  });

  it('rejects > 20 target_industries', () => {
    const r = MissionInputSchema.safeParse({
      ...base,
      target_industries: Array.from({ length: 21 }, (_, i) => `i${i}`),
    });
    expect(r.success).toBe(false);
  });
});

describe('SaveShortlistInputSchema', () => {
  it('accepts empty selection', () => {
    const r = SaveShortlistInputSchema.safeParse({
      mission_id: '00000000-0000-0000-0000-000000000001',
      selected: [],
    });
    expect(r.success).toBe(true);
  });

  it('rejects > 500 selections', () => {
    const r = SaveShortlistInputSchema.safeParse({
      mission_id: '00000000-0000-0000-0000-000000000001',
      selected: Array.from({ length: 501 }, () => ({
        investor_id: '00000000-0000-0000-0000-000000000001',
        tier: 1,
        score: 80,
        score_breakdown: { stage: 25, industry: 25, geo: 15, ticket: 15, semantic: 0, total: 80 },
      })),
    });
    expect(r.success).toBe(false);
  });
});

describe('TargetPatchSchema', () => {
  it('accepts tier_override null (clears override)', () => {
    const r = TargetPatchSchema.safeParse({ tier_override: null });
    expect(r.success).toBe(true);
  });
  it('rejects empty patch', () => {
    const r = TargetPatchSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it('rejects tier_override = 4', () => {
    const r = TargetPatchSchema.safeParse({ tier_override: 4 });
    expect(r.success).toBe(false);
  });
});
