# Plan 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bootstrap the venture-app project skeleton (Next.js + Shadcn + Hugeicons + Supabase) with a working magic-link auth, app sidebar layout, all empty admin pages, and the complete database schema migrated to Supabase. End state: the consultant can `pnpm dev`, log in with his email, navigate the empty admin pages, and the database has all 8 tables ready for Plan 2.

**Architecture:** Next.js 15 App Router (TypeScript + React 19), Tailwind v4 + Shadcn UI for styling, Supabase (Postgres + pgvector + Auth) as the backend. Auth restricted to a single whitelisted admin email. Database schema and RLS policies are versioned in `supabase/migrations/` and applied to a remote Supabase project. Tests use Vitest for pure logic; UI/auth verified manually via dev server.

**Tech Stack:** Next.js 15.x · React 19 · TypeScript 5.x · Tailwind 4 · Shadcn UI · Hugeicons React · @supabase/ssr · @supabase/supabase-js · Vitest 2.x · Biome (formatter/linter) · Zod (env + form validation) · pnpm 10

**Spec reference:** `docs/superpowers/specs/2026-05-09-venture-app-design.md`

---

## File Structure (created during this plan)

```
venture/
├── package.json                           # pnpm scripts + deps
├── pnpm-lock.yaml
├── pnpm-workspace.yaml                    # for future packages/
├── tsconfig.json
├── next.config.ts
├── postcss.config.mjs
├── biome.json                             # formatter + linter config
├── components.json                        # shadcn config
├── vitest.config.ts
├── .env.example                           # template
├── .env.local                             # gitignored, real secrets
├── middleware.ts                          # Next.js auth middleware
│
├── app/
│   ├── layout.tsx                         # root layout
│   ├── page.tsx                           # redirect → /admin or /login
│   ├── globals.css                        # tailwind + shadcn vars
│   │
│   ├── (auth)/
│   │   ├── layout.tsx                     # centered minimal layout
│   │   └── login/
│   │       ├── page.tsx                   # email form (Server Component)
│   │       └── actions.ts                 # signInWithMagicLink action
│   │
│   ├── (admin)/
│   │   ├── layout.tsx                     # AppSidebar wrapper
│   │   ├── dashboard/page.tsx
│   │   ├── clients/page.tsx
│   │   ├── missions/page.tsx
│   │   ├── investors/page.tsx
│   │   ├── data/page.tsx
│   │   └── settings/page.tsx
│   │
│   └── auth/
│       ├── callback/route.ts              # handles magic link callback
│       └── signout/route.ts               # POST → signs out
│
├── components/
│   ├── ui/                                # Shadcn primitives
│   │   ├── button.tsx
│   │   ├── input.tsx
│   │   ├── label.tsx
│   │   ├── sidebar.tsx                    # Shadcn AppSidebar
│   │   ├── separator.tsx
│   │   └── sonner.tsx
│   ├── app-sidebar.tsx                    # navigation menu
│   └── icons.ts                           # Hugeicons re-exports
│
├── lib/
│   ├── env.ts                             # zod-validated env schema
│   ├── supabase/
│   │   ├── server.ts                      # createServerClient (RSC + actions)
│   │   ├── browser.ts                     # createBrowserClient (Client Components)
│   │   ├── middleware.ts                  # session refresh helper
│   │   └── admin.ts                       # service-role client (backend only)
│   └── auth/
│       └── whitelist.ts                   # isAuthorizedEmail()
│
├── supabase/
│   ├── config.toml                        # Supabase CLI config
│   ├── migrations/
│   │   ├── 20260509000000_extensions.sql
│   │   ├── 20260509000100_investors.sql
│   │   ├── 20260509000200_import_batches.sql
│   │   ├── 20260509000300_investor_changes.sql
│   │   ├── 20260509000400_clients.sql
│   │   ├── 20260509000500_missions.sql
│   │   ├── 20260509000600_mission_targets.sql
│   │   ├── 20260509000700_email_drafts.sql
│   │   ├── 20260509000800_client_tokens.sql
│   │   └── 20260509000900_rls_policies.sql
│   └── seed.sql                           # empty for now
│
└── tests/
    ├── env.test.ts
    └── auth/whitelist.test.ts
```

---

## Prerequisites (one-time, manual, before starting)

1. **Create a Supabase project** at https://supabase.com/dashboard
   - Name: `venture-app`
   - Region: `eu-west-3` (Paris) or closest
   - Note the **project URL**, **anon key**, **service role key**, and **database password**.

2. **Install Supabase CLI globally** if not present:
   ```bash
   npm install -g supabase
   supabase --version    # should output 1.x or higher
   ```

