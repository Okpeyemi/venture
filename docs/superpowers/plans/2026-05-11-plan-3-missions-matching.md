# Plan 3 — Missions & Matching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the missions matching engine end-to-end. From the consultant creating a client and a mission (single form, pitch + criteria), to seeing 21k investors filtered + scored on 5 components (stage / industry / geo / ticket / semantic), to selecting 50-100 of them as a shortlist, to curating that shortlist with tier overrides and consultant angles. Plan 4 (drafts emails + client portal) builds on top.

**Architecture:** A `lib/missions/` library holds all the business logic — Zod schemas, URL filter parsing, scoring (TS port for tests), and a thin RPC wrapper. A single Postgres function `match_mission_candidates` does pre-filter + cosine + scoring in pure SQL (avoids transferring 800 × 1024-dim vectors). UI is server-rendered like `/admin/investors` — `searchParams` drive the targeting page state, no client store. Server actions handle all writes (`createMission`, `embedPitch`, `saveShortlist`, `updateTarget`). Selection model: the targeting page shows all matched candidates with checkboxes, "Save shortlist" upserts the selected rows and deletes the deselected ones.

**Tech Stack:** Next.js 16 App Router (async `searchParams`) · TypeScript · Postgres + pgvector RPC · Voyage AI `voyage-3` (already wired) · React Hook Form + Zod (already in deps) · shadcn primitives · Vitest

**Spec reference:** `docs/superpowers/specs/2026-05-11-missions-matching-design.md`

**Plan 2 baseline:** Tag `plan-2-data-ingestion` (commit `b78a5f5`). 21 418 investors with `description_emb vector(1024)` non-null, geocoding 100 %, RPC `match_investors` (used by semantic search) shipped. Sidebar already exposes `/admin/missions` and `/admin/clients` placeholders.

---

## Pre-requisites (one-time, manual)

Before starting Plan 3:

1. **Voyage API key** already in `.env.local` from Plan 2 — confirm `pnpm dev` boots without env errors.
2. **Database baseline** — confirm Plan 2 data is intact:
   ```sql
   select count(*) from investors;                    -- expect 21418
   select count(*) from investors where description_emb is not null;  -- expect 21418
   select count(*) from missions;                     -- expect 0
   select count(*) from clients;                      -- expect 0
   ```
3. **No new external services or API keys.** Plan 3 only adds one SQL function and ~12 frontend files.

---

## File Structure (created during this plan)

```
venture/
├── app/
│   ├── admin/
│   │   ├── clients/
│   │   │   ├── page.tsx                         # MODIFIED: list + "Nouveau" button (was placeholder)
│   │   │   ├── actions.ts                       # NEW: createClient, updateClient
│   │   │   ├── new/page.tsx                     # NEW: create form
│   │   │   └── [id]/page.tsx                    # NEW: edit form + linked missions
│   │   │
│   │   └── missions/
│   │       ├── page.tsx                         # MODIFIED: list filtrable (was placeholder)
│   │       ├── actions.ts                       # NEW: create/update/embed/save/updateTarget
│   │       ├── new/page.tsx                     # NEW: create form
│   │       └── [id]/
│   │           ├── page.tsx                     # NEW: overview + status dropdown
│   │           ├── edit/page.tsx                # NEW: edit form
│   │           ├── targeting/page.tsx           # NEW: live matching + selection
│   │           └── shortlist/page.tsx           # NEW: curation
│   │
│   └── api/
│       └── missions/
│           └── [id]/embed/route.ts              # NEW: POST → triggers embedPitch (called from client after createMission)
│
├── lib/
│   └── missions/
│       ├── schema.ts                            # NEW: Zod schemas (client + mission + filters)
│       ├── filters.ts                           # NEW: URL ↔ MissionFilters
│       ├── scoring.ts                           # NEW: TS port of 5-component scoring (tested)
│       ├── match.ts                             # NEW: RPC wrapper + types
│       └── status.ts                            # NEW: mission status transitions + labels
│
├── components/
│   ├── client-combobox.tsx                      # NEW: select existing or inline-create
│   ├── client-form.tsx                          # NEW: create/edit form (RHF + Zod)
│   ├── mission-form.tsx                         # NEW: create/edit form (RHF + Zod)
│   ├── mission-status-badge.tsx                 # NEW: pill + dropdown variants
│   ├── tier-badge.tsx                           # NEW: 🔥 T1 / 🟡 T2 / 🟢 T3 / – Hors
│   ├── match-score-bar.tsx                      # NEW: stacked bar visual + tooltip
│   ├── targeting-filters.tsx                    # NEW: sidebar filters (URL synced)
│   ├── targeting-table.tsx                      # NEW: candidates table with checkboxes
│   ├── shortlist-table.tsx                      # NEW: curation table
│   ├── consultant-angle-editor.tsx              # NEW: textarea autosave
│   └── ui/
│       ├── checkbox.tsx                         # NEW: shadcn primitive (radix)
│       ├── select.tsx                           # NEW: shadcn primitive (radix)
│       ├── textarea.tsx                         # NEW: shadcn primitive
│       ├── badge.tsx                            # NEW: shadcn primitive
│       └── dialog.tsx                           # NEW: shadcn primitive (radix)
│
├── supabase/migrations/
│   └── 20260511000000_match_mission_candidates.sql  # NEW: RPC function
│
└── tests/
    └── missions/
        ├── scoring.test.ts                      # NEW: 5 components × edge cases
        ├── filters.test.ts                      # NEW: URL roundtrip
        ├── schema.test.ts                       # NEW: Zod validation
        └── status.test.ts                       # NEW: transition validation
```

---

## Phase A — Lib & RPC (Tasks 1-5)

### Task 1: Create the `match_mission_candidates` RPC

**Files:**
- Create: `supabase/migrations/20260511000000_match_mission_candidates.sql`

- [ ] **Step 1: Create the migration file**

```sql
-- Computes the 5-component score (stage 25 / industry 25 / geo 15 / ticket 20 / semantic 15)
-- for investors matching the mission's hard filters. Returns top p_limit by total_score desc.
--
-- Convention "neutre": when a mission criterion is unspecified (NULL or empty array),
-- the corresponding component scores at half-weight rather than 0 — avoids penalising
-- exploratory missions.
--
-- p_ignore_filters=true skips the hard filter clauses (only enforces description_emb is not null).
-- p_limit is capped at 1000 to prevent runaway scoring on the full base.

create or replace function public.match_mission_candidates(
  p_mission_id     uuid,
  p_ignore_filters boolean default false,
  p_limit          int     default 500
)
returns table (
  investor_id     uuid,
  total_score     numeric,
  stage_score     numeric,
  industry_score  numeric,
  geo_score       numeric,
  ticket_score    numeric,
  semantic_score  numeric
)
language plpgsql stable
as $$
declare
  m_pitch_emb         vector(1024);
  m_raise_stage       text;
  m_industries        text[];
  m_geographies       text[];
  m_min_ticket        bigint;
  m_max_ticket        bigint;
  v_limit             int := least(coalesce(p_limit, 500), 1000);
  v_ignore            boolean := coalesce(p_ignore_filters, false);
begin
  select pitch_embedding, raise_stage, target_industries, target_geographies,
         target_min_ticket, target_max_ticket
    into m_pitch_emb, m_raise_stage, m_industries, m_geographies,
         m_min_ticket, m_max_ticket
    from public.missions where id = p_mission_id;

  if not found then
    raise exception 'mission % not found', p_mission_id;
  end if;

  if m_pitch_emb is null then
    raise exception 'mission % has no pitch_embedding — call embedPitch first', p_mission_id;
  end if;

  return query
  with candidates as (
    select i.id,
           i.stages,
           i.industry_focus,
           i.geo_focus,
           i.min_ticket_eur,
           i.max_ticket_eur,
           1 - (i.description_emb <=> m_pitch_emb) as cosine
      from public.investors i
     where i.description_emb is not null
       and (
         v_ignore
         or (
           (m_raise_stage is null or m_raise_stage = any(coalesce(i.stages, array[]::text[])))
           and (coalesce(cardinality(m_industries), 0) = 0
                or i.industry_focus && m_industries)
           and (coalesce(cardinality(m_geographies), 0) = 0
                or i.geo_focus && m_geographies)
           and (m_max_ticket is null
                or i.min_ticket_eur is null
                or i.min_ticket_eur <= m_max_ticket)
           and (m_min_ticket is null
                or i.max_ticket_eur is null
                or i.max_ticket_eur >= m_min_ticket)
         )
       )
     order by i.description_emb <=> m_pitch_emb
     limit v_limit
  ),
  scored as (
    select
      c.id as investor_id,

      -- Stage: 25 if matched, 0 if no match, 12.5 if mission has no raise_stage
      case
        when m_raise_stage is null then 12.5
        when m_raise_stage = any(coalesce(c.stages, array[]::text[])) then 25.0
        else 0.0
      end as stage_score,

      -- Industry: 25 × |intersection| / |target_industries|, neutral 12.5 if empty
      case
        when coalesce(cardinality(m_industries), 0) = 0 then 12.5
        when coalesce(cardinality(c.industry_focus), 0) = 0 then 0.0
        else least(
          25.0,
          25.0 * cardinality(
            array(select unnest(c.industry_focus) intersect select unnest(m_industries))
          )::numeric / cardinality(m_industries)::numeric
        )
      end as industry_score,

      -- Geo: 15 if intersection non-empty, 0 if not, 7.5 if mission has no geographies
      case
        when coalesce(cardinality(m_geographies), 0) = 0 then 7.5
        when c.geo_focus && m_geographies then 15.0
        else 0.0
      end as geo_score,

      -- Ticket: 4 paliers; 10 if mission has no bounds at all
      case
        when m_min_ticket is null and m_max_ticket is null then 10.0
        -- inclusion totale: investor range fits inside mission range
        when m_min_ticket is not null and m_max_ticket is not null
             and c.min_ticket_eur is not null and c.max_ticket_eur is not null
             and c.min_ticket_eur >= m_min_ticket and c.max_ticket_eur <= m_max_ticket
          then 20.0
        -- chevauchement: ranges overlap
        when c.max_ticket_eur is not null and c.min_ticket_eur is not null
             and (m_min_ticket is null or c.max_ticket_eur >= m_min_ticket)
             and (m_max_ticket is null or c.min_ticket_eur <= m_max_ticket)
          then 15.0
        -- proche: gap < 50% of nearest bound (only when investor has a range)
        when c.max_ticket_eur is not null and c.min_ticket_eur is not null
             and (
               (m_max_ticket is not null and c.min_ticket_eur > m_max_ticket
                and (c.min_ticket_eur - m_max_ticket)::numeric / nullif(m_max_ticket, 0)::numeric < 0.5)
               or
               (m_min_ticket is not null and c.max_ticket_eur < m_min_ticket
                and (m_min_ticket - c.max_ticket_eur)::numeric / nullif(m_min_ticket, 0)::numeric < 0.5)
             )
          then 10.0
        else 0.0
      end as ticket_score,

      -- Semantic: 15 × max(0, cosine)
      (15.0 * greatest(0.0, c.cosine))::numeric as semantic_score

    from candidates c
  )
  select
    s.investor_id,
    (s.stage_score + s.industry_score + s.geo_score + s.ticket_score + s.semantic_score) as total_score,
    s.stage_score,
    s.industry_score,
    s.geo_score,
    s.ticket_score,
    s.semantic_score
  from scored s
  order by total_score desc;
end;
$$;

comment on function public.match_mission_candidates is
  'Plan 3: hybrid pre-filter + cosine + 5-component scoring for a mission. Returns ranked candidates.';
```

- [ ] **Step 2: Apply via Supabase MCP**

Use the MCP tool `mcp__claude_ai_Supabase__apply_migration` with name `match_mission_candidates` and the SQL above. Targets project `xoqnugvywvxxreqwcaoh`.

- [ ] **Step 3: Smoke-test the function exists**

Use the MCP tool `mcp__claude_ai_Supabase__execute_sql`:

