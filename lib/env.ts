import { z } from 'zod';

const EnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  VOYAGE_API_KEY: z.string().min(1),

  ADMIN_EMAIL_WHITELIST: z
    .string()
    .min(1, 'ADMIN_EMAIL_WHITELIST must contain at least one email')
    .transform((s) =>
      s
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    )
    .refine((arr) => arr.length > 0, 'ADMIN_EMAIL_WHITELIST must contain at least one email'),

  CLIENT_TOKEN_SECRET: z.string().min(32, 'CLIENT_TOKEN_SECRET must be at least 32 characters'),

  DAILY_LLM_SPEND_CAP_EUR: z.coerce.number().positive().default(5),
  DEFAULT_CLIENT_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
});

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(input: Record<string, string | undefined>): Env {
  return EnvSchema.parse(input);
}

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  cached = parseEnv(process.env);
  return cached;
}