3. **Anthropic API key** (https://console.anthropic.com/) — needed in Plan 4 but get it now.

4. **OpenAI API key** (https://platform.openai.com/api-keys) — needed in Plan 2.

5. **Mapbox token** (https://account.mapbox.com/access-tokens/) — needed in Plan 2 for the map.

These are gathered now so subsequent plans don't block.

---

## Task 1: Bootstrap Next.js project

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `app/layout.tsx`, `app/page.tsx`, `app/globals.css`, `next-env.d.ts`

- [ ] **Step 1: Verify clean working tree**

```bash
git status
```
Expected: only `data/` (gitignored) and the existing `.gitignore`, `README.md`, `docs/` committed. No staged changes.

- [ ] **Step 2: Bootstrap Next.js with TypeScript + Tailwind in current directory**

```bash
pnpm create next-app@latest . \
  --typescript \
  --tailwind \
  --eslint=false \
  --app \
  --src-dir=false \
  --turbopack \
  --import-alias "@/*" \
  --use-pnpm
```

When prompted "Would you like to use Tailwind CSS?" → yes.
When prompted about overwriting `README.md` → answer **No** (keep ours).
When prompted about overwriting `.gitignore` → answer **No** (keep ours).

- [ ] **Step 3: Verify the app boots**

```bash
pnpm dev
```
Open http://localhost:3000 — Expected: default Next.js welcome page.
Stop the dev server (`Ctrl+C`).

- [ ] **Step 4: Replace default home page with a placeholder**

Replace `app/page.tsx` entirely:

```tsx
export default function HomePage() {
  return (
    <main className="grid min-h-screen place-items-center p-8">
      <p className="text-muted-foreground">Redirecting…</p>
    </main>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: bootstrap Next.js 15 with TypeScript + Tailwind"
```

---

## Task 2: Install Biome (formatter + linter)

**Files:**
- Create: `biome.json`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Install Biome**

```bash
pnpm add -D -E @biomejs/biome
```

- [ ] **Step 2: Initialize Biome config**

```bash
pnpm biome init
```

- [ ] **Step 3: Replace `biome.json` with project conventions**

```json
{
  "$schema": "https://biomejs.dev/schemas/1.9.4/schema.json",
  "vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true },
  "files": { "ignoreUnknown": false, "ignore": [".next", "node_modules", ".vercel"] },
  "formatter": {
    "enabled": true,
    "indentStyle": "space",
    "indentWidth": 2,
    "lineWidth": 100
  },
  "organizeImports": { "enabled": true },
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": true,
      "style": { "noNonNullAssertion": "off" },
      "suspicious": { "noExplicitAny": "warn" },
      "correctness": { "useExhaustiveDependencies": "warn" }
    }
  },
  "javascript": { "formatter": { "quoteStyle": "single", "trailingCommas": "all" } }
}
```

- [ ] **Step 4: Add scripts to `package.json`**

In `package.json`, replace the `"scripts"` block with:

```json
"scripts": {
  "dev": "next dev --turbopack",
  "build": "next build",
  "start": "next start",
  "format": "biome format --write .",
  "lint": "biome lint .",
  "check": "biome check --write ."
}
```

- [ ] **Step 5: Run Biome check on existing files**

```bash
pnpm check
```
Expected: applies formatting, no errors.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: add biome formatter + linter"
```

---

## Task 3: Install and configure Shadcn UI

**Files:**
- Create: `components.json`, `components/ui/*` (button, input, label, sonner, separator)
- Modify: `app/globals.css`, `tailwind.config.ts` (if generated)

- [ ] **Step 1: Run Shadcn init**

```bash
pnpm dlx shadcn@latest init
```

Answer prompts:
- Style: **Default**
- Base color: **Slate**
- CSS variables: **Yes**

- [ ] **Step 2: Install initial primitives**

```bash
pnpm dlx shadcn@latest add button input label sonner separator
```

- [ ] **Step 3: Verify the imports work**

Open `components/ui/button.tsx` — expected: file exists with `Button` export.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: install Shadcn UI with Slate base color"
```

---

## Task 4: Install Hugeicons and create icon barrel

**Files:**
- Create: `components/icons.ts`

- [ ] **Step 1: Install package**

```bash
pnpm add @hugeicons/react @hugeicons/core-free-icons
```

- [ ] **Step 2: Create the icon barrel `components/icons.ts`**

```ts
export { HugeiconsIcon } from '@hugeicons/react';

// Re-export only the icons we use across the app to keep bundle size predictable.
// Add more here as features need them.
export {
  Home01Icon,
  UserGroupIcon,
  Target02Icon,
  GlobalSearchIcon,
  DatabaseIcon,
  Settings02Icon,
  Logout03Icon,
  Mail01Icon,
  Loading03Icon,
  AlertCircleIcon,
  CheckmarkCircle02Icon,
} from '@hugeicons/core-free-icons';
```

- [ ] **Step 3: Verify a smoke render**

Temporarily replace `app/page.tsx`:

```tsx
import { HugeiconsIcon, Home01Icon } from '@/components/icons';

export default function HomePage() {
  return (
    <main className="grid min-h-screen place-items-center p-8">
      <HugeiconsIcon icon={Home01Icon} size={48} />
    </main>
  );
}
```

Run `pnpm dev`, open http://localhost:3000 — expected: a house icon centered. Stop the server.

- [ ] **Step 4: Revert `app/page.tsx` to placeholder**

```tsx
export default function HomePage() {
  return (
    <main className="grid min-h-screen place-items-center p-8">
      <p className="text-muted-foreground">Redirecting…</p>
    </main>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add Hugeicons with icon barrel"
```

---

## Task 5: Set up Vitest

**Files:**
- Create: `vitest.config.ts`, `tests/.gitkeep`
- Modify: `package.json`

- [ ] **Step 1: Install Vitest and required dev deps**

```bash
pnpm add -D vitest @vitest/ui @types/node
```

- [ ] **Step 2: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
```

- [ ] **Step 3: Add test scripts**

In `package.json`, add to `"scripts"`:

```json
"test": "vitest run",
"test:watch": "vitest",
"test:ui": "vitest --ui"
```

- [ ] **Step 4: Create empty `tests/` directory**

```bash
mkdir -p tests && touch tests/.gitkeep
```

- [ ] **Step 5: Verify Vitest runs (with no tests = success)**

```bash
pnpm test
```
Expected: "No test files found" exits 0 — or use `--passWithNoTests` if it exits 1 (fix by adding the flag to the script).

If it exits 1, change the test script to:
```json
"test": "vitest run --passWithNoTests"
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: configure vitest"
```

---

## Task 6: Environment variable schema (TDD)

**Files:**
- Create: `lib/env.ts`, `tests/env.test.ts`, `.env.example`

- [ ] **Step 1: Install Zod**

```bash
pnpm add zod
```

- [ ] **Step 2: Write the failing test `tests/env.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { parseEnv } from '@/lib/env';

describe('parseEnv', () => {
  const valid = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJfake',
    SUPABASE_SERVICE_ROLE_KEY: 'eyJsecret',
    ADMIN_EMAIL_WHITELIST: 'a@b.com,c@d.com',
    CLIENT_TOKEN_SECRET: 'a'.repeat(32),
    DAILY_LLM_SPEND_CAP_EUR: '5',
    DEFAULT_CLIENT_TOKEN_TTL_DAYS: '30',
  };

  it('parses a valid env object', () => {
    const env = parseEnv(valid);
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe('https://abc.supabase.co');
    expect(env.ADMIN_EMAIL_WHITELIST).toEqual(['a@b.com', 'c@d.com']);
    expect(env.DAILY_LLM_SPEND_CAP_EUR).toBe(5);
    expect(env.DEFAULT_CLIENT_TOKEN_TTL_DAYS).toBe(30);
  });

  it('throws when a required field is missing', () => {
    const { NEXT_PUBLIC_SUPABASE_URL: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it('throws when CLIENT_TOKEN_SECRET is too short', () => {
    expect(() => parseEnv({ ...valid, CLIENT_TOKEN_SECRET: 'short' })).toThrow();
  });

  it('throws when ADMIN_EMAIL_WHITELIST has no entries', () => {
    expect(() => parseEnv({ ...valid, ADMIN_EMAIL_WHITELIST: '' })).toThrow();
  });
});
```

- [ ] **Step 3: Run the test — should FAIL (module not found)**

```bash
pnpm test
```
Expected: `Cannot find module '@/lib/env'` or similar.

- [ ] **Step 4: Implement `lib/env.ts`**

```ts
import { z } from 'zod';

const EnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  ADMIN_EMAIL_WHITELIST: z
    .string()
    .min(1, 'ADMIN_EMAIL_WHITELIST must contain at least one email')
    .transform((s) => s.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean))
    .refine((arr) => arr.length > 0, 'ADMIN_EMAIL_WHITELIST must contain at least one email'),

  CLIENT_TOKEN_SECRET: z
    .string()
    .min(32, 'CLIENT_TOKEN_SECRET must be at least 32 characters'),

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
```

- [ ] **Step 5: Run the tests — should PASS**

```bash
pnpm test
```
Expected: 4 tests pass.

- [ ] **Step 6: Create `.env.example`**

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...      # backend-only, never expose client-side

# Admin
ADMIN_EMAIL_WHITELIST=you@example.com  # comma-separated for multiple

# Client portal token signing (32+ random bytes, hex or base64)
CLIENT_TOKEN_SECRET=replace_with_openssl_rand_hex_32

# LLM (added in Plan 2/4)
ANTHROPIC_API_KEY=
OPENAI_API_KEY=

# Map (added in Plan 2)
NEXT_PUBLIC_MAPBOX_TOKEN=

# Limits
DAILY_LLM_SPEND_CAP_EUR=5
DEFAULT_CLIENT_TOKEN_TTL_DAYS=30
```

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: zod-validated env schema with tests"
```

---

## Task 7: Supabase client helpers

**Files:**
- Create: `lib/supabase/server.ts`, `lib/supabase/browser.ts`, `lib/supabase/middleware.ts`, `lib/supabase/admin.ts`

- [ ] **Step 1: Install Supabase packages**

```bash
pnpm add @supabase/supabase-js @supabase/ssr
```

- [ ] **Step 2: Create `lib/supabase/browser.ts` (Client Components)**

```ts
import { createBrowserClient } from '@supabase/ssr';
import { env } from '@/lib/env';

export function createBrowserSupabaseClient() {
  const e = env();
  return createBrowserClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
```

- [ ] **Step 3: Create `lib/supabase/server.ts` (RSC + Server Actions)**

```ts
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';

export async function createServerSupabaseClient() {
  const e = env();
  const cookieStore = await cookies();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component — Next.js disallows mutation here.
          // Middleware handles refresh, so this is safe to ignore.
        }
      },
    },
  });
}
```

- [ ] **Step 4: Create `lib/supabase/middleware.ts`**

```ts
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const e = env();
  const supabase = createServerClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  return { response, user };
}
```

- [ ] **Step 5: Create `lib/supabase/admin.ts` (service-role, backend only)**

```ts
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
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: supabase client helpers (browser, server, middleware, admin)"
```

---

## Task 8: Email whitelist helper (TDD)

**Files:**
- Create: `lib/auth/whitelist.ts`, `tests/auth/whitelist.test.ts`

- [ ] **Step 1: Write the failing test `tests/auth/whitelist.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';

describe('isAuthorizedEmail', () => {
  const whitelist = ['admin@example.com', 'second@example.com'];

  it('returns true for an exact match', () => {
    expect(isAuthorizedEmail('admin@example.com', whitelist)).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(isAuthorizedEmail('ADMIN@Example.com', whitelist)).toBe(true);
  });

  it('returns false for an email not in the list', () => {
    expect(isAuthorizedEmail('attacker@evil.com', whitelist)).toBe(false);
  });

  it('returns false for null/undefined/empty input', () => {
    expect(isAuthorizedEmail(null, whitelist)).toBe(false);
    expect(isAuthorizedEmail(undefined, whitelist)).toBe(false);
    expect(isAuthorizedEmail('', whitelist)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test — should FAIL**

```bash
pnpm test tests/auth/whitelist.test.ts
```
Expected: module not found.

- [ ] **Step 3: Implement `lib/auth/whitelist.ts`**

```ts
export function isAuthorizedEmail(
  email: string | null | undefined,
  whitelist: readonly string[],
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return whitelist.some((allowed) => allowed.toLowerCase() === normalized);
}
```

- [ ] **Step 4: Run tests — should PASS**

```bash
pnpm test
```
Expected: 4 + 4 = 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: email whitelist helper"
```

---

## Task 9: Next.js auth middleware

**Files:**
- Create: `middleware.ts` (root)

- [ ] **Step 1: Create `middleware.ts`**

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';
import { env } from '@/lib/env';

const PUBLIC_PATHS = ['/login', '/auth/callback'];

export async function middleware(request: NextRequest) {
  const { response, user } = await updateSession(request);

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  const isAdmin = pathname.startsWith('/admin') || pathname === '/';

  if (!isAdmin) return response;

  // Block access to admin routes if not signed in or not whitelisted.
  if (!user) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  if (!isAuthorizedEmail(user.email, env().ADMIN_EMAIL_WHITELIST)) {
    // Signed in with a non-whitelisted email → force sign out path.
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('error', 'unauthorized');
    return NextResponse.redirect(url);
  }

  // Signed-in user landing on /login → bounce to dashboard.
  if (isPublic && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/admin/dashboard';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    // Run on all routes except static files & images.
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat: next.js auth middleware with whitelist enforcement"
```

---

## Task 10: Login page (magic link form)

**Files:**
- Create: `app/(auth)/layout.tsx`, `app/(auth)/login/page.tsx`, `app/(auth)/login/actions.ts`

- [ ] **Step 1: Create `app/(auth)/layout.tsx`**

```tsx
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-muted/30 p-8">
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
```

- [ ] **Step 2: Create `app/(auth)/login/actions.ts`**

```ts
'use server';

import { createServerSupabaseClient } from '@/lib/supabase/server';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';
import { env } from '@/lib/env';
import { headers } from 'next/headers';
import { z } from 'zod';

const SignInSchema = z.object({
  email: z.string().email(),
});

export type SignInState = { ok: boolean; message: string } | null;

export async function signInWithMagicLink(
  _prev: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = SignInSchema.safeParse({ email: formData.get('email') });
  if (!parsed.success) {
    return { ok: false, message: 'Adresse email invalide.' };
  }

  const { email } = parsed.data;
  if (!isAuthorizedEmail(email, env().ADMIN_EMAIL_WHITELIST)) {
    // Same generic message as success → no email enumeration.
    return { ok: true, message: 'Si cet email est autorisé, un lien de connexion a été envoyé.' };
  }

  const supabase = await createServerSupabaseClient();
  const headersList = await headers();
  const origin = headersList.get('origin') ?? `https://${headersList.get('host') ?? 'localhost:3000'}`;

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });

  if (error) {
    return { ok: false, message: 'Impossible d’envoyer le lien. Réessaye dans un instant.' };
  }

  return { ok: true, message: 'Si cet email est autorisé, un lien de connexion a été envoyé.' };
}
```

- [ ] **Step 3: Create `app/(auth)/login/page.tsx`**

```tsx
'use client';

import { useActionState } from 'react';
import { signInWithMagicLink, type SignInState } from './actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function LoginPage() {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(
    signInWithMagicLink,
    null,
  );

  return (
    <div className="space-y-6 rounded-lg border bg-card p-6 shadow-sm">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">venture-app</h1>
        <p className="text-sm text-muted-foreground">
          Connecte-toi avec ton email autorisé.
        </p>
      </header>

      <form action={formAction} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="toi@example.com"
          />
        </div>

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? 'Envoi…' : 'Recevoir un lien magique'}
        </Button>
      </form>

      {state && (
        <p
          className={`text-sm ${state.ok ? 'text-emerald-600' : 'text-destructive'}`}
          aria-live="polite"
        >
          {state.message}
        </p>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: login page with magic link server action"
```

---

## Task 11: Auth callback + signout routes

**Files:**
- Create: `app/auth/callback/route.ts`, `app/auth/signout/route.ts`

- [ ] **Step 1: Create `app/auth/callback/route.ts`**

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next') ?? '/admin/dashboard';

  if (code) {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=callback_failed`);
}
```

- [ ] **Step 2: Create `app/auth/signout/route.ts`**

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  const { origin } = new URL(request.url);
  return NextResponse.redirect(`${origin}/login`, { status: 303 });
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: auth callback and signout routes"
```

---

## Task 12: Root page redirect

**Files:**
- Modify: `app/page.tsx`

- [ ] **Step 1: Replace `app/page.tsx`**

```tsx
import { redirect } from 'next/navigation';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export default async function HomePage() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  redirect(user ? '/admin/dashboard' : '/login');
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat: root page redirects based on auth state"
```

---

## Task 13: AppSidebar component

**Files:**
- Create: `components/app-sidebar.tsx`
- Run: shadcn add sidebar

- [ ] **Step 1: Add the Shadcn sidebar primitive**

```bash
pnpm dlx shadcn@latest add sidebar
```

This creates `components/ui/sidebar.tsx` and may add some helpers (tooltip, sheet) automatically — accept all.

- [ ] **Step 2: Create `components/app-sidebar.tsx`**

```tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '@/components/ui/sidebar';
import {
  HugeiconsIcon,
  Home01Icon,
  UserGroupIcon,
  Target02Icon,
  GlobalSearchIcon,
  DatabaseIcon,
  Settings02Icon,
  Logout03Icon,
} from '@/components/icons';

const NAV = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: Home01Icon },
  { href: '/admin/missions', label: 'Missions', icon: Target02Icon },
  { href: '/admin/clients', label: 'Clients', icon: UserGroupIcon },
  { href: '/admin/investors', label: 'Investors', icon: GlobalSearchIcon },
  { href: '/admin/data', label: 'Data', icon: DatabaseIcon },
];

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <Sidebar>
      <SidebarHeader>
        <div className="px-2 py-1.5">
          <p className="font-semibold">venture-app</p>
          <p className="text-xs text-muted-foreground">Fundraising consulting</p>
        </div>
      </SidebarHeader>

      <SidebarSeparator />

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active}>
                      <Link href={item.href}>
                        <HugeiconsIcon icon={item.icon} size={18} />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <Link href="/admin/settings">
                <HugeiconsIcon icon={Settings02Icon} size={18} />
                <span>Settings</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <form action="/auth/signout" method="post">
              <SidebarMenuButton type="submit" className="w-full">
                <HugeiconsIcon icon={Logout03Icon} size={18} />
                <span>Logout</span>
              </SidebarMenuButton>
            </form>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: app sidebar with navigation and signout"
```

---

## Task 14: Admin layout

**Files:**
- Create: `app/(admin)/layout.tsx`

- [ ] **Step 1: Create `app/(admin)/layout.tsx`**

```tsx
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/app-sidebar';
import { Separator } from '@/components/ui/separator';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-5" />
          <span className="text-sm font-medium text-muted-foreground">venture-app</span>
        </header>
        <div className="flex-1 p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat: admin layout with sidebar"
```

---

## Task 15: Empty admin pages

**Files:**
- Create: `app/(admin)/dashboard/page.tsx`, `app/(admin)/clients/page.tsx`, `app/(admin)/missions/page.tsx`, `app/(admin)/investors/page.tsx`, `app/(admin)/data/page.tsx`, `app/(admin)/settings/page.tsx`

- [ ] **Step 1: Create a small helper component for placeholder pages**

Create `components/page-placeholder.tsx`:

```tsx
type Props = {
  title: string;
  description: string;
};

export function PagePlaceholder({ title, description }: Props) {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-muted-foreground">{description}</p>
      <div className="mt-8 rounded-lg border border-dashed p-12 text-center text-sm text-muted-foreground">
        Bientôt disponible.
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `app/(admin)/dashboard/page.tsx`**

```tsx
import { PagePlaceholder } from '@/components/page-placeholder';

export default function DashboardPage() {
  return (
    <PagePlaceholder
      title="Dashboard"
      description="Vue d’ensemble des missions actives et alertes."
    />
  );
}
```

- [ ] **Step 3: Create `app/(admin)/clients/page.tsx`**

```tsx
import { PagePlaceholder } from '@/components/page-placeholder';

export default function ClientsPage() {
  return (
    <PagePlaceholder
      title="Clients"
      description="Tes fondateurs et startups accompagnés."
    />
  );
}
```

- [ ] **Step 4: Create `app/(admin)/missions/page.tsx`**

```tsx
import { PagePlaceholder } from '@/components/page-placeholder';

export default function MissionsPage() {
  return (
    <PagePlaceholder
      title="Missions"
      description="Mandats de fundraising en cours et passés."
    />
  );
}
```

- [ ] **Step 5: Create `app/(admin)/investors/page.tsx`**

```tsx
import { PagePlaceholder } from '@/components/page-placeholder';

export default function InvestorsPage() {
  return (
    <PagePlaceholder
      title="Investors"
      description="Exploration de la base d’investisseurs."
    />
  );
}
```

- [ ] **Step 6: Create `app/(admin)/data/page.tsx`**

```tsx
import { PagePlaceholder } from '@/components/page-placeholder';

export default function DataPage() {
  return (
    <PagePlaceholder
      title="Data"
      description="Imports xlsx et maintenance des embeddings."
    />
  );
}
```

- [ ] **Step 7: Create `app/(admin)/settings/page.tsx`**

```tsx
import { PagePlaceholder } from '@/components/page-placeholder';

export default function SettingsPage() {
  return (
    <PagePlaceholder
      title="Settings"
      description="Configuration du modèle LLM, caps de coût, devises."
    />
  );
}
```

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: empty admin pages with placeholder component"
```

---

## Task 16: Root layout with metadata + Toaster

**Files:**
- Modify: `app/layout.tsx`

- [ ] **Step 1: Replace `app/layout.tsx`**

```tsx
import type { Metadata } from 'next';
import { Toaster } from '@/components/ui/sonner';
import './globals.css';

export const metadata: Metadata = {
  title: 'venture-app',
  description: 'Outil interne de fundraising consulting',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat: root layout with metadata and toaster"
```

---

## Task 17: Initialize Supabase CLI

**Files:**
- Create: `supabase/config.toml` (auto-generated)
- Modify: `.gitignore` (add supabase local artifacts)

- [ ] **Step 1: Initialize Supabase**

```bash
supabase init
```

When asked to generate VS Code settings → `n`. When asked about Deno settings → `n`.

- [ ] **Step 2: Verify `supabase/config.toml` exists**

```bash
ls supabase/
```
Expected: `config.toml` and possibly `seed.sql`.

- [ ] **Step 3: Verify `.gitignore` already excludes Supabase artifacts**

`grep -E "^supabase" .gitignore` — expected: `supabase/.branches` and `supabase/.temp` already present.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "chore: initialize supabase cli"
```

---

## Task 18: Migration — extensions

**Files:**
- Create: `supabase/migrations/20260509000000_extensions.sql`

- [ ] **Step 1: Create the migration file**

```sql
-- Required Postgres extensions for venture-app
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";
create extension if not exists "vector";
create extension if not exists "pg_trgm";
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): enable required postgres extensions"
```

---

## Task 19: Migration — investors table

**Files:**
- Create: `supabase/migrations/20260509000100_investors.sql`

- [ ] **Step 1: Create the migration file**

```sql
create table public.investors (
  id              uuid primary key default gen_random_uuid(),
  source_id       text,
  name            text not null,
  type            text,
  address         text,
  city            text,
  country         text,
  website         text,
  linkedin        text,
  contact_email   text,
  contact_phone   text,
  description     text,
  year_founded    int,
  min_ticket_eur  bigint,
  max_ticket_eur  bigint,
  stages          text[],
  asset_classes   text[],
  industry_focus  text[],
  geo_focus       text[],
  requirements    text[],
  portfolio       text[],
  raw             jsonb,
  description_emb vector(1536),
  lat             numeric,
  lng             numeric,
  imported_from   uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index investors_dedup_idx on public.investors (lower(name), country);
create index investors_country_idx on public.investors (country);
create index investors_type_idx on public.investors (type);
create index investors_stages_idx on public.investors using gin (stages);
create index investors_industry_idx on public.investors using gin (industry_focus);
create index investors_geo_idx on public.investors using gin (geo_focus);
-- IVFFlat index built only when there is data; created here as a placeholder.
create index investors_emb_idx on public.investors
  using ivfflat (description_emb vector_cosine_ops) with (lists = 100);

comment on table public.investors is 'Reference base of investors (imported from xlsx, internal use only).';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): investors table with indexes"
```

---

## Task 20: Migration — import_batches

**Files:**
- Create: `supabase/migrations/20260509000200_import_batches.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.import_batches (
  id              uuid primary key default gen_random_uuid(),
  filename        text not null,
  file_hash       text not null unique,
  row_count       int,
  inserted_count  int not null default 0,
  updated_count   int not null default 0,
  skipped_count   int not null default 0,
  created_at      timestamptz not null default now()
);

alter table public.investors
  add constraint investors_imported_from_fkey
  foreign key (imported_from) references public.import_batches(id) on delete set null;

comment on table public.import_batches is 'Tracks each xlsx import for idempotency and audit.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): import_batches table + FK from investors"
```

---

## Task 21: Migration — investor_changes

**Files:**
- Create: `supabase/migrations/20260509000300_investor_changes.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.investor_changes (
  id            uuid primary key default gen_random_uuid(),
  investor_id   uuid not null references public.investors(id) on delete cascade,
  batch_id      uuid not null references public.import_batches(id) on delete cascade,
  changed_at    timestamptz not null default now(),
  change_type   text not null check (change_type in ('created', 'updated')),
  diff          jsonb not null,
  prev_snapshot jsonb
);

create index investor_changes_investor_idx on public.investor_changes (investor_id, changed_at desc);
create index investor_changes_batch_idx on public.investor_changes (batch_id);

comment on table public.investor_changes is 'Per-row history of investor mutations across imports.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): investor_changes history table"
```

---

## Task 22: Migration — clients

**Files:**
- Create: `supabase/migrations/20260509000400_clients.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.clients (
  id               uuid primary key default gen_random_uuid(),
  founder_name     text not null,
  startup_name     text not null,
  startup_website  text,
  contact_email    text,
  notes            text,
  created_at       timestamptz not null default now()
);

comment on table public.clients is 'Founders / startups the consultant works with.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): clients table"
```

---

## Task 23: Migration — missions

**Files:**
- Create: `supabase/migrations/20260509000500_missions.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.missions (
  id                  uuid primary key default gen_random_uuid(),
  client_id           uuid not null references public.clients(id) on delete cascade,
  title               text not null,
  pitch               text not null,
  one_liner           text,
  raise_amount_eur    bigint,
  raise_stage         text,
  target_industries   text[],
  target_geographies  text[],
  target_min_ticket   bigint,
  target_max_ticket   bigint,
  traction            jsonb,
  status              text not null default 'draft'
                        check (status in ('draft','targeting','shortlisted','published','archived')),
  pitch_embedding     vector(1536),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index missions_client_idx on public.missions (client_id);
create index missions_status_idx on public.missions (status);

comment on table public.missions is 'A fundraising engagement for a given client.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): missions table"
```

---

## Task 24: Migration — mission_targets

**Files:**
- Create: `supabase/migrations/20260509000600_mission_targets.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.mission_targets (
  id                 uuid primary key default gen_random_uuid(),
  mission_id         uuid not null references public.missions(id) on delete cascade,
  investor_id        uuid not null references public.investors(id) on delete cascade,
  tier               int check (tier in (1,2,3)),
  tier_override      int check (tier_override in (1,2,3)),
  score              numeric(5,2),
  score_breakdown    jsonb,
  consultant_angle   text,
  status             text not null default 'pending'
                       check (status in ('pending','contacted','replied','meeting','pass','won')),
  client_notes       text,
  consultant_notes   text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (mission_id, investor_id)
);

create index mission_targets_mission_idx on public.mission_targets (mission_id);
create index mission_targets_investor_idx on public.mission_targets (investor_id);
create index mission_targets_tier_idx on public.mission_targets (mission_id, tier);

comment on table public.mission_targets is 'Junction (mission × investor) holding tier, score, status, notes.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): mission_targets junction table"
```

---

## Task 25: Migration — email_drafts

**Files:**
- Create: `supabase/migrations/20260509000700_email_drafts.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.email_drafts (
  id                 uuid primary key default gen_random_uuid(),
  mission_target_id  uuid not null references public.mission_targets(id) on delete cascade,
  subject            text,
  body               text,
  model              text,
  prompt_version     text,
  generated_at       timestamptz not null default now(),
  final_subject      text,
  final_body         text,
  edited_at          timestamptz,
  is_final           boolean not null default false
);

create index email_drafts_target_idx on public.email_drafts (mission_target_id);
create index email_drafts_final_idx on public.email_drafts (mission_target_id) where is_final;

comment on table public.email_drafts is 'LLM-generated email drafts; client portal sees only is_final = true.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): email_drafts table"
```

---

## Task 26: Migration — client_tokens

**Files:**
- Create: `supabase/migrations/20260509000800_client_tokens.sql`

- [ ] **Step 1: Create migration**

```sql
create table public.client_tokens (
  id                 uuid primary key default gen_random_uuid(),
  mission_id         uuid not null references public.missions(id) on delete cascade,
  token_hash         text not null unique,
  expires_at         timestamptz not null,
  last_accessed_at   timestamptz,
  access_count       int not null default 0,
  revoked_at         timestamptz,
  created_at         timestamptz not null default now()
);

create index client_tokens_mission_idx on public.client_tokens (mission_id);

comment on table public.client_tokens is 'Hashed magic-link tokens for client portal access.';
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): client_tokens table"
```

---

## Task 27: Migration — RLS policies

**Files:**
- Create: `supabase/migrations/20260509000900_rls_policies.sql`

- [ ] **Step 1: Create migration**

```sql
-- Enable RLS on all business tables.
alter table public.investors        enable row level security;
alter table public.import_batches   enable row level security;
alter table public.investor_changes enable row level security;
alter table public.clients          enable row level security;
alter table public.missions         enable row level security;
alter table public.mission_targets  enable row level security;
alter table public.email_drafts     enable row level security;
alter table public.client_tokens    enable row level security;

-- Helper: returns true if the calling user is an authenticated admin.
-- For MVP single-consultant, any authenticated session counts (whitelist enforced
-- by middleware in Next.js). Multi-tenant policies will refine this in V2.
create or replace function public.is_admin() returns boolean
language sql stable
as $$
  select auth.role() = 'authenticated'
$$;

-- Apply consistent admin-only policies on every table.
do $$
declare
  t text;
  tables text[] := array[
    'investors','import_batches','investor_changes',
    'clients','missions','mission_targets','email_drafts','client_tokens'
  ];
begin
  foreach t in array tables loop
    execute format('drop policy if exists "admin all" on public.%I', t);
    execute format(
      'create policy "admin all" on public.%I
         for all
         using (public.is_admin())
         with check (public.is_admin())',
      t
    );
  end loop;
end$$;

-- The client portal does NOT use Supabase auth.
-- Server routes use the service-role key (bypasses RLS) and scope by mission_id
-- after validating the signed token. No anon-readable policies are added.
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(db): enable RLS with admin-only policies"
```

---

## Task 28: Apply migrations to Supabase

**Files:** none (remote DB change)

- [ ] **Step 1: Configure `.env.local`**

Copy `.env.example` to `.env.local` and fill in the real values from the Supabase dashboard (URL, anon key, service role key). Generate `CLIENT_TOKEN_SECRET`:

```bash
cp .env.example .env.local
echo "CLIENT_TOKEN_SECRET=$(openssl rand -hex 32)" >> .env.local
```

Edit `.env.local` to set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `ADMIN_EMAIL_WHITELIST=maqsoudtawaliou@gmail.com`.

- [ ] **Step 2: Link the local Supabase project to the remote**

```bash
supabase login                    # opens browser for one-time auth
supabase link --project-ref YOUR_PROJECT_REF
```

(Find `YOUR_PROJECT_REF` in the Supabase dashboard URL: `app.supabase.com/project/<ref>`)

- [ ] **Step 3: Push migrations**

```bash
supabase db push
```
Expected: each migration applied in order, no errors.

- [ ] **Step 4: Verify schema**

```bash
supabase db remote commit --dry-run
```

Or via the Supabase dashboard → Database → Tables: confirm 8 tables exist (`investors`, `import_batches`, `investor_changes`, `clients`, `missions`, `mission_targets`, `email_drafts`, `client_tokens`).

---

## Task 29: End-to-end smoke test

**Files:** none (manual verification)

- [ ] **Step 1: Start the dev server**

```bash
pnpm dev
```

- [ ] **Step 2: Test the redirect flow**

Open http://localhost:3000 in an incognito window — expected: redirect to `/login`.

- [ ] **Step 3: Submit the login form with the whitelisted email**

Enter your whitelisted email → submit → expected: success message "Si cet email est autorisé, un lien de connexion a été envoyé."

- [ ] **Step 4: Check your inbox**

Expected: an email from Supabase with a magic link. Click it.

- [ ] **Step 5: Verify the redirect lands on the dashboard**

Expected: browser ends up at `/admin/dashboard` with the sidebar visible, all 6 menu items navigable, and the placeholder content rendering.

- [ ] **Step 6: Test logout**

Click "Logout" in the sidebar footer — expected: redirect to `/login`. Try to access `/admin/dashboard` directly — expected: redirected back to `/login`.

- [ ] **Step 7: Test the unauthorized email path**

Try to log in with a non-whitelisted email — expected: same generic success message, but no email is actually sent (server short-circuits before calling `signInWithOtp`).

- [ ] **Step 8: Stop the dev server**

`Ctrl+C`.

---

## Task 30: Final cleanup + commit

**Files:**
- Modify: `README.md` (mention dev steps), `package.json` (cleanup)

- [ ] **Step 1: Run all checks**

```bash
pnpm check        # biome format + lint
pnpm test         # vitest
pnpm build        # production build
```

All three should succeed. If `pnpm build` fails on a missing env var, that's expected unless `.env.local` is fully populated.

- [ ] **Step 2: Append a "Getting started" section to `README.md`**

Add at the end of `README.md`:

```markdown

## Getting started (dev)

1. `cp .env.example .env.local` and fill in the real Supabase + secrets values.
2. `pnpm install`
3. `supabase link --project-ref <ref>` (one-time)
4. `supabase db push` (applies migrations)
5. `pnpm dev` → http://localhost:3000

Sign in with a whitelisted email (set in `ADMIN_EMAIL_WHITELIST`).
```

- [ ] **Step 3: Final commit + tag**

```bash
git add -A
git commit -m "docs: getting started instructions"
git tag plan-1-foundation
```

---

## Definition of Done — Plan 1

- [ ] `pnpm dev` boots without errors and serves http://localhost:3000.
- [ ] `pnpm test` passes (env + whitelist tests).
- [ ] `pnpm build` succeeds.
- [ ] `pnpm check` reports zero linting / formatting issues.
- [ ] All 8 database tables exist on the remote Supabase project (verified in dashboard).
- [ ] RLS is enabled on all 8 tables.
- [ ] Magic-link login flow works end-to-end with the whitelisted email.
- [ ] Non-whitelisted emails are silently rejected (no email sent, no enumeration).
- [ ] Logout works and protects routes.
- [ ] All 6 admin pages render with the sidebar visible.
- [ ] Repository is cleanly committed (one commit per task).
- [ ] Tag `plan-1-foundation` exists.