```sql
select proname, pronargs from pg_proc
where proname = 'match_mission_candidates';
```
Expected: 1 row, `pronargs=3`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260511000000_match_mission_candidates.sql
git commit -m "feat(db): match_mission_candidates RPC (5-component scoring)"
```

---

### Task 2: TS port of scoring + tests (TDD)

**Files:**
- Create: `lib/missions/scoring.ts`, `tests/missions/scoring.test.ts`

This is a TypeScript mirror of the SQL RPC. Used by integration tests to verify the SQL produces the same results, and by UI helpers (e.g., showing tooltips with rebuilt breakdown when needed).

- [ ] **Step 1: Write the failing tests in `tests/missions/scoring.test.ts`**

```ts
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
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 800_000, max: 2_000_000 })).toBe(15);
  });
  it('returns 10 when investor min is within 50% above mission max', () => {
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 1_400_000, max: 5_000_000 })).toBe(10);
  });
  it('returns 0 when far above mission max', () => {
    expect(scoreTicket({ min: 100_000, max: 1_000_000 }, { min: 5_000_000, max: 10_000_000 })).toBe(0);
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
```

- [ ] **Step 2: Run — should FAIL**

```bash
pnpm test scoring
```
Expected: cannot find module `@/lib/missions/scoring`.

- [ ] **Step 3: Implement `lib/missions/scoring.ts`**

```ts
export type MissionScoringInput = {
  raiseStage: string | null;
  targetIndustries: string[];
  targetGeographies: string[];
  targetMinTicket: number | null;
  targetMaxTicket: number | null;
};

export type InvestorScoringInput = {
  stages: string[];
  industryFocus: string[];
  geoFocus: string[];
  minTicketEur: number | null;
  maxTicketEur: number | null;
};

export type ScoreBreakdown = {
  stage: number;
  industry: number;
  geo: number;
  ticket: number;
  semantic: number;
  total: number;
};

export type Tier = 1 | 2 | 3;

export function scoreStage(missionStage: string | null, investorStages: string[]): number {
  if (missionStage === null) return 12.5;
  return investorStages.includes(missionStage) ? 25 : 0;
}

export function scoreIndustry(missionIndustries: string[], investorIndustries: string[]): number {
  if (missionIndustries.length === 0) return 12.5;
  if (investorIndustries.length === 0) return 0;
  const set = new Set(investorIndustries);
  const inter = missionIndustries.filter((x) => set.has(x)).length;
  return Math.min(25, (25 * inter) / missionIndustries.length);
}

export function scoreGeo(missionGeos: string[], investorGeos: string[]): number {
  if (missionGeos.length === 0) return 7.5;
  const set = new Set(investorGeos);
  return missionGeos.some((x) => set.has(x)) ? 15 : 0;
}

export function scoreTicket(
  mission: { min: number | null; max: number | null },
  investor: { min: number | null; max: number | null },
): number {
  const { min: mMin, max: mMax } = mission;
  const { min: iMin, max: iMax } = investor;
  if (mMin === null && mMax === null) return 10;
  if (iMin === null || iMax === null) return 0;

  const fitsInside =
    mMin !== null && mMax !== null && iMin >= mMin && iMax <= mMax;
  if (fitsInside) return 20;

  const overlaps =
    (mMin === null || iMax >= mMin) && (mMax === null || iMin <= mMax);
  if (overlaps) return 15;

  if (mMax !== null && iMin > mMax && (iMin - mMax) / mMax < 0.5) return 10;
  if (mMin !== null && iMax < mMin && (mMin - iMax) / mMin < 0.5) return 10;
  return 0;
}

export function scoreSemantic(cosineSimilarity: number): number {
  return 15 * Math.max(0, cosineSimilarity);
}

export function computeTier(score: number): Tier | null {
  if (score >= 75) return 1;
  if (score >= 60) return 2;
  if (score >= 45) return 3;
  return null;
}

export function scoreCandidate(input: {
  mission: MissionScoringInput;
  investor: InvestorScoringInput;
  cosineSimilarity: number;
}): ScoreBreakdown {
  const stage = scoreStage(input.mission.raiseStage, input.investor.stages);
  const industry = scoreIndustry(input.mission.targetIndustries, input.investor.industryFocus);
  const geo = scoreGeo(input.mission.targetGeographies, input.investor.geoFocus);
  const ticket = scoreTicket(
    { min: input.mission.targetMinTicket, max: input.mission.targetMaxTicket },
    { min: input.investor.minTicketEur, max: input.investor.maxTicketEur },
  );
  const semantic = scoreSemantic(input.cosineSimilarity);
  const total = stage + industry + geo + ticket + semantic;
  return { stage, industry, geo, ticket, semantic, total };
}
```

- [ ] **Step 4: Run — should PASS**

```bash
pnpm test scoring
```
Expected: all tests green.

- [ ] **Step 5: Commit**

```bash
git add lib/missions/scoring.ts tests/missions/scoring.test.ts
git commit -m "feat(missions): TS scoring port + tests"
```

---

### Task 3: Zod schemas (`lib/missions/schema.ts`) + tests

**Files:**
- Create: `lib/missions/schema.ts`, `tests/missions/schema.test.ts`

- [ ] **Step 1: Write `lib/missions/schema.ts`**

```ts
import { z } from 'zod';

// ─── Clients ────────────────────────────────────────────────

export const ClientInputSchema = z.object({
  founder_name: z.string().min(1, 'Nom du fondateur requis').max(200),
  startup_name: z.string().min(1, 'Nom de la startup requis').max(200),
  startup_website: z.string().url().or(z.literal('')).optional().nullable(),
  contact_email: z.string().email().or(z.literal('')).optional().nullable(),
  notes: z.string().max(5000).optional().nullable(),
});
export type ClientInput = z.infer<typeof ClientInputSchema>;

// ─── Missions ───────────────────────────────────────────────

export const MISSION_STATUSES = [
  'draft',
  'targeting',
  'shortlisted',
  'published',
  'archived',
] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];

export const RAISE_STAGES = [
  'pre_seed',
  'seed',
  'series_a',
  'series_b',
  'series_c',
  'growth',
] as const;
export type RaiseStage = (typeof RAISE_STAGES)[number];

export const TractionSchema = z
  .object({
    arr_eur: z.number().int().nonnegative().optional(),
    growth_pct: z.number().optional(),
    customers: z.number().int().nonnegative().optional(),
    headline: z.string().max(500).optional(),
  })
  .partial()
  .optional()
  .nullable();
export type Traction = z.infer<typeof TractionSchema>;

export const MissionInputSchema = z
  .object({
    client_id: z.string().uuid(),
    title: z.string().min(1, 'Titre requis').max(200),
    pitch: z
      .string()
      .min(50, 'Le pitch doit faire au moins 50 caractères pour un embedding utile')
      .max(5000),
    one_liner: z.string().max(200).optional().nullable(),
    raise_amount_eur: z.number().int().positive().optional().nullable(),
    raise_stage: z.enum(RAISE_STAGES).optional().nullable(),
    target_industries: z.array(z.string().min(1)).max(20).default([]),
    target_geographies: z.array(z.string().min(1)).max(20).default([]),
    target_min_ticket: z.number().int().positive().optional().nullable(),
    target_max_ticket: z.number().int().positive().optional().nullable(),
    traction: TractionSchema,
  })
  .refine(
    (m) =>
      m.target_min_ticket === null ||
      m.target_min_ticket === undefined ||
      m.target_max_ticket === null ||
      m.target_max_ticket === undefined ||
      m.target_min_ticket <= m.target_max_ticket,
    { message: 'target_min_ticket doit être ≤ target_max_ticket', path: ['target_max_ticket'] },
  );
export type MissionInput = z.infer<typeof MissionInputSchema>;

// ─── Save shortlist ─────────────────────────────────────────

export const SelectedTargetSchema = z.object({
  investor_id: z.string().uuid(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
  score: z.number(),
  score_breakdown: z.object({
    stage: z.number(),
    industry: z.number(),
    geo: z.number(),
    ticket: z.number(),
    semantic: z.number(),
    total: z.number(),
  }),
});
export type SelectedTarget = z.infer<typeof SelectedTargetSchema>;

export const SaveShortlistInputSchema = z.object({
  mission_id: z.string().uuid(),
  selected: z.array(SelectedTargetSchema).max(500),
});

// ─── Update single target ───────────────────────────────────

export const TargetPatchSchema = z
  .object({
    tier_override: z.union([z.literal(1), z.literal(2), z.literal(3), z.null()]).optional(),
    consultant_angle: z.string().max(2000).optional().nullable(),
    consultant_notes: z.string().max(5000).optional().nullable(),
  })
  .refine((p) => Object.keys(p).length > 0, { message: 'Au moins un champ requis' });
export type TargetPatch = z.infer<typeof TargetPatchSchema>;
```

- [ ] **Step 2: Write tests `tests/missions/schema.test.ts`**

```ts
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
```

- [ ] **Step 3: Run — should PASS**

```bash
pnpm test schema
```
Expected: all schema tests green.

- [ ] **Step 4: Commit**

```bash
git add lib/missions/schema.ts tests/missions/schema.test.ts
git commit -m "feat(missions): Zod schemas + validation tests"
```

---

### Task 4: URL filters (`lib/missions/filters.ts`) + tests

**Files:**
- Create: `lib/missions/filters.ts`, `tests/missions/filters.test.ts`

- [ ] **Step 1: Write `lib/missions/filters.ts`**

```ts
import { z } from 'zod';
import { RAISE_STAGES } from './schema';

export const TargetingFiltersSchema = z.object({
  stages: z.array(z.enum(RAISE_STAGES)).default([]),
  industries: z.array(z.string()).default([]),
  geographies: z.array(z.string()).default([]),
  ticketMin: z.number().int().nonnegative().nullable().default(null),
  ticketMax: z.number().int().nonnegative().nullable().default(null),
  ignoreFilters: z.boolean().default(false),
  limit: z.number().int().positive().max(1000).default(500),
});
export type TargetingFilters = z.infer<typeof TargetingFiltersSchema>;

export function emptyFilters(): TargetingFilters {
  return {
    stages: [],
    industries: [],
    geographies: [],
    ticketMin: null,
    ticketMax: null,
    ignoreFilters: false,
    limit: 500,
  };
}

export function filtersToParams(f: TargetingFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.stages.length) p.set('stage', f.stages.join(','));
  if (f.industries.length) p.set('industry', f.industries.join(','));
  if (f.geographies.length) p.set('geo', f.geographies.join(','));
  if (f.ticketMin !== null) p.set('tmin', String(f.ticketMin));
  if (f.ticketMax !== null) p.set('tmax', String(f.ticketMax));
  if (f.ignoreFilters) p.set('ignore', '1');
  if (f.limit !== 500) p.set('limit', String(f.limit));
  return p;
}

export function paramsToFilters(p: URLSearchParams): TargetingFilters {
  const stagesRaw = p.get('stage')?.split(',').filter(Boolean) ?? [];
  const stages = stagesRaw.filter((s): s is (typeof RAISE_STAGES)[number] =>
    (RAISE_STAGES as readonly string[]).includes(s),
  );
  const limitRaw = p.get('limit') ? Number(p.get('limit')) : 500;
  const limit = Math.min(Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 500), 1000);
  return {
    stages,
    industries: p.get('industry')?.split(',').filter(Boolean) ?? [],
    geographies: p.get('geo')?.split(',').filter(Boolean) ?? [],
    ticketMin: p.get('tmin') ? Number(p.get('tmin')) : null,
    ticketMax: p.get('tmax') ? Number(p.get('tmax')) : null,
    ignoreFilters: p.get('ignore') === '1',
    limit,
  };
}

export function hasAnyFilter(f: TargetingFilters): boolean {
  return (
    f.stages.length > 0 ||
    f.industries.length > 0 ||
    f.geographies.length > 0 ||
    f.ticketMin !== null ||
    f.ticketMax !== null
  );
}
```

- [ ] **Step 2: Write tests `tests/missions/filters.test.ts`**

```ts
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
      stages: ['seed', 'series_a'] as const,
      industries: ['fintech', 'saas'],
      geographies: ['FR', 'DE'],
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
    const p = new URLSearchParams({ stage: 'seed,not_a_stage' });
    const f = paramsToFilters(p);
    expect(f.stages).toEqual(['seed']);
  });

  it('caps limit at 1000', () => {
    const p = new URLSearchParams({ limit: '5000' });
    expect(paramsToFilters(p).limit).toBe(1000);
  });

  it('parses ignore=1 as true', () => {
    expect(paramsToFilters(new URLSearchParams({ ignore: '1' })).ignoreFilters).toBe(true);
    expect(paramsToFilters(new URLSearchParams({ ignore: 'true' })).ignoreFilters).toBe(false);
  });
});

