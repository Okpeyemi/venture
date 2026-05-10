import { z } from 'zod';

/**
 * The shape of a single row as it lives in `investors` (post-normalization).
 * The xlsx parser maps raw cells through `normalize.ts` to produce this shape.
 *
 * `name` is the only non-nullable field — everything else is optional,
 * matching the heterogeneity of investorlist.com exports.
 */
export const InvestorRowSchema = z.object({
  source_id: z.string().nullable().optional(),
  name: z.string().min(1),
  type: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  country: z.string().length(2).nullable().optional(), // ISO2 after normalize
  website: z.string().nullable().optional(),
  linkedin: z.string().nullable().optional(),
  contact_email: z.string().nullable().optional(),
  contact_phone: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  year_founded: z.number().int().nullable().optional(),
  min_ticket_eur: z.number().int().nullable().optional(),
  max_ticket_eur: z.number().int().nullable().optional(),
  stages: z.array(z.string()).default([]),
  asset_classes: z.array(z.string()).default([]),
  industry_focus: z.array(z.string()).default([]),
  geo_focus: z.array(z.string()).default([]),
  requirements: z.array(z.string()).default([]),
  portfolio: z.array(z.string()).default([]),
  raw: z.record(z.string(), z.unknown()).optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

export type InvestorRow = z.infer<typeof InvestorRowSchema>;
