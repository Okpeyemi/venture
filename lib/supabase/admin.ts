import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';

let cached: ReturnType<typeof createClient> | null = null;

/**
 * Service-role client. Bypasses RLS. NEVER expose to the browser.
 * Use only in server-only contexts (API routes, Server Actions, scripts).
 */
export function adminSupabase() {
  if (cached) return cached;
  const e = env();
  cached = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}