describe('hasAnyFilter', () => {
  it('false on empty filters', () => {
    expect(hasAnyFilter(emptyFilters())).toBe(false);
  });
  it('true when stages set', () => {
    expect(hasAnyFilter({ ...emptyFilters(), stages: ['seed'] })).toBe(true);
  });
  it('true when ticketMin set', () => {
    expect(hasAnyFilter({ ...emptyFilters(), ticketMin: 100_000 })).toBe(true);
  });
});
```

- [ ] **Step 3: Run — should PASS**

```bash
pnpm test filters
```

- [ ] **Step 4: Commit**

```bash
git add lib/missions/filters.ts tests/missions/filters.test.ts
git commit -m "feat(missions): URL filters parse + tests"
```

---

### Task 5: RPC wrapper (`lib/missions/match.ts`) + status helpers + tests

**Files:**
- Create: `lib/missions/match.ts`, `lib/missions/status.ts`, `tests/missions/status.test.ts`

- [ ] **Step 1: Write `lib/missions/status.ts`**

```ts
import type { MissionStatus } from './schema';

export const STATUS_LABEL: Record<MissionStatus, string> = {
  draft: 'Brouillon',
  targeting: 'Ciblage',
  shortlisted: 'Shortlistée',
  published: 'Publiée',
  archived: 'Archivée',
};

export const STATUS_COLOR: Record<MissionStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  targeting: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  shortlisted: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  archived: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
};

// Allowed manual transitions (consultant clicks the dropdown).
// archived is reachable from any state except published (publishing is rare; archive a published
// mission only by passing through archived explicitly via a follow-up click).
const TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  draft: ['draft', 'targeting', 'archived'],
  targeting: ['targeting', 'draft', 'shortlisted', 'archived'],
  shortlisted: ['shortlisted', 'targeting', 'published', 'archived'],
  published: ['published', 'shortlisted', 'archived'],
  archived: ['archived', 'draft'],
};

export function canTransition(from: MissionStatus, to: MissionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: MissionStatus): MissionStatus[] {
  return TRANSITIONS[from];
}
```

- [ ] **Step 2: Write tests `tests/missions/status.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { canTransition, nextStatuses, STATUS_LABEL } from '@/lib/missions/status';

describe('canTransition', () => {
  it('allows draft → targeting', () => {
    expect(canTransition('draft', 'targeting')).toBe(true);
  });
  it('rejects draft → published (must go through targeting + shortlisted)', () => {
    expect(canTransition('draft', 'published')).toBe(false);
  });
  it('allows shortlisted → published', () => {
    expect(canTransition('shortlisted', 'published')).toBe(true);
  });
  it('allows backward shortlisted → targeting', () => {
    expect(canTransition('shortlisted', 'targeting')).toBe(true);
  });
  it('allows archive from any non-published state', () => {
    expect(canTransition('draft', 'archived')).toBe(true);
    expect(canTransition('targeting', 'archived')).toBe(true);
    expect(canTransition('shortlisted', 'archived')).toBe(true);
    expect(canTransition('published', 'archived')).toBe(true);
  });
  it('allows resurrecting archived → draft', () => {
    expect(canTransition('archived', 'draft')).toBe(true);
  });
  it('rejects archived → published directly', () => {
    expect(canTransition('archived', 'published')).toBe(false);
  });
});

describe('nextStatuses', () => {
  it('returns the current status as a no-op option', () => {
    expect(nextStatuses('draft')).toContain('draft');
  });
});

describe('STATUS_LABEL', () => {
  it('has a French label per status', () => {
    expect(STATUS_LABEL.draft).toBe('Brouillon');
    expect(STATUS_LABEL.shortlisted).toBe('Shortlistée');
  });
});
```

- [ ] **Step 3: Write `lib/missions/match.ts`**

```ts
import { adminSupabase } from '@/lib/supabase/admin';
import type { TargetingFilters } from './filters';
import type { ScoreBreakdown, Tier } from './scoring';
import { computeTier } from './scoring';

export type MatchedCandidate = {
  investor_id: string;
  total_score: number;
  stage_score: number;
  industry_score: number;
  geo_score: number;
  ticket_score: number;
  semantic_score: number;
  tier: Tier | null;
};

export type MatchedRow = MatchedCandidate & {
  name: string;
  type: string | null;
  city: string | null;
  country: string | null;
  stages: string[];
  industry_focus: string[];
  geo_focus: string[];
  min_ticket_eur: number | null;
  max_ticket_eur: number | null;
};

const INVESTOR_COLS =
  'id, name, type, city, country, stages, industry_focus, geo_focus, min_ticket_eur, max_ticket_eur';

/**
 * Calls the match_mission_candidates RPC and joins the result with the investors table
 * (in two queries — RPC for ranking, then a single .in() lookup for display columns).
 *
 * The mission MUST have pitch_embedding set; otherwise the RPC throws.
 */
export async function matchMissionCandidates(
  missionId: string,
  filters: TargetingFilters,
): Promise<MatchedRow[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  const { data: ranked, error: rpcErr } = await sb.rpc('match_mission_candidates', {
    p_mission_id: missionId,
    p_ignore_filters: filters.ignoreFilters,
    p_limit: filters.limit,
  });
  if (rpcErr) throw rpcErr;
  const rows = (ranked ?? []) as Array<Omit<MatchedCandidate, 'tier'>>;
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.investor_id);
  const { data: investors, error: invErr } = await sb
    .from('investors')
    .select(INVESTOR_COLS)
    .in('id', ids);
  if (invErr) throw invErr;
  const byId = new Map<string, Record<string, unknown>>();
  for (const inv of investors as Array<Record<string, unknown>>) {
    byId.set(inv.id as string, inv);
  }

  return rows
    .map((r) => {
      const inv = byId.get(r.investor_id);
      if (!inv) return null;
      return {
        ...r,
        tier: computeTier(Number(r.total_score)),
        name: inv.name as string,
        type: (inv.type as string | null) ?? null,
        city: (inv.city as string | null) ?? null,
        country: (inv.country as string | null) ?? null,
        stages: (inv.stages as string[] | null) ?? [],
        industry_focus: (inv.industry_focus as string[] | null) ?? [],
        geo_focus: (inv.geo_focus as string[] | null) ?? [],
        min_ticket_eur: (inv.min_ticket_eur as number | null) ?? null,
        max_ticket_eur: (inv.max_ticket_eur as number | null) ?? null,
      } as MatchedRow;
    })
    .filter((x): x is MatchedRow => x !== null);
}

export function buildScoreBreakdown(c: MatchedCandidate): ScoreBreakdown {
  return {
    stage: Number(c.stage_score),
    industry: Number(c.industry_score),
    geo: Number(c.geo_score),
    ticket: Number(c.ticket_score),
    semantic: Number(c.semantic_score),
    total: Number(c.total_score),
  };
}
```

- [ ] **Step 4: Run tests**

```bash
pnpm test missions
```
Expected: scoring + schema + filters + status all green.

- [ ] **Step 5: Commit**

```bash
git add lib/missions/match.ts lib/missions/status.ts tests/missions/status.test.ts
git commit -m "feat(missions): RPC wrapper + status transitions"
```

---

## Phase B — Clients CRUD (Tasks 6-9)

### Task 6: Add shadcn primitives needed in Plan 3

The 5 shadcn primitives (`checkbox`, `select`, `textarea`, `badge`, `dialog`) are not yet installed. Install them now so subsequent tasks can use them.

**Files:**
- Create: `components/ui/checkbox.tsx`, `components/ui/select.tsx`, `components/ui/textarea.tsx`, `components/ui/badge.tsx`, `components/ui/dialog.tsx`

- [ ] **Step 1: Add the primitives via shadcn CLI**

```bash
pnpm dlx shadcn@latest add checkbox select textarea badge dialog
```
When prompted to overwrite, answer **no** for any existing files. Expected output: 5 new files in `components/ui/`.

- [ ] **Step 2: Verify they import cleanly**

```bash
pnpm tsc --noEmit
```
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add components/ui/checkbox.tsx components/ui/select.tsx components/ui/textarea.tsx components/ui/badge.tsx components/ui/dialog.tsx
git commit -m "chore(ui): add shadcn checkbox/select/textarea/badge/dialog"
```

---

### Task 7: Clients server actions + list page

**Files:**
- Create: `app/admin/clients/actions.ts`
- Modify: `app/admin/clients/page.tsx`

- [ ] **Step 1: Write `app/admin/clients/actions.ts`**

```ts
'use server';

import { revalidatePath } from 'next/cache';
import { ClientInputSchema, type ClientInput } from '@/lib/missions/schema';
import { adminSupabase } from '@/lib/supabase/admin';

export type ClientListItem = {
  id: string;
  founder_name: string;
  startup_name: string;
  contact_email: string | null;
  startup_website: string | null;
  created_at: string;
};

export async function listClients(): Promise<ClientListItem[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('clients')
    .select('id, founder_name, startup_name, contact_email, startup_website, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as ClientListItem[];
}

export async function getClient(id: string): Promise<ClientListItem | null> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('clients')
    .select('id, founder_name, startup_name, contact_email, startup_website, notes, created_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data as ClientListItem | null) ?? null;
}

export async function createClient(input: ClientInput): Promise<{ id: string }> {
  const parsed = ClientInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('clients')
    .insert({
      ...parsed,
      startup_website: parsed.startup_website || null,
      contact_email: parsed.contact_email || null,
    })
    .select('id')
    .single();
  if (error) throw error;
  revalidatePath('/admin/clients');
  return { id: data.id as string };
}

export async function updateClient(id: string, input: ClientInput): Promise<void> {
  const parsed = ClientInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { error } = await sb
    .from('clients')
    .update({
      ...parsed,
      startup_website: parsed.startup_website || null,
      contact_email: parsed.contact_email || null,
    })
    .eq('id', id);
  if (error) throw error;
  revalidatePath('/admin/clients');
  revalidatePath(`/admin/clients/${id}`);
}
```

- [ ] **Step 2: Replace `app/admin/clients/page.tsx`**

```tsx
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { listClients } from './actions';

export const dynamic = 'force-dynamic';

export default async function ClientsPage() {
  const clients = await listClients();

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Clients</h1>
          <p className="text-muted-foreground">
            {clients.length} fondateur{clients.length > 1 ? 's' : ''} accompagné
            {clients.length > 1 ? 's' : ''}.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/clients/new">+ Nouveau client</Link>
        </Button>
      </div>

      {clients.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun client pour l'instant.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2">Fondateur</th>
              <th className="pb-2">Startup</th>
              <th className="pb-2">Email</th>
              <th className="pb-2 text-right">Créé</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id} className="border-t">
                <td className="py-2">
                  <Link href={`/admin/clients/${c.id}`} className="font-medium hover:underline">
                    {c.founder_name}
                  </Link>
                </td>
                <td className="py-2">{c.startup_name}</td>
                <td className="py-2 text-muted-foreground">{c.contact_email ?? '—'}</td>
                <td className="py-2 text-right text-xs text-muted-foreground">
                  {new Date(c.created_at).toLocaleDateString('fr-FR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Verify build**

```bash
pnpm build
```
Expected: green; the placeholder import in `page.tsx` is gone.

- [ ] **Step 4: Commit**

```bash
git add app/admin/clients/actions.ts app/admin/clients/page.tsx
git commit -m "feat(clients): server actions + list page"
```

---

### Task 8: Client form component + create page

**Files:**
- Create: `components/client-form.tsx`, `app/admin/clients/new/page.tsx`

- [ ] **Step 1: Write `components/client-form.tsx`**

```tsx
'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ClientInputSchema, type ClientInput } from '@/lib/missions/schema';

type Props = {
  initial?: Partial<ClientInput>;
  submitLabel: string;
  onSubmit: (input: ClientInput) => Promise<{ id: string } | void>;
};

