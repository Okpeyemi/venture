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
    client_id: z.string().guid(),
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
  investor_id: z.string().guid(),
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
  mission_id: z.string().guid(),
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