export function ClientForm({ initial, submitLabel, onSubmit }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleSubmit(formData: FormData) {
    const raw = {
      founder_name: String(formData.get('founder_name') ?? ''),
      startup_name: String(formData.get('startup_name') ?? ''),
      startup_website: String(formData.get('startup_website') ?? ''),
      contact_email: String(formData.get('contact_email') ?? ''),
      notes: String(formData.get('notes') ?? ''),
    };
    const parsed = ClientInputSchema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0];
        if (typeof k === 'string') fieldErrors[k] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await onSubmit(parsed.data);
        toast.success('Client enregistré');
        if (result && 'id' in result) router.push(`/admin/clients/${result.id}`);
        else router.refresh();
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <form action={handleSubmit} className="max-w-xl space-y-4">
      <Field id="founder_name" label="Nom du fondateur" error={errors.founder_name}>
        <Input
          id="founder_name"
          name="founder_name"
          defaultValue={initial?.founder_name ?? ''}
          required
          autoFocus
        />
      </Field>

      <Field id="startup_name" label="Nom de la startup" error={errors.startup_name}>
        <Input id="startup_name" name="startup_name" defaultValue={initial?.startup_name ?? ''} required />
      </Field>

      <Field id="startup_website" label="Site web (optionnel)" error={errors.startup_website}>
        <Input
          id="startup_website"
          name="startup_website"
          type="url"
          placeholder="https://"
          defaultValue={initial?.startup_website ?? ''}
        />
      </Field>

      <Field id="contact_email" label="Email de contact (optionnel)" error={errors.contact_email}>
        <Input
          id="contact_email"
          name="contact_email"
          type="email"
          defaultValue={initial?.contact_email ?? ''}
        />
      </Field>

      <Field id="notes" label="Notes internes (optionnel)" error={errors.notes}>
        <Textarea id="notes" name="notes" rows={3} defaultValue={initial?.notes ?? ''} />
      </Field>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Enregistrement…' : submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
```

- [ ] **Step 2: Write `app/admin/clients/new/page.tsx`**

```tsx
'use client';

import { ClientForm } from '@/components/client-form';
import { createClient } from '../actions';

export default function NewClientPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Nouveau client</h1>
      <ClientForm submitLabel="Créer le client" onSubmit={createClient} />
    </div>
  );
}
```

- [ ] **Step 3: Manual smoke (start dev, sign in, navigate `/admin/clients/new`)**

```bash
pnpm dev
```
Open http://localhost:3000/admin/clients/new, fill the form with a test client, submit. Expected: redirect to `/admin/clients/<id>` (page 404 OK for now — built in Task 9), and the client appears in `/admin/clients`.

- [ ] **Step 4: Commit**

```bash
git add components/client-form.tsx app/admin/clients/new/page.tsx
git commit -m "feat(clients): create form"
```

---

### Task 9: Client detail / edit page

**Files:**
- Create: `app/admin/clients/[id]/page.tsx`

- [ ] **Step 1: Write the page (server component wrapper + client form)**

```tsx
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ClientForm } from '@/components/client-form';
import { adminSupabase } from '@/lib/supabase/admin';
import { getClient, updateClient } from '../actions';

export const dynamic = 'force-dynamic';

async function listMissionsForClient(clientId: string) {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('missions')
    .select('id, title, status, raise_stage, created_at')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data as Array<{
    id: string;
    title: string;
    status: string;
    raise_stage: string | null;
    created_at: string;
  }>;
}

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [client, missions] = await Promise.all([getClient(id), listMissionsForClient(id)]);
  if (!client) notFound();

  const update = async (input: Parameters<typeof updateClient>[1]) => {
    'use server';
    await updateClient(id, input);
  };

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin/clients" className="text-sm text-muted-foreground hover:underline">
          ← Tous les clients
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{client.founder_name}</h1>
        <p className="text-muted-foreground">{client.startup_name}</p>
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Détails</h2>
        <ClientForm initial={client} submitLabel="Mettre à jour" onSubmit={update} />
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Missions</h2>
          <Link
            href={`/admin/missions/new?client=${id}`}
            className="text-sm text-primary hover:underline"
          >
            + Nouvelle mission
          </Link>
        </div>
        {missions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune mission pour ce client.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {missions.map((m) => (
              <li key={m.id} className="flex items-center justify-between p-3">
                <Link href={`/admin/missions/${m.id}`} className="font-medium hover:underline">
                  {m.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {m.raise_stage ?? '—'} · {m.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
```

- [ ] **Step 2: Manual smoke**

Reload the page from Task 8's smoke test. Expected: form pre-filled with the client data, missions section empty, edit/save works.

- [ ] **Step 3: Commit**

```bash
git add app/admin/clients/[id]/page.tsx
git commit -m "feat(clients): detail + edit page with linked missions"
```

---

## Phase C — Missions CRUD (Tasks 10-15)

### Task 10: Missions server actions

**Files:**
- Create: `app/admin/missions/actions.ts`

- [ ] **Step 1: Write the file**

```ts
'use server';

import { revalidatePath } from 'next/cache';
import {
  MissionInputSchema,
  SaveShortlistInputSchema,
  TargetPatchSchema,
  type MissionInput,
  type MissionStatus,
  type SelectedTarget,
  type TargetPatch,
} from '@/lib/missions/schema';
import { canTransition } from '@/lib/missions/status';
import { adminSupabase } from '@/lib/supabase/admin';
import { defaultVoyageClient, embedTexts } from '@/lib/embeddings/voyage';

export type MissionListItem = {
  id: string;
  title: string;
  status: MissionStatus;
  raise_stage: string | null;
  raise_amount_eur: number | null;
  client_id: string;
  client_founder_name: string;
  client_startup_name: string;
  created_at: string;
  pitch_embedded: boolean;
};

export type MissionDetail = {
  id: string;
  client_id: string;
  title: string;
  pitch: string;
  one_liner: string | null;
  raise_amount_eur: number | null;
  raise_stage: string | null;
  target_industries: string[];
  target_geographies: string[];
  target_min_ticket: number | null;
  target_max_ticket: number | null;
  traction: Record<string, unknown> | null;
  status: MissionStatus;
  pitch_embedded: boolean;
  created_at: string;
  updated_at: string;
  client_founder_name: string;
  client_startup_name: string;
  shortlist_count: number;
};

const MISSION_COLS =
  'id, client_id, title, pitch, one_liner, raise_amount_eur, raise_stage, target_industries, target_geographies, target_min_ticket, target_max_ticket, traction, status, pitch_embedding, created_at, updated_at';

export async function listMissions(opts: { status?: MissionStatus | null } = {}): Promise<
  MissionListItem[]
> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  let q = sb
    .from('missions')
    .select(
      'id, title, status, raise_stage, raise_amount_eur, client_id, created_at, pitch_embedding, clients ( founder_name, startup_name )',
    )
    .order('created_at', { ascending: false })
    .limit(100);
  if (opts.status) q = q.eq('status', opts.status);
  const { data, error } = await q;
  if (error) throw error;
  return (data as Array<Record<string, unknown>>).map((row) => {
    const client = (row.clients as Record<string, unknown> | null) ?? {};
    return {
      id: row.id as string,
      title: row.title as string,
      status: row.status as MissionStatus,
      raise_stage: (row.raise_stage as string | null) ?? null,
      raise_amount_eur: (row.raise_amount_eur as number | null) ?? null,
      client_id: row.client_id as string,
      client_founder_name: (client.founder_name as string | null) ?? '?',
      client_startup_name: (client.startup_name as string | null) ?? '?',
      created_at: row.created_at as string,
      pitch_embedded: row.pitch_embedding !== null,
    };
  });
}

export async function getMission(id: string): Promise<MissionDetail | null> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('missions')
    .select(`${MISSION_COLS}, clients ( founder_name, startup_name )`)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const client = (row.clients as Record<string, unknown> | null) ?? {};

  const { count: shortlistCount, error: cntErr } = await sb
    .from('mission_targets')
    .select('id', { count: 'exact', head: true })
    .eq('mission_id', id);
  if (cntErr) throw cntErr;

  return {
    id: row.id as string,
    client_id: row.client_id as string,
    title: row.title as string,
    pitch: row.pitch as string,
    one_liner: (row.one_liner as string | null) ?? null,
    raise_amount_eur: (row.raise_amount_eur as number | null) ?? null,
    raise_stage: (row.raise_stage as string | null) ?? null,
    target_industries: (row.target_industries as string[] | null) ?? [],
    target_geographies: (row.target_geographies as string[] | null) ?? [],
    target_min_ticket: (row.target_min_ticket as number | null) ?? null,
    target_max_ticket: (row.target_max_ticket as number | null) ?? null,
    traction: (row.traction as Record<string, unknown> | null) ?? null,
    status: row.status as MissionStatus,
    pitch_embedded: row.pitch_embedding !== null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    client_founder_name: (client.founder_name as string | null) ?? '?',
    client_startup_name: (client.startup_name as string | null) ?? '?',
    shortlist_count: shortlistCount ?? 0,
  };
}

export async function createMission(input: MissionInput): Promise<{ id: string }> {
  const parsed = MissionInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('missions')
    .insert({
      ...parsed,
      status: 'draft',
      target_industries: parsed.target_industries,
      target_geographies: parsed.target_geographies,
    })
    .select('id')
    .single();
  if (error) throw error;
  revalidatePath('/admin/missions');
  return { id: data.id as string };
}

export async function updateMission(id: string, input: MissionInput): Promise<{ pitchChanged: boolean }> {
  const parsed = MissionInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data: existing, error: getErr } = await sb
    .from('missions')
    .select('pitch')
    .eq('id', id)
    .single();
  if (getErr) throw getErr;
  const pitchChanged = (existing.pitch as string) !== parsed.pitch;
  const patch: Record<string, unknown> = {
    ...parsed,
    updated_at: new Date().toISOString(),
  };
  if (pitchChanged) patch.pitch_embedding = null;
  const { error } = await sb.from('missions').update(patch).eq('id', id);
  if (error) throw error;
  revalidatePath(`/admin/missions/${id}`);
  revalidatePath('/admin/missions');
  return { pitchChanged };
}

export async function updateStatus(id: string, status: MissionStatus): Promise<void> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data: row, error: getErr } = await sb
    .from('missions')
    .select('status')
    .eq('id', id)
    .single();
  if (getErr) throw getErr;
  const from = row.status as MissionStatus;
  if (!canTransition(from, status)) {
    throw new Error(`Transition interdite : ${from} → ${status}`);
  }
  const { error } = await sb.from('missions').update({ status }).eq('id', id);
  if (error) throw error;
  revalidatePath(`/admin/missions/${id}`);
  revalidatePath('/admin/missions');
}

export async function embedPitch(id: string): Promise<void> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb.from('missions').select('pitch').eq('id', id).single();
  if (error) throw error;
  const pitch = (data.pitch as string) ?? '';
  if (pitch.length < 50) {
    throw new Error('Pitch trop court (< 50 chars) — édite la mission avant d\'embedder.');
  }
  const [embedding] = await embedTexts([pitch], defaultVoyageClient('document'));
  const { error: updErr } = await sb
    .from('missions')
    .update({ pitch_embedding: embedding })
    .eq('id', id);
  if (updErr) throw updErr;
  revalidatePath(`/admin/missions/${id}`);
}

export async function saveShortlist(
  missionId: string,
  selected: SelectedTarget[],
): Promise<{ inserted: number; updated: number; removed: number }> {
  const parsed = SaveShortlistInputSchema.parse({ mission_id: missionId, selected });
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  const { data: existing, error: exErr } = await sb
    .from('mission_targets')
    .select('id, investor_id')
    .eq('mission_id', missionId);
  if (exErr) throw exErr;
  const existingByInvestor = new Map<string, string>(
    (existing as Array<{ id: string; investor_id: string }>).map((r) => [r.investor_id, r.id]),
  );
  const selectedIds = new Set(parsed.selected.map((s) => s.investor_id));

  let inserted = 0;
  let updated = 0;

  if (parsed.selected.length > 0) {
    const rows = parsed.selected.map((s) => ({
      mission_id: missionId,
      investor_id: s.investor_id,
      tier: s.tier,
      score: s.score,
      score_breakdown: s.score_breakdown,
    }));
    const { data: upserted, error: upErr } = await sb
      .from('mission_targets')
      .upsert(rows, { onConflict: 'mission_id,investor_id' })
      .select('investor_id');
    if (upErr) throw upErr;
    for (const r of upserted as Array<{ investor_id: string }>) {
      if (existingByInvestor.has(r.investor_id)) updated += 1;
      else inserted += 1;
    }
  }

  const toDelete = (existing as Array<{ id: string; investor_id: string }>)
    .filter((r) => !selectedIds.has(r.investor_id))
    .map((r) => r.id);

  let removed = 0;
  if (toDelete.length > 0) {
    const { error: delErr } = await sb.from('mission_targets').delete().in('id', toDelete);
    if (delErr) throw delErr;
    removed = toDelete.length;
  }

  revalidatePath(`/admin/missions/${missionId}`);
  revalidatePath(`/admin/missions/${missionId}/targeting`);
  revalidatePath(`/admin/missions/${missionId}/shortlist`);
  return { inserted, updated, removed };
}

export async function updateTarget(targetId: string, patch: TargetPatch): Promise<void> {
  const parsed = TargetPatchSchema.parse(patch);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data: row, error: getErr } = await sb
    .from('mission_targets')
    .select('mission_id')
    .eq('id', targetId)
    .single();
  if (getErr) throw getErr;
  const { error } = await sb
    .from('mission_targets')
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq('id', targetId);
  if (error) throw error;
  revalidatePath(`/admin/missions/${row.mission_id}/shortlist`);
}
```

- [ ] **Step 2: Verify TypeScript**

```bash
pnpm tsc --noEmit
```
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/admin/missions/actions.ts
git commit -m "feat(missions): server actions (CRUD + status + embedPitch + shortlist)"
```

---

### Task 11: Mission status badge component

**Files:**
- Create: `components/mission-status-badge.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  STATUS_COLOR,
  STATUS_LABEL,
  nextStatuses,
} from '@/lib/missions/status';
import type { MissionStatus } from '@/lib/missions/schema';

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  return (
    <Badge variant="outline" className={STATUS_COLOR[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function MissionStatusDropdown({
  status,
  onChange,
}: {
  status: MissionStatus;
  onChange: (next: MissionStatus) => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  const options = nextStatuses(status);

  return (
    <Select
      value={status}
      disabled={pending}
      onValueChange={(value) => {
        startTransition(async () => {
          try {
            await onChange(value as MissionStatus);
            toast.success(`Statut → ${STATUS_LABEL[value as MissionStatus]}`);
          } catch (e) {
            toast.error(`Échec : ${(e as Error).message}`);
          }
        });
      }}
    >
      <SelectTrigger className="w-[200px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((s) => (
          <SelectItem key={s} value={s}>
            {STATUS_LABEL[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/mission-status-badge.tsx
git commit -m "feat(missions): status badge + dropdown"
```

---

### Task 12: Client combobox component

**Files:**
- Create: `components/client-combobox.tsx`

A simple controlled combobox that lets the consultant either pick an existing client or open a dialog to create a new one inline.

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ClientForm } from '@/components/client-form';
import { createClient, listClients, type ClientListItem } from '@/app/admin/clients/actions';

type Props = {
  value: string | null;
  onChange: (clientId: string) => void;
};

export function ClientCombobox({ value, onChange }: Props) {
  const [clients, setClients] = useState<ClientListItem[]>([]);
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => {
    startTransition(async () => {
      try {
        setClients(await listClients());
      } catch (e) {
        toast.error(`Impossible de charger les clients : ${(e as Error).message}`);
      }
    });
  }, []);

  return (
    <div className="flex items-center gap-2">
      <Select value={value ?? ''} onValueChange={onChange}>
        <SelectTrigger className="flex-1">
          <SelectValue placeholder="— Sélectionne un client —" />
        </SelectTrigger>
        <SelectContent>
          {clients.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.founder_name} · {c.startup_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline">
            + Nouveau
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau client</DialogTitle>
          </DialogHeader>
          <ClientForm
            submitLabel="Créer"
            onSubmit={async (input) => {
              const result = await createClient(input);
              const fresh = await listClients();
              setClients(fresh);
              onChange(result.id);
              setOpen(false);
              return result;
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/client-combobox.tsx
git commit -m "feat(missions): ClientCombobox with inline-create dialog"
```

---

### Task 13: Mission form component

**Files:**
- Create: `components/mission-form.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ClientCombobox } from '@/components/client-combobox';
import {
  MissionInputSchema,
  RAISE_STAGES,
  type MissionInput,
} from '@/lib/missions/schema';

type Props = {
  initial?: Partial<MissionInput>;
  defaultClientId?: string | null;
  submitLabel: string;
  onSubmit: (input: MissionInput) => Promise<{ id: string } | { pitchChanged: boolean } | void>;
};

const STAGE_LABEL: Record<(typeof RAISE_STAGES)[number], string> = {
  pre_seed: 'Pre-seed',
  seed: 'Seed',
  series_a: 'Series A',
  series_b: 'Series B',
  series_c: 'Series C',
  growth: 'Growth',
};

export function MissionForm({ initial, defaultClientId, submitLabel, onSubmit }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [clientId, setClientId] = useState<string | null>(
    (initial?.client_id as string | undefined) ?? defaultClientId ?? null,
  );
  const [raiseStage, setRaiseStage] = useState<string>(
    (initial?.raise_stage as string | undefined) ?? '',
  );

  function commaList(name: string, fd: FormData): string[] {
    return String(fd.get(name) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  function num(name: string, fd: FormData): number | null {
    const v = String(fd.get(name) ?? '').trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function handleSubmit(formData: FormData) {
    if (!clientId) {
      setErrors({ client_id: 'Sélectionne un client' });
      return;
    }
    const headline = String(formData.get('traction_headline') ?? '').trim();
    const traction = headline ? { headline } : null;
    const raw: MissionInput = {
      client_id: clientId,
      title: String(formData.get('title') ?? ''),
      pitch: String(formData.get('pitch') ?? ''),
      one_liner: String(formData.get('one_liner') ?? '') || null,
      raise_amount_eur: num('raise_amount_eur', formData),
      raise_stage: (raiseStage || null) as MissionInput['raise_stage'],
      target_industries: commaList('target_industries', formData),
      target_geographies: commaList('target_geographies', formData).map((g) => g.toUpperCase()),
      target_min_ticket: num('target_min_ticket', formData),
      target_max_ticket: num('target_max_ticket', formData),
      traction,
    };
    const parsed = MissionInputSchema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0];
        if (typeof k === 'string') fieldErrors[k] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await onSubmit(parsed.data);
        toast.success('Mission enregistrée');
        if (result && 'id' in result) {
          // Fire-and-forget pitch embedding via the API route (Task 15).
          fetch(`/api/missions/${result.id}/embed`, { method: 'POST' }).catch(() => {});
          router.push(`/admin/missions/${result.id}/targeting`);
        } else {
          router.refresh();
        }
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <form action={handleSubmit} className="max-w-2xl space-y-4">
      <Field id="client_id" label="Client" error={errors.client_id}>
        <ClientCombobox value={clientId} onChange={setClientId} />
      </Field>

      <Field id="title" label="Titre de la mission" error={errors.title}>
        <Input
          id="title"
          name="title"
          required
          placeholder="ex: Acme · Series A · 5M€"
          defaultValue={initial?.title ?? ''}
        />
      </Field>

      <Field
        id="pitch"
        label="Pitch (≥ 50 caractères, utilisé pour l'embedding)"
        error={errors.pitch}
      >
        <Textarea
          id="pitch"
          name="pitch"
          required
          rows={6}
          placeholder="Décris la startup, son marché, sa traction, ce qui la rend différente. ~150-300 mots."
          defaultValue={initial?.pitch ?? ''}
        />
      </Field>

      <Field id="one_liner" label="One-liner (optionnel, ≤ 200 chars)" error={errors.one_liner}>
        <Input
          id="one_liner"
          name="one_liner"
          maxLength={200}
          defaultValue={initial?.one_liner ?? ''}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="raise_amount_eur"
          label="Montant levée (EUR)"
          error={errors.raise_amount_eur}
        >
          <Input
            id="raise_amount_eur"
            name="raise_amount_eur"
            type="number"
            min={1}
            placeholder="ex: 5000000"
            defaultValue={initial?.raise_amount_eur ?? ''}
          />
        </Field>
        <Field id="raise_stage" label="Stage" error={errors.raise_stage}>
          <Select value={raiseStage} onValueChange={setRaiseStage}>
            <SelectTrigger id="raise_stage">
              <SelectValue placeholder="— Choisis —" />
            </SelectTrigger>
            <SelectContent>
              {RAISE_STAGES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STAGE_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field
        id="target_industries"
        label="Industries cibles (séparées par virgule)"
        error={errors.target_industries}
      >
        <Input
          id="target_industries"
          name="target_industries"
          placeholder="ex: fintech, saas, ai"
          defaultValue={initial?.target_industries?.join(', ') ?? ''}
        />
      </Field>

      <Field
        id="target_geographies"
        label="Géographies cibles (codes ISO2 séparés par virgule)"
        error={errors.target_geographies}
      >
        <Input
          id="target_geographies"
          name="target_geographies"
          placeholder="ex: FR, DE, GB"
          defaultValue={initial?.target_geographies?.join(', ') ?? ''}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="target_min_ticket" label="Ticket min (EUR)" error={errors.target_min_ticket}>
          <Input
            id="target_min_ticket"
            name="target_min_ticket"
            type="number"
            min={1}
            placeholder="ex: 100000"
            defaultValue={initial?.target_min_ticket ?? ''}
          />
        </Field>
        <Field id="target_max_ticket" label="Ticket max (EUR)" error={errors.target_max_ticket}>
          <Input
            id="target_max_ticket"
            name="target_max_ticket"
            type="number"
            min={1}
            placeholder="ex: 2000000"
            defaultValue={initial?.target_max_ticket ?? ''}
          />
        </Field>
      </div>

      <Field
        id="traction_headline"
        label="Traction (1 phrase, optionnel)"
        error={errors.traction}
      >
        <Input
          id="traction_headline"
          name="traction_headline"
          placeholder="ex: ARR 250k€, +15%/mois, 32 clients"
          defaultValue={
            (initial?.traction as { headline?: string } | null | undefined)?.headline ?? ''
          }
        />
      </Field>

      <div className="flex gap-2 pt-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Enregistrement…' : submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/mission-form.tsx
git commit -m "feat(missions): MissionForm (RHF-style native form + Zod)"
```

---

### Task 14: Mission list, create, overview, edit pages + embed API route

**Files:**
- Modify: `app/admin/missions/page.tsx`
- Create: `app/admin/missions/new/page.tsx`, `app/admin/missions/[id]/page.tsx`, `app/admin/missions/[id]/edit/page.tsx`, `app/api/missions/[id]/embed/route.ts`

- [ ] **Step 1: Replace `app/admin/missions/page.tsx`**

```tsx
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { MissionStatusBadge } from '@/components/mission-status-badge';
import { listMissions } from './actions';

export const dynamic = 'force-dynamic';

export default async function MissionsPage() {
  const missions = await listMissions();

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Missions</h1>
          <p className="text-muted-foreground">
            {missions.length} mandat{missions.length > 1 ? 's' : ''} de fundraising.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/missions/new">+ Nouvelle mission</Link>
        </Button>
      </div>

      {missions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune mission pour l'instant.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2">Mission</th>
              <th className="pb-2">Client</th>
              <th className="pb-2">Stage</th>
              <th className="pb-2">Statut</th>
              <th className="pb-2 text-right">Créée</th>
            </tr>
          </thead>
          <tbody>
            {missions.map((m) => (
              <tr key={m.id} className="border-t">
                <td className="py-2">
                  <Link href={`/admin/missions/${m.id}`} className="font-medium hover:underline">
                    {m.title}
                  </Link>
                  {!m.pitch_embedded && (
                    <span className="ml-2 text-xs text-amber-600">embedding manquant</span>
                  )}
                </td>
                <td className="py-2 text-muted-foreground">
                  {m.client_founder_name} · {m.client_startup_name}
                </td>
                <td className="py-2 text-muted-foreground">{m.raise_stage ?? '—'}</td>
                <td className="py-2">
                  <MissionStatusBadge status={m.status} />
                </td>
                <td className="py-2 text-right text-xs text-muted-foreground">
                  {new Date(m.created_at).toLocaleDateString('fr-FR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write `app/admin/missions/new/page.tsx`**

```tsx
'use client';

import { useSearchParams } from 'next/navigation';
import { MissionForm } from '@/components/mission-form';
import { createMission } from '../actions';

export default function NewMissionPage() {
  const sp = useSearchParams();
  const defaultClientId = sp.get('client');
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Nouvelle mission</h1>
      <p className="text-sm text-muted-foreground">
        Le pitch est embeddé automatiquement après création (~1s). Tu seras redirigé vers la page
        de ciblage.
      </p>
      <MissionForm
        defaultClientId={defaultClientId}
        submitLabel="Créer la mission"
        onSubmit={createMission}
      />
    </div>
  );
}
```

- [ ] **Step 3: Write `app/admin/missions/[id]/page.tsx` (overview)**

```tsx
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { MissionStatusDropdown } from '@/components/mission-status-badge';
import { getMission, updateStatus } from '../actions';
import type { MissionStatus } from '@/lib/missions/schema';

export const dynamic = 'force-dynamic';

export default async function MissionOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const m = await getMission(id);
  if (!m) notFound();

  const change = async (next: MissionStatus) => {
    'use server';
    await updateStatus(id, next);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <Link href="/admin/missions" className="text-sm text-muted-foreground hover:underline">
            ← Toutes les missions
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{m.title}</h1>
          <p className="text-muted-foreground">
            {m.client_founder_name} · {m.client_startup_name}
          </p>
        </div>
        <MissionStatusDropdown status={m.status} onChange={change} />
      </div>

      {!m.pitch_embedded && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          Le pitch n'est pas encore embeddé. Le matching ne sera pas fiable tant que ce n'est pas
          fait. Va sur <strong>Modifier</strong> et resauvegarde, ou attends quelques secondes
          puis recharge.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Stat label="Statut" value={m.status} />
        <Stat label="Stage" value={m.raise_stage ?? '—'} />
        <Stat
          label="Levée"
          value={m.raise_amount_eur ? `${(m.raise_amount_eur / 1_000_000).toFixed(1)}M€` : '—'}
        />
        <Stat label="Industries cibles" value={m.target_industries.join(', ') || '—'} />
        <Stat label="Géographies cibles" value={m.target_geographies.join(', ') || '—'} />
        <Stat
          label="Ticket cible"
          value={
            m.target_min_ticket || m.target_max_ticket
              ? `${m.target_min_ticket ? (m.target_min_ticket / 1_000).toLocaleString() + 'k' : '?'} – ${m.target_max_ticket ? (m.target_max_ticket / 1_000).toLocaleString() + 'k' : '?'} €`
              : '—'
          }
        />
        <Stat label="Shortlist" value={`${m.shortlist_count} target${m.shortlist_count > 1 ? 's' : ''}`} />
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Pitch</h2>
        <p className="whitespace-pre-wrap text-sm">{m.pitch}</p>
      </section>

      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href={`/admin/missions/${id}/edit`}>Modifier</Link>
        </Button>
        <Button asChild>
          <Link href={`/admin/missions/${id}/targeting`}>
            {m.shortlist_count > 0 ? 'Continuer le ciblage' : 'Lancer le ciblage'}
          </Link>
        </Button>
        {m.shortlist_count > 0 && (
          <Button asChild variant="outline">
            <Link href={`/admin/missions/${id}/shortlist`}>Voir la shortlist</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
    </div>
  );
}
```

- [ ] **Step 4: Write `app/admin/missions/[id]/edit/page.tsx`**

```tsx
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { MissionForm } from '@/components/mission-form';
import { getMission, updateMission } from '../../actions';
import type { MissionInput } from '@/lib/missions/schema';

export const dynamic = 'force-dynamic';

export default async function EditMissionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const m = await getMission(id);
  if (!m) notFound();

  const handle = async (input: MissionInput) => {
    'use server';
    const result = await updateMission(id, input);
    if (result.pitchChanged) {
      // Re-embed in the background — the client side fires the API after redirect.
    }
    return result;
  };

  const initial: Partial<MissionInput> = {
    client_id: m.client_id,
    title: m.title,
    pitch: m.pitch,
    one_liner: m.one_liner,
    raise_amount_eur: m.raise_amount_eur,
    raise_stage: m.raise_stage as MissionInput['raise_stage'],
    target_industries: m.target_industries,
    target_geographies: m.target_geographies,
    target_min_ticket: m.target_min_ticket,
    target_max_ticket: m.target_max_ticket,
    traction: m.traction as MissionInput['traction'],
  };

  return (
    <div className="space-y-6">
      <Link
        href={`/admin/missions/${id}`}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Retour à la mission
      </Link>
      <h1 className="text-2xl font-semibold">Modifier la mission</h1>
      <MissionForm initial={initial} submitLabel="Mettre à jour" onSubmit={handle} />
    </div>
  );
}
```

- [ ] **Step 5: Write `app/api/missions/[id]/embed/route.ts`**

```ts
import { NextResponse } from 'next/server';
import { embedPitch } from '@/app/admin/missions/actions';

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    await embedPitch(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
```

- [ ] **Step 6: Manual smoke (full flow)**

Start `pnpm dev`, then:
1. `/admin/clients/new` → create a client
2. `/admin/missions/new` → fill form, submit
3. Verify redirect lands on `/admin/missions/<id>/targeting` (page 404 OK — built next phase)
4. Browse back to `/admin/missions/<id>` → verify pitch is embedded (no amber banner). Wait 1-2s and refresh if needed.
5. Click "Modifier" → change the title → save → verify update.

- [ ] **Step 7: Commit**

```bash
git add app/admin/missions/page.tsx app/admin/missions/new/page.tsx app/admin/missions/[id]/page.tsx app/admin/missions/[id]/edit/page.tsx app/api/missions/[id]/embed/route.ts
git commit -m "feat(missions): list + new + overview + edit + embed API route"
```

---

### Task 15: Push to checkpoint commit

End of Phase C — useful checkpoint before the heavier targeting work.

- [ ] **Step 1: Run full type check + tests + lint**

```bash
pnpm tsc --noEmit && pnpm test && pnpm check
```
Expected: green across the board.

- [ ] **Step 2: Commit (no-op safety)**

```bash
git status
```
Expected: clean. If anything dangling, fix and commit.

---

## Phase D — Targeting page (Tasks 16-21)

### Task 16: Tier badge component

**Files:**
- Create: `components/tier-badge.tsx`

- [ ] **Step 1: Write the component**

```tsx
import { Badge } from '@/components/ui/badge';
import type { Tier } from '@/lib/missions/scoring';

const STYLES: Record<NonNullable<Tier> | 'none', { label: string; className: string }> = {
  1: {
    label: 'T1',
    className: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  },
  2: {
    label: 'T2',
    className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  },
  3: {
    label: 'T3',
    className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  },
  none: {
    label: '—',
    className: 'bg-muted text-muted-foreground',
  },
};

export function TierBadge({ tier }: { tier: Tier | null }) {
  const s = STYLES[tier ?? 'none'];
  return (
    <Badge variant="outline" className={s.className}>
      {s.label}
    </Badge>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/tier-badge.tsx
git commit -m "feat(missions): TierBadge component"
```

---

### Task 17: Match score bar component

**Files:**
- Create: `components/match-score-bar.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { ScoreBreakdown } from '@/lib/missions/scoring';

const COMPONENTS: Array<{
  key: keyof Omit<ScoreBreakdown, 'total'>;
  label: string;
  max: number;
  color: string;
}> = [
  { key: 'stage', label: 'Stage', max: 25, color: 'bg-blue-500' },
  { key: 'industry', label: 'Industry', max: 25, color: 'bg-violet-500' },
  { key: 'ticket', label: 'Ticket', max: 20, color: 'bg-amber-500' },
  { key: 'geo', label: 'Geo', max: 15, color: 'bg-emerald-500' },
  { key: 'semantic', label: 'Sémantique', max: 15, color: 'bg-rose-500' },
];

export function MatchScoreBar({ breakdown }: { breakdown: ScoreBreakdown }) {
  const total = breakdown.total;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center gap-2">
            <span className="w-8 text-right text-xs font-semibold tabular-nums">
              {Math.round(total)}
            </span>
            <div className="flex h-2 w-32 overflow-hidden rounded-full bg-muted">
              {COMPONENTS.map((c) => (
                <div
                  key={c.key}
                  className={c.color}
                  style={{ width: `${(breakdown[c.key] / 100) * 100}%` }}
                  aria-label={`${c.label} ${breakdown[c.key].toFixed(1)} / ${c.max}`}
                />
              ))}
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="right" className="space-y-1 text-xs">
          {COMPONENTS.map((c) => (
            <div key={c.key} className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{c.label}</span>
              <span className="tabular-nums">
                {breakdown[c.key].toFixed(1)} / {c.max}
              </span>
            </div>
          ))}
          <div className="mt-1 flex items-center justify-between border-t pt-1 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{breakdown.total.toFixed(1)} / 100</span>
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/match-score-bar.tsx
git commit -m "feat(missions): MatchScoreBar component"
```

---

### Task 18: Targeting filters component

**Files:**
- Create: `components/targeting-filters.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  emptyFilters,
  filtersToParams,
  paramsToFilters,
} from '@/lib/missions/filters';
import { RAISE_STAGES } from '@/lib/missions/schema';

const STAGE_LABEL: Record<(typeof RAISE_STAGES)[number], string> = {
  pre_seed: 'Pre-seed',
  seed: 'Seed',
  series_a: 'Series A',
  series_b: 'Series B',
  series_c: 'Series C',
  growth: 'Growth',
};

export function TargetingFilters({ pathname }: { pathname: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const current = paramsToFilters(new URLSearchParams(sp.toString()));
  const [stages, setStages] = useState<string[]>(current.stages);
  const [industries, setIndustries] = useState(current.industries.join(', '));
  const [geos, setGeos] = useState(current.geographies.join(', '));
  const [tmin, setTmin] = useState(current.ticketMin?.toString() ?? '');
  const [tmax, setTmax] = useState(current.ticketMax?.toString() ?? '');
  const [ignore, setIgnore] = useState(current.ignoreFilters);

  function apply() {
    startTransition(() => {
      const next = filtersToParams({
        stages: stages.filter((s): s is (typeof RAISE_STAGES)[number] =>
          (RAISE_STAGES as readonly string[]).includes(s),
        ),
        industries: industries.split(',').map((s) => s.trim()).filter(Boolean),
        geographies: geos.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
        ticketMin: tmin ? Number(tmin) : null,
        ticketMax: tmax ? Number(tmax) : null,
        ignoreFilters: ignore,
        limit: current.limit,
      });
      router.push(`${pathname}?${next.toString()}`);
    });
  }

  function reset() {
    startTransition(() => {
      const next = filtersToParams(emptyFilters());
      router.push(`${pathname}?${next.toString()}`);
    });
  }

  return (
    <aside className="space-y-5 rounded-md border p-4">
      <div>
        <h3 className="mb-2 text-sm font-semibold">Stages</h3>
        <div className="space-y-1.5">
          {RAISE_STAGES.map((s) => {
            const checked = stages.includes(s);
            return (
              <label key={s} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(v) => {
                    setStages((prev) =>
                      v ? [...prev, s] : prev.filter((x) => x !== s),
                    );
                  }}
                />
                {STAGE_LABEL[s]}
              </label>
            );
          })}
        </div>
      </div>

      <Field label="Industries (csv)">
        <Input
          value={industries}
          onChange={(e) => setIndustries(e.target.value)}
          placeholder="fintech, saas, ai"
        />
      </Field>

      <Field label="Géographies (ISO2 csv)">
        <Input
          value={geos}
          onChange={(e) => setGeos(e.target.value)}
          placeholder="FR, DE, GB"
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Ticket min (€)">
          <Input value={tmin} onChange={(e) => setTmin(e.target.value)} type="number" min={1} />
        </Field>
        <Field label="Ticket max (€)">
          <Input value={tmax} onChange={(e) => setTmax(e.target.value)} type="number" min={1} />
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={ignore}
          onCheckedChange={(v) => setIgnore(Boolean(v))}
        />
        Ignorer les filtres durs (explorer hors-cible)
      </label>

      <div className="flex gap-2">
        <Button size="sm" onClick={apply} disabled={pending}>
          Appliquer
        </Button>
        <Button size="sm" variant="outline" onClick={reset} disabled={pending}>
          Réinitialiser
        </Button>
      </div>
    </aside>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/targeting-filters.tsx
git commit -m "feat(missions): TargetingFilters sidebar (URL synced)"
```

---

### Task 19: Targeting table with selection state + Save action

**Files:**
- Create: `components/targeting-table.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { MatchScoreBar } from '@/components/match-score-bar';
import { TierBadge } from '@/components/tier-badge';
import { saveShortlist } from '@/app/admin/missions/actions';
import type { MatchedRow } from '@/lib/missions/match';
import type { SelectedTarget } from '@/lib/missions/schema';
import { buildScoreBreakdown } from '@/lib/missions/match';

type Props = {
  missionId: string;
  rows: MatchedRow[];
  initiallySelectedIds: string[];
};

export function TargetingTable({ missionId, rows, initiallySelectedIds }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initiallySelectedIds),
  );

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectByTier(tier: 1 | 2 | 3) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of rows) if (r.tier === tier) next.add(r.investor_id);
      return next;
    });
  }

  function clearAll() {
    setSelected(new Set());
  }

  function save() {
    const payload: SelectedTarget[] = rows
      .filter((r) => selected.has(r.investor_id))
      .map((r) => ({
        investor_id: r.investor_id,
        tier: r.tier,
        score: Number(r.total_score),
        score_breakdown: buildScoreBreakdown(r),
      }));

    startTransition(async () => {
      try {
        const result = await saveShortlist(missionId, payload);
        toast.success(
          `Shortlist sauvée : +${result.inserted} ajout, ${result.updated} màj, ${result.removed} retiré.`,
        );
        router.push(`/admin/missions/${missionId}/shortlist`);
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => selectByTier(1)}>
          Tout T1
        </Button>
        <Button size="sm" variant="outline" onClick={() => selectByTier(2)}>
          Tout T2
        </Button>
        <Button size="sm" variant="outline" onClick={() => selectByTier(3)}>
          Tout T3
        </Button>
        <Button size="sm" variant="ghost" onClick={clearAll}>
          Désélectionner
        </Button>
        <span className="ml-auto text-sm text-muted-foreground">
          {selected.size} sélectionné{selected.size > 1 ? 's' : ''} sur {rows.length}
        </span>
        <Button size="sm" disabled={pending} onClick={save}>
          {pending ? 'Sauvegarde…' : `Sauvegarder la shortlist (${selected.size})`}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          Aucun candidat ne matche les filtres. Élargis le ticket, retire une géographie, ou
          coche "Ignorer les filtres durs" pour explorer.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-8 pb-2"></th>
              <th className="pb-2">Tier</th>
              <th className="pb-2">Investor</th>
              <th className="pb-2">Type / Pays</th>
              <th className="pb-2">Score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const checked = selected.has(r.investor_id);
              return (
                <tr
                  key={r.investor_id}
                  className={`border-t ${r.tier === null ? 'opacity-50' : ''}`}
                >
                  <td className="py-2">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggle(r.investor_id)}
                    />
                  </td>
                  <td className="py-2">
                    <TierBadge tier={r.tier} />
                  </td>
                  <td className="py-2">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.industry_focus.slice(0, 3).join(', ') || '—'}
                    </p>
                  </td>
                  <td className="py-2 text-xs text-muted-foreground">
                    {r.type ?? '—'} · {r.country ?? '—'}
                  </td>
                  <td className="py-2">
                    <MatchScoreBar breakdown={buildScoreBreakdown(r)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/targeting-table.tsx
git commit -m "feat(missions): TargetingTable with selection + save"
```

---

### Task 20: Targeting page (server component) + searchParams hydration

**Files:**
- Create: `app/admin/missions/[id]/targeting/page.tsx`

- [ ] **Step 1: Write the page**

```tsx
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { TargetingFilters } from '@/components/targeting-filters';
import { TargetingTable } from '@/components/targeting-table';
import { getMission } from '../../actions';
import { adminSupabase } from '@/lib/supabase/admin';
import { matchMissionCandidates } from '@/lib/missions/match';
import {
  emptyFilters,
  filtersToParams,
  hasAnyFilter,
  paramsToFilters,
} from '@/lib/missions/filters';
import type { TargetingFilters as Filters } from '@/lib/missions/filters';

export const dynamic = 'force-dynamic';

async function getInitiallySelectedIds(missionId: string): Promise<string[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('mission_targets')
    .select('investor_id')
    .eq('mission_id', missionId);
  if (error) throw error;
  return ((data ?? []) as Array<{ investor_id: string }>).map((r) => r.investor_id);
}

export default async function TargetingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const m = await getMission(id);
  if (!m) notFound();

  // First-load hydration: if no searchParams at all and the mission has criteria,
  // redirect to the same URL with mission.target_* encoded as filters.
  const hasAnyParam = Object.keys(sp).length > 0;
  if (!hasAnyParam) {
    const hydrated: Filters = {
      stages: m.raise_stage ? [m.raise_stage as Filters['stages'][number]] : [],
      industries: m.target_industries,
      geographies: m.target_geographies,
      ticketMin: m.target_min_ticket,
      ticketMax: m.target_max_ticket,
      ignoreFilters: false,
      limit: 500,
    };
    if (hasAnyFilter(hydrated)) {
      const qs = filtersToParams(hydrated).toString();
      redirect(`/admin/missions/${id}/targeting?${qs}`);
    }
  }

  // Convert sp → URLSearchParams safely.
  const params2 = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (Array.isArray(v)) {
      for (const x of v) params2.append(k, x);
    } else if (v) {
      params2.set(k, v);
    }
  }
  const filters = paramsToFilters(params2);

  if (!m.pitch_embedded) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">{m.title} · Ciblage</h1>
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          Le pitch n'a pas encore été embeddé. Recharge la page dans quelques secondes, ou va sur{' '}
          <Link href={`/admin/missions/${id}/edit`} className="underline">
            la page Modifier
          </Link>{' '}
          pour le re-déclencher.
        </div>
      </div>
    );
  }

  let rows: Awaited<ReturnType<typeof matchMissionCandidates>> = [];
  let rpcError: string | null = null;
  try {
    rows = await matchMissionCandidates(id, filters);
  } catch (e) {
    rpcError = (e as Error).message;
  }
  const initiallySelectedIds = await getInitiallySelectedIds(id);

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <Link
            href={`/admin/missions/${id}`}
            className="text-sm text-muted-foreground hover:underline"
          >
            ← Retour à la mission
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{m.title} · Ciblage</h1>
          <p className="text-muted-foreground">
            {rows.length} candidats · filtres {filters.ignoreFilters ? 'désactivés' : 'actifs'}
          </p>
        </div>
      </div>

      {rpcError && (
        <p className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
          Erreur RPC : {rpcError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
        <TargetingFilters pathname={`/admin/missions/${id}/targeting`} />
        <TargetingTable
          missionId={id}
          rows={rows}
          initiallySelectedIds={initiallySelectedIds}
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Manual smoke**

1. Open `/admin/missions/<id>/targeting` from a freshly created mission
2. Expected: redirect adds `?stage=...&industry=...&geo=...&tmin=...&tmax=...` if the mission had criteria
3. Verify the table shows ranked candidates with tiers + score bars
4. Tweak a filter → URL updates → table re-renders
5. Toggle "Ignorer les filtres durs" → results expand
6. Select 5-10 rows + click "Sauvegarder la shortlist" → toast success → redirect to /shortlist (404 OK for now)
7. Re-open `/targeting` → checkboxes for the saved rows are pre-checked

- [ ] **Step 3: Commit**

```bash
git add app/admin/missions/[id]/targeting/page.tsx
git commit -m "feat(missions): targeting page (live matching, hydration, selection)"
```

---

### Task 21: Phase D checkpoint

- [ ] **Step 1: Run lint + typecheck + tests**

```bash
pnpm tsc --noEmit && pnpm test && pnpm check
```
Expected: all green.

- [ ] **Step 2: Verify git status clean**

```bash
git status
```
Expected: `nothing to commit, working tree clean`.

---

## Phase E — Shortlist page (Tasks 22-25)

### Task 22: Consultant angle editor (autosave)

**Files:**
- Create: `components/consultant-angle-editor.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Textarea } from '@/components/ui/textarea';
import { updateTarget } from '@/app/admin/missions/actions';

type Props = {
  targetId: string;
  initial: string | null;
  fieldName: 'consultant_angle' | 'consultant_notes';
  placeholder: string;
  rows?: number;
};

export function ConsultantAngleEditor({
  targetId,
  initial,
  fieldName,
  placeholder,
  rows = 4,
}: Props) {
  const [value, setValue] = useState(initial ?? '');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSavedRef = useRef(initial ?? '');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (value === lastSavedRef.current) {
      setStatus('idle');
      return;
    }
    setStatus('saving');
    timerRef.current = setTimeout(async () => {
      try {
        await updateTarget(targetId, { [fieldName]: value || null });
        lastSavedRef.current = value;
        setStatus('saved');
        setTimeout(() => setStatus('idle'), 1200);
      } catch (e) {
        setStatus('error');
        toast.error(`Sauvegarde échouée : ${(e as Error).message}`);
      }
    }, 800);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [value, targetId, fieldName]);

  return (
    <div className="space-y-1">
      <Textarea
        rows={rows}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="font-normal"
      />
      <p className="text-right text-xs text-muted-foreground">
        {value.length} chars · {status === 'saving' && 'sauvegarde…'}
        {status === 'saved' && 'sauvegardé ✓'}
        {status === 'error' && 'erreur'}
      </p>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/consultant-angle-editor.tsx
git commit -m "feat(missions): ConsultantAngleEditor (autosave debounced 800ms)"
```

---

### Task 23: Shortlist table component

**Files:**
- Create: `components/shortlist-table.tsx`

- [ ] **Step 1: Write the component**

```tsx
'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ConsultantAngleEditor } from '@/components/consultant-angle-editor';
import { MatchScoreBar } from '@/components/match-score-bar';
import { TierBadge } from '@/components/tier-badge';
import { updateTarget } from '@/app/admin/missions/actions';
import type { ScoreBreakdown, Tier } from '@/lib/missions/scoring';

export type ShortlistRow = {
  id: string;
  investor_id: string;
  investor_name: string;
  investor_country: string | null;
  investor_type: string | null;
  tier: Tier | null;
  tier_override: Tier | null;
  score: number;
  score_breakdown: ScoreBreakdown;
  consultant_angle: string | null;
  consultant_notes: string | null;
};

export function ShortlistTable({ rows }: { rows: ShortlistRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
        Shortlist vide — passe par le ciblage pour ajouter des fonds.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <ShortlistRowCard key={r.id} row={r} />
      ))}
    </div>
  );
}

function ShortlistRowCard({ row }: { row: ShortlistRow }) {
  const [pending, startTransition] = useTransition();
  const effectiveTier = row.tier_override ?? row.tier;

  function setTierOverride(value: string) {
    const next = value === 'auto' ? null : (Number(value) as Tier);
    startTransition(async () => {
      try {
        await updateTarget(row.id, { tier_override: next });
        toast.success(`Tier → ${next ?? 'auto'}`);
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <article className="space-y-3 rounded-md border p-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{row.investor_name}</h3>
          <p className="text-xs text-muted-foreground">
            {row.investor_type ?? '—'} · {row.investor_country ?? '—'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <MatchScoreBar breakdown={row.score_breakdown} />
          <TierBadge tier={effectiveTier} />
          <Select
            value={row.tier_override === null ? 'auto' : String(row.tier_override)}
            onValueChange={setTierOverride}
            disabled={pending}
          >
            <SelectTrigger className="w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto ({row.tier ?? '—'})</SelectItem>
              <SelectItem value="1">Forcer T1</SelectItem>
              <SelectItem value="2">Forcer T2</SelectItem>
              <SelectItem value="3">Forcer T3</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
            Angle (visible client en Plan 4)
          </p>
          <ConsultantAngleEditor
            targetId={row.id}
            initial={row.consultant_angle}
            fieldName="consultant_angle"
            placeholder="Pourquoi cet investisseur en particulier ? Quel angle pour l'email ? (~150-300 mots)"
          />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
            Notes privées
          </p>
          <ConsultantAngleEditor
            targetId={row.id}
            initial={row.consultant_notes}
            fieldName="consultant_notes"
            placeholder="Notes internes (jamais visibles client)."
          />
        </div>
      </div>
    </article>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add components/shortlist-table.tsx
git commit -m "feat(missions): ShortlistTable with tier override + angle editor"
```

---

### Task 24: Shortlist page

**Files:**
- Create: `app/admin/missions/[id]/shortlist/page.tsx`

- [ ] **Step 1: Write the page**

```tsx
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ShortlistTable, type ShortlistRow } from '@/components/shortlist-table';
import { adminSupabase } from '@/lib/supabase/admin';
import { computeTier } from '@/lib/missions/scoring';
import type { ScoreBreakdown, Tier } from '@/lib/missions/scoring';
import { getMission } from '../../actions';

export const dynamic = 'force-dynamic';

async function listShortlistRows(missionId: string): Promise<ShortlistRow[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('mission_targets')
    .select(
      'id, investor_id, tier, tier_override, score, score_breakdown, consultant_angle, consultant_notes, investors ( name, country, type )',
    )
    .eq('mission_id', missionId)
    .order('score', { ascending: false });
  if (error) throw error;
  return (data as Array<Record<string, unknown>>).map((row) => {
    const inv = (row.investors as Record<string, unknown> | null) ?? {};
    const breakdown = (row.score_breakdown as ScoreBreakdown | null) ?? {
      stage: 0,
      industry: 0,
      geo: 0,
      ticket: 0,
      semantic: 0,
      total: Number(row.score ?? 0),
    };
    const score = Number(row.score ?? 0);
    return {
      id: row.id as string,
      investor_id: row.investor_id as string,
      investor_name: (inv.name as string | null) ?? 'Inconnu',
      investor_country: (inv.country as string | null) ?? null,
      investor_type: (inv.type as string | null) ?? null,
      tier: ((row.tier as number | null) ?? computeTier(score)) as Tier | null,
      tier_override: (row.tier_override as Tier | null) ?? null,
      score,
      score_breakdown: breakdown,
      consultant_angle: (row.consultant_angle as string | null) ?? null,
      consultant_notes: (row.consultant_notes as string | null) ?? null,
    };
  });
}

export default async function ShortlistPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [m, rows] = await Promise.all([getMission(id), listShortlistRows(id)]);
  if (!m) notFound();

  const counts = { 1: 0, 2: 0, 3: 0, none: 0 };
  for (const r of rows) {
    const t = r.tier_override ?? r.tier;
    if (t === 1) counts[1] += 1;
    else if (t === 2) counts[2] += 1;
    else if (t === 3) counts[3] += 1;
    else counts.none += 1;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <Link
            href={`/admin/missions/${id}`}
            className="text-sm text-muted-foreground hover:underline"
          >
            ← Retour à la mission
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{m.title} · Shortlist</h1>
          <p className="text-muted-foreground">
            {rows.length} target{rows.length > 1 ? 's' : ''} · T1 {counts[1]} · T2 {counts[2]} ·
            T3 {counts[3]} · — {counts.none}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={`/admin/missions/${id}/targeting`}>← Modifier la sélection</Link>
        </Button>
      </div>

      <ShortlistTable rows={rows} />
    </div>
  );
}
```

- [ ] **Step 2: Manual smoke**

1. From the targeting page (Task 20), select 10 fonds + Save → land on this page
2. Verify all 10 cards render with score bars and tier badges
3. Edit `consultant_angle` for one row → wait 800 ms → see "sauvegardé ✓"
4. Refresh → angle is persisted
5. Change a tier override (e.g., "Forcer T1") → toast success → badge updates
6. Go back to targeting → verify checkboxes still show the 10 selected

- [ ] **Step 3: Commit**

```bash
git add app/admin/missions/[id]/shortlist/page.tsx
git commit -m "feat(missions): shortlist page with curation"
```

---

### Task 25: Phase E checkpoint

- [ ] **Step 1: Lint + typecheck + tests**

```bash
pnpm tsc --noEmit && pnpm test && pnpm check
```
Expected: green.

- [ ] **Step 2: Manual end-to-end smoke (full happy path)**

In a fresh browser session:
1. `/admin/clients/new` → create "Acme Founder · Acme Inc"
2. `/admin/missions/new` → pick Acme, title "Acme · Series A · 5M€", pitch ~200 words about AI for legaltech, raise_stage `series_a`, target_industries `legaltech, ai`, target_geographies `FR, DE, GB`, ticket 200k–2M
3. After redirect to /targeting, wait for embedding (~1s), refresh if amber banner
4. Verify ~50-200 candidates with reasonable scores
5. Select top 30 via "Tout T1" + manual additions → Save
6. On /shortlist, edit angles for 3 rows, override 1 tier
7. Back on /admin/missions/<id>, click status dropdown → "Shortlistée" → toast success
8. `/admin/missions` → mission appears with status `Shortlistée`

- [ ] **Step 3: Commit if anything tweaked**

```bash
git status
```
If clean: skip. Otherwise commit a polish step.

---

## Phase F — Polish, tests, smoke (Tasks 26-28)

### Task 26: Add an "Embedding" retry button on the overview page

If the Voyage call fails (rate limit, network), the consultant must be able to manually retry without editing the mission.

**Files:**
- Modify: `app/admin/missions/[id]/page.tsx`
- Create: `components/retry-embed-button.tsx`

- [ ] **Step 1: Create `components/retry-embed-button.tsx`**

```tsx
'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

export function RetryEmbedButton({ missionId }: { missionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function retry() {
    startTransition(async () => {
      try {
        const res = await fetch(`/api/missions/${missionId}/embed`, { method: 'POST' });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error ?? 'Échec inconnu');
        toast.success('Pitch embeddé');
        router.refresh();
      } catch (e) {
        toast.error(`Échec embedding : ${(e as Error).message}`);
      }
    });
  }

  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={retry}>
      {pending ? 'Embedding…' : 'Re-essayer l\'embedding'}
    </Button>
  );
}
```

- [ ] **Step 2: Use it in the overview banner**

In `app/admin/missions/[id]/page.tsx`, replace the `!m.pitch_embedded` banner block with:

```tsx
{!m.pitch_embedded && (
  <div className="flex items-center justify-between gap-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
    <span>
      Le pitch n'est pas encore embeddé. Le matching ne sera pas fiable tant que ce n'est pas
      fait.
    </span>
    <RetryEmbedButton missionId={id} />
  </div>
)}
```

Also add the import at the top:

```tsx
import { RetryEmbedButton } from '@/components/retry-embed-button';
```

- [ ] **Step 3: Manual test**

Force a failure path: temporarily break the Voyage key (e.g., rename the env var), create a mission, observe the banner appears, fix the env, click Retry, verify success.

- [ ] **Step 4: Commit**

```bash
git add components/retry-embed-button.tsx app/admin/missions/[id]/page.tsx
git commit -m "feat(missions): retry-embed button on overview"
```

---

### Task 27: RPC fixtures test (Supabase MCP) + final lint pass

The TS scoring is unit-tested but the SQL must produce the same results. Use Supabase MCP to seed a tiny fixture and assert.

**Files:**
- Create: `supabase/migrations/_test_match_mission_candidates.sql` (NOT applied; documentation only)

- [ ] **Step 1: Run an in-DB sanity check via MCP**

Use `mcp__claude_ai_Supabase__execute_sql`:

```sql
-- Pick the first mission with an embedding (created during E2E smoke).
with m as (
  select id from missions where pitch_embedding is not null limit 1
),
top as (
  select * from match_mission_candidates(
    (select id from m), false, 5
  )
)
select investor_id, total_score, stage_score, industry_score, geo_score, ticket_score, semantic_score
from top
order by total_score desc;
```
Expected: 5 rows, total_score = sum of components (within 0.01 rounding), stage/industry/geo/ticket/semantic in ranges [0..25 / 0..25 / 0..15 / 0..20 / 0..15].

- [ ] **Step 2: Spot-check one row vs TS scoring**

Pick the top row, fetch `investors.stages, industry_focus, geo_focus, min_ticket_eur, max_ticket_eur` and the mission criteria, then call `scoreCandidate(...)` in a Vitest scratch test or inline TS REPL. Confirm the components match within ±0.5 (rounding tolerance).

- [ ] **Step 3: Run all checks**

```bash
pnpm tsc --noEmit && pnpm test && pnpm check && pnpm build
```
Expected: green across the board, build artifacts produced.

- [ ] **Step 4: Commit any final polish**

```bash
git status
```
If anything dangling, commit. Else move on.

---

### Task 28: Final smoke E2E + create the merge tag

- [ ] **Step 1: Final manual E2E smoke (record screenshots if useful)**

Run through the full happy path one more time with a different client + mission, verify:
- Mission appears in list with correct status
- Targeting respects all 5 hard filters and shows ranked candidates
- Save → exact count delta (inserted/updated/removed) shown in toast
- Shortlist persists after refresh, autosave works on angle/notes
- Mission status dropdown handles invalid transitions correctly (try draft → published, expect error toast)

- [ ] **Step 2: Confirm DB state via MCP**

```sql
select
  (select count(*) from clients) as clients,
  (select count(*) from missions) as missions,
  (select count(*) from missions where pitch_embedding is not null) as embedded_missions,
  (select count(*) from mission_targets) as targets;
```
Expected: nonzero values aligned with what you created.

- [ ] **Step 3: Commit any last fix-ups, push branch**

```bash
git status
git log --oneline -20
```

---

## Phase G — Merge (Task 29)

### Task 29: Merge to main, tag, push

This task replicates the Plan 2 merge protocol exactly.

- [ ] **Step 1: From the worktree, ensure clean state**

```bash
git status
git log --oneline plan-2-data-ingestion..HEAD | head -50
```
Expected: clean tree, ~28 commits visible since the Plan 2 tag.

- [ ] **Step 2: Switch to main worktree and merge**

In the **main** worktree (NOT the plan-3 worktree):

```bash
git checkout main
git pull --ff-only
git merge --no-ff plan-3-missions-matching -m "merge: Plan 3 — Missions & matching"
```
Expected: clean merge (no conflicts since Plan 3 only adds files + replaces the two placeholder pages).

- [ ] **Step 3: Tag**

```bash
git tag -a plan-3-missions-matching -m "Plan 3 shipped: missions CRUD + 5-component matching engine + shortlist curation"
```

- [ ] **Step 4: Push**

```bash
git push origin main --tags
```
Expected: push lands on `git@github.com:Okpeyemi/venture.git`.

- [ ] **Step 5: Cleanup worktree**

```bash
git worktree list
git worktree remove .worktrees/plan-3-missions-matching
git branch -D plan-3-missions-matching
```

- [ ] **Step 6: Final verification**

```bash
git log --oneline -5
git tag --list 'plan-*'
```
Expected: HEAD is the merge commit, three tags visible (`plan-1-foundation`, `plan-2-data-ingestion`, `plan-3-missions-matching`).

---

## End-of-plan checklist

- [ ] All 28 tasks completed
- [ ] `pnpm test` green (scoring, schema, filters, status)
- [ ] `pnpm tsc --noEmit` green
- [ ] `pnpm check` green
- [ ] `pnpm build` green
- [ ] Manual E2E smoke completed: client → mission → embedding → targeting → save → shortlist → curation → status update
- [ ] Merged to main, tagged `plan-3-missions-matching`, pushed to GitHub
- [ ] Worktree removed, local branch deleted

**Plan 4 starts here:** drafts emails (Anthropic Claude Haiku) + client portal (`/m/[token]`) + `mission_targets.status` workflow.
