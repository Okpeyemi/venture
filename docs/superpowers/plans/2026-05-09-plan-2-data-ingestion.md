# Plan 2 — Data Ingestion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the full data ingestion path: import the 22 653-row xlsx into Postgres (deduped, normalized, geocoded), generate Voyage AI embeddings for every description, and ship an `/admin/investors` browser with filters + a MapLibre/OpenFreeMap map + a natural-language semantic search. End state: the consultant pastes a query like "VC qui a investi en HR-tech seed Europe" and gets the right top-50 fonds in under 200 ms.

**Architecture:** A small `lib/importer/` library handles parsing (`exceljs` streaming), normalization (countries → ISO2, currencies → EUR, arrays from CSV strings), dedup (`(lower(name), country)`), geocoding (offline via bundled GeoNames `cities500`), and idempotent upsert with row-level diffs into `investor_changes`. Embeddings live in `lib/embeddings/voyage.ts` (Voyage AI `voyage-3` model, 1024 dims), batched with retries and resumable from any failure. A CLI (`scripts/import-xlsx.ts`) and an admin UI (`/admin/data/imports`) both drive the same pipeline. The browser at `/admin/investors` is a hybrid Server Component + Client islands: SSR-rendered table + filters, client-side MapLibre canvas with clustering. Semantic search hits a single Postgres `pgvector` cosine query.

**Tech Stack:** Next.js 16 App Router · TypeScript · Postgres (Supabase) + pgvector · Voyage AI (`voyage-3`) · MapLibre GL JS + OpenFreeMap tiles · GeoNames `cities500` (bundled) · `exceljs` (streaming xlsx) · `commander` (CLI) · Vitest

**Spec reference:** `docs/superpowers/specs/2026-05-09-venture-app-design.md` (sections 4, 5, 8, 10)

**Plan 1 baseline:** Tag `plan-1-foundation` (commit `12ae017`). Working app shell, magic-link auth, 8 tables in Supabase, DB schema migrated to remote.

---

## Pre-requisites (one-time, manual)

Before starting Plan 2:

1. **Voyage AI API key** in `.env.local`:
   ```
   VOYAGE_API_KEY=pa-...
   ```
   Get one at https://dash.voyageai.com/api-keys (200 M free tokens at signup, 50 M/month after).

2. **The xlsx file** somewhere readable. The repo's `data/` is gitignored. Default path the importer will try: `data/22-653-Startup-Investors-Globally.xlsx`. Move/copy your xlsx there, or pass its path explicitly to the CLI.

3. **GeoNames cities500 dataset** — the implementer will download this as part of Task 8. Source: https://download.geonames.org/export/dump/cities500.zip (~10 MB compressed, ~32 MB extracted). License: CC BY 4.0, redistributable.

---

## File Structure (created during this plan)

```
venture/
├── app/
│   ├── admin/
│   │   ├── data/
│   │   │   ├── page.tsx                       # MODIFIED: index linking to /imports + /embeddings
│   │   │   └── imports/
│   │   │       ├── page.tsx                   # NEW: drag-drop UI + batches history
│   │   │       └── actions.ts                 # NEW: server actions
│   │   ├── investors/
│   │   │   ├── page.tsx                       # MODIFIED: full browser (table + map + filters)
│   │   │   ├── [id]/page.tsx                  # NEW: detail + history
│   │   │   └── search/page.tsx                # NEW: NL semantic search
│   │   └── …
│   └── api/
│       ├── import/
│       │   ├── route.ts                       # POST: start import (upload file)
│       │   └── [batchId]/progress/route.ts    # GET (SSE): stream progress
│       └── investors/
│           ├── geojson/route.ts               # GET: filtered GeoJSON for map
│           └── search/route.ts                # POST: semantic search
│
├── lib/
│   ├── env.ts                                 # MODIFIED: add VOYAGE_API_KEY
│   ├── embeddings/
│   │   ├── voyage.ts                          # NEW: Voyage API client
│   │   └── batch.ts                           # NEW: batch + retry + resume
│   └── importer/
│       ├── schema.ts                          # NEW: Zod InvestorRow validation
│       ├── parse.ts                           # NEW: xlsx streaming
│       ├── normalize.ts                       # NEW: country/currency/array
│       ├── countries.ts                       # NEW: name → ISO2 mapping (~250 entries)
│       ├── currencies.ts                      # NEW: USD/GBP/EUR rates
│       ├── upsert.ts                          # NEW: batch upsert + diff to investor_changes
│       ├── pipeline.ts                        # NEW: orchestrates parse → normalize → upsert → embed
│       └── geo/
│           ├── cities500.ts                   # NEW: in-memory loader
│           ├── countries-centroids.ts         # NEW: ~250 fallback centroids
│           ├── lookup.ts                      # NEW: city+country → lat/lng
│           └── data/
│               └── cities500.tsv              # NEW: bundled GeoNames data (~10 MB, gitignored if too big)
│
├── components/
│   ├── investor-map.tsx                       # NEW: MapLibre wrapper
│   ├── investor-table.tsx                     # NEW: TanStack Table virtualized
│   ├── investor-filters.tsx                   # NEW: filter sidebar (Combobox + Slider)
│   ├── import-dropzone.tsx                    # NEW: drag-drop + file submit
│   └── import-progress.tsx                    # NEW: SSE progress UI
│
├── scripts/
│   └── import-xlsx.ts                         # NEW: CLI entry
│
├── supabase/migrations/
│   └── 20260509001000_embedding_dim_1024.sql  # NEW: vector(1536) → vector(1024)
│
└── tests/
    ├── importer/
    │   ├── normalize.test.ts                  # NEW
    │   ├── parse.test.ts                      # NEW (uses sample xlsx fixture)
    │   ├── upsert.test.ts                     # NEW (uses test Supabase or mocks)
    │   └── geo/
    │       └── lookup.test.ts                 # NEW
    └── embeddings/
        └── voyage.test.ts                     # NEW (mocked HTTP)
```

---

## Phase A — Setup (Tasks 1-5)

### Task 1: Update env schema for Voyage

**Files:**
- Modify: `lib/env.ts`, `tests/env.test.ts`, `.env.example`

- [ ] **Step 1: Update test in `tests/env.test.ts` to include VOYAGE_API_KEY**

In the `valid` constant inside the test, add:
```ts
VOYAGE_API_KEY: 'pa-test-key',
```

Then add a new test case:
```ts
it('throws when VOYAGE_API_KEY is missing', () => {
  const { VOYAGE_API_KEY: _omit, ...rest } = valid;
  expect(() => parseEnv(rest)).toThrow(/VOYAGE_API_KEY/);
});
```

- [ ] **Step 2: Run test — should FAIL** (`pnpm test`)

Expected: the missing-key test fails because `parseEnv` doesn't yet require `VOYAGE_API_KEY`.

- [ ] **Step 3: Update `lib/env.ts` schema**

Add to the `EnvSchema`:
```ts
VOYAGE_API_KEY: z.string().min(1),
```

(Place it after `SUPABASE_SERVICE_ROLE_KEY` to keep groupings logical.)

- [ ] **Step 4: Run tests — should PASS** (`pnpm test`)

Expected: 5 env tests pass + 4 whitelist tests = 9 total.

- [ ] **Step 5: Update `.env.example`**

Add after the `OPENAI_API_KEY=` line (in the LLM section):
```
VOYAGE_API_KEY=pa-...        # required for embeddings (Plan 2)
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(env): require VOYAGE_API_KEY for embeddings"
```

---

### Task 2: Switch embedding columns to vector(1024)

**Files:**
- Create: `supabase/migrations/20260509001000_embedding_dim_1024.sql`

- [ ] **Step 1: Create migration file**

```sql
-- Voyage AI voyage-3 outputs 1024-dim vectors (vs OpenAI's 1536).
-- Tables are empty so the alter is trivial. The existing IVFFlat index must be
-- recreated since it is keyed on dimension.

drop index if exists public.investors_emb_idx;

alter table public.investors
  alter column description_emb type vector(1024);

alter table public.missions
  alter column pitch_embedding type vector(1024);

create index investors_emb_idx on public.investors
  using ivfflat (description_emb vector_cosine_ops) with (lists = 100);
```

- [ ] **Step 2: Apply via Supabase CLI**

```bash
supabase db push
```
Expected: migration applies cleanly (notice about "ivfflat with little data" is normal).

- [ ] **Step 3: Verify with a query** (via Supabase dashboard SQL Editor or `psql`):

```sql
select column_name, udt_name, character_maximum_length
from information_schema.columns
where table_name = 'investors' and column_name = 'description_emb';
```
Expected: `udt_name = vector` and the data type description shows `vector(1024)` in `pg_typeof((description_emb))::text` if you query existing data (none yet).

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat(db): switch embedding columns to vector(1024) for Voyage"
```

---

### Task 3: Voyage AI client wrapper (TDD)

**Files:**
- Create: `lib/embeddings/voyage.ts`, `tests/embeddings/voyage.test.ts`

- [ ] **Step 1: Write failing test `tests/embeddings/voyage.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { embedTexts, type VoyageClient } from '@/lib/embeddings/voyage';

describe('voyage embedTexts', () => {
  const fakeFetch = vi.fn();

  beforeEach(() => {
    fakeFetch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const client: VoyageClient = {
    apiKey: 'pa-test',
    model: 'voyage-3',
    inputType: 'document',
    fetchImpl: fakeFetch as unknown as typeof fetch,
  };

  it('returns embeddings in the same order as the input', async () => {
    fakeFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { embedding: [0.1, 0.2], index: 0 },
            { embedding: [0.3, 0.4], index: 1 },
          ],
          usage: { total_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const out = await embedTexts(['alpha', 'beta'], client);
    expect(out).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
  });

  it('handles out-of-order responses by sorting on index', async () => {
    fakeFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { embedding: [0.3, 0.4], index: 1 },
            { embedding: [0.1, 0.2], index: 0 },
          ],
          usage: { total_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const out = await embedTexts(['alpha', 'beta'], client);
    expect(out).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
  });

  it('throws on non-2xx with status code in the message', async () => {
    fakeFetch.mockResolvedValueOnce(
      new Response('rate limited', { status: 429, statusText: 'Too Many Requests' }),
    );

    await expect(embedTexts(['x'], client)).rejects.toThrow(/429/);
  });
});
```

- [ ] **Step 2: Run test — should FAIL** (`pnpm test tests/embeddings/voyage.test.ts`)

Expected: module not found.

- [ ] **Step 3: Implement `lib/embeddings/voyage.ts`**

```ts
import { env } from '@/lib/env';

export type VoyageInputType = 'document' | 'query';

export type VoyageClient = {
  apiKey: string;
  model: string;
  inputType: VoyageInputType;
  fetchImpl?: typeof fetch;
};

export const VOYAGE_MODEL_DIM = 1024;

export function defaultVoyageClient(inputType: VoyageInputType = 'document'): VoyageClient {
  return {
    apiKey: env().VOYAGE_API_KEY,
    model: 'voyage-3',
    inputType,
  };
}

type VoyageResponse = {
  data: Array<{ embedding: number[]; index: number }>;
  usage?: { total_tokens: number };
};

export async function embedTexts(
  texts: readonly string[],
  client: VoyageClient,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const fetchImpl = client.fetchImpl ?? fetch;

  const res = await fetchImpl('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${client.apiKey}`,
    },
    body: JSON.stringify({
      input: texts,
      model: client.model,
      input_type: client.inputType,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Voyage embeddings request failed: ${res.status} ${res.statusText} — ${body}`);
  }

  const json = (await res.json()) as VoyageResponse;
  // Sort by index to preserve input order (Voyage returns indexed entries).
  const sorted = [...json.data].sort((a, b) => a.index - b.index);
  return sorted.map((d) => d.embedding);
}
```

- [ ] **Step 4: Run tests — should PASS** (`pnpm test`)

Expected: 9 (env + whitelist) + 3 (voyage) = 12 tests pass.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(embeddings): voyage ai client with index-stable order"
```

---

### Task 4: Country name → ISO2 mapping

**Files:**
- Create: `lib/importer/countries.ts`

- [ ] **Step 1: Create `lib/importer/countries.ts`**

```ts
/**
 * Map of common country name variants to ISO 3166-1 alpha-2 codes.
 * Built from the values seen in investorlist.com exports + the most frequent
 * spellings/aliases. Lookup is case-insensitive after normalization.
 *
 * NOT exhaustive — covers ~95% of investor data. Unmapped values stay as the
 * original string in the row's raw jsonb for later remediation.
 */
const RAW: Record<string, string> = {
  // Already-ISO2 inputs (idempotent)
  'us': 'US', 'usa': 'US', 'united states': 'US', 'united states of america': 'US',
  'gb': 'GB', 'uk': 'GB', 'united kingdom': 'GB', 'great britain': 'GB', 'england': 'GB', 'scotland': 'GB',
  'fr': 'FR', 'france': 'FR',
  'de': 'DE', 'germany': 'DE', 'deutschland': 'DE',
  'es': 'ES', 'spain': 'ES', 'españa': 'ES',
  'it': 'IT', 'italy': 'IT', 'italia': 'IT',
  'nl': 'NL', 'netherlands': 'NL', 'holland': 'NL',
  'be': 'BE', 'belgium': 'BE',
  'ch': 'CH', 'switzerland': 'CH', 'suisse': 'CH',
  'at': 'AT', 'austria': 'AT', 'österreich': 'AT',
  'se': 'SE', 'sweden': 'SE', 'sverige': 'SE',
  'no': 'NO', 'norway': 'NO',
  'dk': 'DK', 'denmark': 'DK', 'danmark': 'DK',
  'fi': 'FI', 'finland': 'FI',
  'ie': 'IE', 'ireland': 'IE',
  'pt': 'PT', 'portugal': 'PT',
  'pl': 'PL', 'poland': 'PL',
  'cz': 'CZ', 'czech republic': 'CZ', 'czechia': 'CZ',
  'gr': 'GR', 'greece': 'GR',
  'lu': 'LU', 'luxembourg': 'LU',
  'is': 'IS', 'iceland': 'IS',
  'ee': 'EE', 'estonia': 'EE',
  'lv': 'LV', 'latvia': 'LV',
  'lt': 'LT', 'lithuania': 'LT',
  'hu': 'HU', 'hungary': 'HU',
  'ro': 'RO', 'romania': 'RO',
  'bg': 'BG', 'bulgaria': 'BG',
  'sk': 'SK', 'slovakia': 'SK',
  'si': 'SI', 'slovenia': 'SI',
  'hr': 'HR', 'croatia': 'HR',
  'rs': 'RS', 'serbia': 'RS',
  'ua': 'UA', 'ukraine': 'UA',
  'ru': 'RU', 'russia': 'RU',
  'tr': 'TR', 'turkey': 'TR', 'türkiye': 'TR',

  'ca': 'CA', 'canada': 'CA',
  'mx': 'MX', 'mexico': 'MX', 'méxico': 'MX',
  'br': 'BR', 'brazil': 'BR', 'brasil': 'BR',
  'ar': 'AR', 'argentina': 'AR',
  'cl': 'CL', 'chile': 'CL',
  'co': 'CO', 'colombia': 'CO',
  'pe': 'PE', 'peru': 'PE',

  'cn': 'CN', 'china': 'CN', 'people\'s republic of china': 'CN',
  'hk': 'HK', 'hong kong': 'HK',
  'tw': 'TW', 'taiwan': 'TW',
  'jp': 'JP', 'japan': 'JP',
  'kr': 'KR', 'south korea': 'KR', 'korea': 'KR', 'republic of korea': 'KR',
  'in': 'IN', 'india': 'IN',
  'sg': 'SG', 'singapore': 'SG',
  'id': 'ID', 'indonesia': 'ID',
  'my': 'MY', 'malaysia': 'MY',
  'th': 'TH', 'thailand': 'TH',
  'vn': 'VN', 'vietnam': 'VN', 'viet nam': 'VN',
  'ph': 'PH', 'philippines': 'PH',
  'ae': 'AE', 'united arab emirates': 'AE', 'uae': 'AE', 'emirates': 'AE',
  'sa': 'SA', 'saudi arabia': 'SA', 'ksa': 'SA',
  'qa': 'QA', 'qatar': 'QA',
  'kw': 'KW', 'kuwait': 'KW',
  'bh': 'BH', 'bahrain': 'BH',
  'om': 'OM', 'oman': 'OM',
  'il': 'IL', 'israel': 'IL',
  'eg': 'EG', 'egypt': 'EG',
  'ma': 'MA', 'morocco': 'MA',
  'tn': 'TN', 'tunisia': 'TN',
  'za': 'ZA', 'south africa': 'ZA',
  'ng': 'NG', 'nigeria': 'NG',
  'ke': 'KE', 'kenya': 'KE',
  'gh': 'GH', 'ghana': 'GH',
  'ci': 'CI', 'ivory coast': 'CI', 'côte d\'ivoire': 'CI', 'cote d\'ivoire': 'CI',
  'au': 'AU', 'australia': 'AU',
  'nz': 'NZ', 'new zealand': 'NZ',
};

const TABLE: Record<string, string> = Object.fromEntries(
  Object.entries(RAW).map(([k, v]) => [k.toLowerCase().trim(), v]),
);

export function toISO2(input: string | null | undefined): string | null {
  if (!input) return null;
  const key = input.toLowerCase().trim();
  if (!key) return null;
  return TABLE[key] ?? null;
}

/** Returns true if the input is already a known ISO2 code (regardless of case). */
export function isISO2(input: string): boolean {
  return Object.values(TABLE).includes(input.toUpperCase());
}
```

- [ ] **Step 2: Quick smoke test in REPL (optional)**

```bash
node --input-type=module -e "import('./lib/importer/countries.ts').then(m => console.log(m.toISO2('United States'), m.toISO2('uk'), m.toISO2('zzz')))"
```

(Expected: `US GB null` — but this requires `tsx` or build step. Skip if not set up; tests in Task 6 will validate.)

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(importer): country name → ISO2 mapping"
```

---

### Task 5: Currency conversion table

**Files:**
- Create: `lib/importer/currencies.ts`

- [ ] **Step 1: Create `lib/importer/currencies.ts`**

```ts
/**
 * Static FX rates used to normalize ticket sizes to EUR at import time.
 * Updated manually (rare). For the MVP this is more than precise enough —
 * we are bucketing tickets into "fits the mission's range" boolean checks,
 * not doing accounting.
 *
 * Snapshot date: 2026-05-01.
 */
const RATES_TO_EUR: Record<string, number> = {
  EUR: 1.0,
  USD: 0.92, // 1 USD = 0.92 EUR
  GBP: 1.18, // 1 GBP = 1.18 EUR
  CHF: 1.04,
  CAD: 0.67,
  AUD: 0.61,
  JPY: 0.006,
  CNY: 0.13,
  HKD: 0.118,
  SGD: 0.68,
  INR: 0.011,
  AED: 0.25,
  SAR: 0.245,
  ILS: 0.246,
  ZAR: 0.05,
  BRL: 0.18,
  MXN: 0.054,
  KRW: 0.00065,
  TWD: 0.029,
  THB: 0.026,
  PLN: 0.23,
  SEK: 0.087,
  NOK: 0.087,
  DKK: 0.134,
};

/** Default currency assumed for sources that don't specify one (investorlist.com → USD). */
export const DEFAULT_CURRENCY = 'USD';

export function toEUR(amount: number | null | undefined, currency: string = DEFAULT_CURRENCY): number | null {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return null;
  const code = currency.toUpperCase().trim();
  const rate = RATES_TO_EUR[code];
  if (rate === undefined) return null;
  return Math.round(amount * rate);
}

export function isKnownCurrency(code: string): boolean {
  return code.toUpperCase().trim() in RATES_TO_EUR;
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(importer): currency → EUR conversion table"
```

---

## Phase B — Geocoding (Tasks 6-9)

### Task 6: Test the country mapping (TDD catch-up)

**Files:**
- Create: `tests/importer/normalize.test.ts`

- [ ] **Step 1: Create test file** (covers both `countries.ts` and `currencies.ts` since both are pure)

```ts
import { describe, it, expect } from 'vitest';
import { toISO2, isISO2 } from '@/lib/importer/countries';
import { toEUR, isKnownCurrency } from '@/lib/importer/currencies';

describe('countries.toISO2', () => {
  it('maps full names to ISO2', () => {
    expect(toISO2('United States')).toBe('US');
    expect(toISO2('United Kingdom')).toBe('GB');
    expect(toISO2('France')).toBe('FR');
  });

  it('is case-insensitive and trims', () => {
    expect(toISO2('  united kingdom  ')).toBe('GB');
    expect(toISO2('GERMANY')).toBe('DE');
  });

  it('maps ISO2 to ISO2 (idempotent)', () => {
    expect(toISO2('US')).toBe('US');
    expect(toISO2('fr')).toBe('FR');
  });

  it('returns null for unknown / empty', () => {
    expect(toISO2('Atlantis')).toBeNull();
    expect(toISO2('')).toBeNull();
    expect(toISO2(null)).toBeNull();
    expect(toISO2(undefined)).toBeNull();
  });
});

describe('countries.isISO2', () => {
  it('recognizes known codes', () => {
    expect(isISO2('US')).toBe(true);
    expect(isISO2('us')).toBe(true);
  });
  it('rejects unknown codes', () => {
    expect(isISO2('ZZ')).toBe(false);
  });
});

describe('currencies.toEUR', () => {
  it('returns the same value for EUR', () => {
    expect(toEUR(1000, 'EUR')).toBe(1000);
  });
  it('converts USD to EUR', () => {
    expect(toEUR(1000, 'USD')).toBe(920);
  });
  it('defaults to USD when no currency given', () => {
    expect(toEUR(1000)).toBe(920);
  });
  it('rounds to integer (no fractional EUR cents stored)', () => {
    const v = toEUR(1234, 'GBP');
    expect(Number.isInteger(v)).toBe(true);
  });
  it('returns null for null / unknown currency', () => {
    expect(toEUR(null)).toBeNull();
    expect(toEUR(1000, 'XYZ')).toBeNull();
  });
});

describe('currencies.isKnownCurrency', () => {
  it('accepts USD and EUR', () => {
    expect(isKnownCurrency('USD')).toBe(true);
    expect(isKnownCurrency('eur')).toBe(true);
  });
  it('rejects unknown', () => {
    expect(isKnownCurrency('ZZZ')).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests — should PASS** (`pnpm test`)

Expected: 9 (prior) + 3 (voyage) + ~14 (here) = 26 tests pass.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "test(importer): country and currency normalization tests"
```

---

### Task 7: Country centroids fallback

**Files:**
- Create: `lib/importer/geo/countries-centroids.ts`

- [ ] **Step 1: Create `lib/importer/geo/countries-centroids.ts`**

```ts
/**
 * Approximate country centroids (lat, lng). Used as a fallback when a city
 * lookup fails. Source: https://github.com/google/dspl/blob/master/samples/google/canonical/countries.csv
 * (public domain). A small jitter is applied at consumer level to avoid pin
 * stacking when many investors fall back to the same country.
 */
type Centroid = readonly [lat: number, lng: number];

export const COUNTRY_CENTROIDS: Record<string, Centroid> = {
  US: [37.0902, -95.7129], GB: [55.3781, -3.4360], FR: [46.2276, 2.2137],
  DE: [51.1657, 10.4515], ES: [40.4637, -3.7492], IT: [41.8719, 12.5674],
  NL: [52.1326, 5.2913], BE: [50.5039, 4.4699], CH: [46.8182, 8.2275],
  AT: [47.5162, 14.5501], SE: [60.1282, 18.6435], NO: [60.4720, 8.4689],
  DK: [56.2639, 9.5018], FI: [61.9241, 25.7482], IE: [53.4129, -8.2439],
  PT: [39.3999, -8.2245], PL: [51.9194, 19.1451], CZ: [49.8175, 15.4730],
  GR: [39.0742, 21.8243], LU: [49.8153, 6.1296], IS: [64.9631, -19.0208],
  EE: [58.5953, 25.0136], LV: [56.8796, 24.6032], LT: [55.1694, 23.8813],
  HU: [47.1625, 19.5033], RO: [45.9432, 24.9668], BG: [42.7339, 25.4858],
  SK: [48.6690, 19.6990], SI: [46.1512, 14.9955], HR: [45.1, 15.2],
  RS: [44.0165, 21.0059], UA: [48.3794, 31.1656], RU: [61.5240, 105.3188],
  TR: [38.9637, 35.2433],

  CA: [56.1304, -106.3468], MX: [23.6345, -102.5528], BR: [-14.2350, -51.9253],
  AR: [-38.4161, -63.6167], CL: [-35.6751, -71.5430], CO: [4.5709, -74.2973],
  PE: [-9.1900, -75.0152],

  CN: [35.8617, 104.1954], HK: [22.3193, 114.1694], TW: [23.6978, 120.9605],
  JP: [36.2048, 138.2529], KR: [35.9078, 127.7669], IN: [20.5937, 78.9629],
  SG: [1.3521, 103.8198], ID: [-0.7893, 113.9213], MY: [4.2105, 101.9758],
  TH: [15.8700, 100.9925], VN: [14.0583, 108.2772], PH: [12.8797, 121.7740],
  AE: [23.4241, 53.8478], SA: [23.8859, 45.0792], QA: [25.3548, 51.1839],
  KW: [29.3117, 47.4818], BH: [25.9304, 50.6378], OM: [21.4735, 55.9754],
  IL: [31.0461, 34.8516], EG: [26.8206, 30.8025], MA: [31.7917, -7.0926],
  TN: [33.8869, 9.5375], ZA: [-30.5595, 22.9375], NG: [9.0820, 8.6753],
  KE: [-0.0236, 37.9062], GH: [7.9465, -1.0232], CI: [7.5400, -5.5471],

  AU: [-25.2744, 133.7751], NZ: [-40.9006, 174.8860],
};

export function countryCentroid(iso2: string | null): Centroid | null {
  if (!iso2) return null;
  return COUNTRY_CENTROIDS[iso2.toUpperCase()] ?? null;
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(importer): country centroids fallback for geocoding"
```

---

### Task 8: GeoNames cities500 bundle + loader

**Files:**
- Create: `lib/importer/geo/data/cities500.tsv` (downloaded), `lib/importer/geo/cities500.ts` (loader), `lib/importer/geo/lookup.ts`, `tests/importer/geo/lookup.test.ts`

- [ ] **Step 1: Download the GeoNames `cities500` dataset**

```bash
mkdir -p lib/importer/geo/data
cd /tmp
curl -L -o cities500.zip https://download.geonames.org/export/dump/cities500.zip
unzip -p cities500.zip cities500.txt > /home/darellchooks/Bureau/venture/lib/importer/geo/data/cities500.tsv
cd /home/darellchooks/Bureau/venture
ls -lh lib/importer/geo/data/cities500.tsv
```
Expected: ~32 MB file.

- [ ] **Step 2: Add a focused projection (smaller bundle)**

The full `cities500.tsv` is 32 MB with 19 fields per row. We only need: `name` (col 2), `country_code` (col 9), `latitude` (col 5), `longitude` (col 6), `population` (col 15). Project it down to keep the runtime memory footprint low:

```bash
awk -F'\t' '{print $9 "\t" tolower($2) "\t" $5 "\t" $6 "\t" $15}' \
  lib/importer/geo/data/cities500.tsv \
  > lib/importer/geo/data/cities500.min.tsv
ls -lh lib/importer/geo/data/cities500.min.tsv
rm lib/importer/geo/data/cities500.tsv
```
Expected: ~6-8 MB. Format per line: `COUNTRY\tname_lower\tlat\tlng\tpopulation`.

- [ ] **Step 3: Decide gitignore policy**

The `.min.tsv` is ~7 MB — large but reasonable to commit (it's bundled data, not logs). Add a comment to `.gitignore` so anyone scanning knows it's intentional.

```bash
# Append to the existing .gitignore (don't replace existing rules):
# Don't ignore the bundled GeoNames cities500.min.tsv — it's part of the importer
# and is checked in deliberately (~7 MB).
```

Actually no edit to `.gitignore` needed — the file isn't matched by any current rule. Just verify:
```bash
git check-ignore lib/importer/geo/data/cities500.min.tsv
```
Expected: exit code 1 (not ignored), no output.

- [ ] **Step 4: Create the loader `lib/importer/geo/cities500.ts`**

```ts
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type CityRecord = {
  country: string; // ISO2
  name: string;    // lowercased
  lat: number;
  lng: number;
  population: number;
};

let cache: Map<string, CityRecord[]> | null = null;

/**
 * Loads cities500.min.tsv into a Map keyed by `${ISO2}:${name_lower}` → records.
 * (Multiple cities can share a name within a country; we keep all and pick the
 * most populated at lookup time.)
 *
 * Lazy + cached for the life of the process. Memory footprint ~30 MB resident.
 */
export function loadCities(): Map<string, CityRecord[]> {
  if (cache) return cache;

  const file = path.join(process.cwd(), 'lib/importer/geo/data/cities500.min.tsv');
  const text = readFileSync(file, 'utf8');
  const map = new Map<string, CityRecord[]>();

  for (const line of text.split('\n')) {
    if (!line) continue;
    const [country, name, lat, lng, pop] = line.split('\t');
    if (!country || !name || !lat || !lng) continue;
    const key = `${country}:${name}`;
    const rec: CityRecord = {
      country,
      name,
      lat: Number(lat),
      lng: Number(lng),
      population: Number(pop) || 0,
    };
    const existing = map.get(key);
    if (existing) existing.push(rec);
    else map.set(key, [rec]);
  }

  cache = map;
  return map;
}

/** Test helper — clears the in-memory cache. */
export function _resetCitiesCache(): void {
  cache = null;
}
```

- [ ] **Step 5: Create `lib/importer/geo/lookup.ts`**

```ts
import { loadCities } from './cities500';
import { countryCentroid } from './countries-centroids';

export type LatLng = { lat: number; lng: number };

/**
 * Resolve (city, ISO2 country) to (lat, lng).
 * 1. Exact city + country match in cities500 → most populated record.
 * 2. Country centroid with deterministic per-input jitter (avoids pin stacking).
 * 3. null if nothing works.
 */
export function geocode(city: string | null | undefined, iso2: string | null): LatLng | null {
  const country = iso2?.toUpperCase() ?? null;

  if (city && country) {
    const map = loadCities();
    const key = `${country}:${city.toLowerCase().trim()}`;
    const matches = map.get(key);
    if (matches && matches.length > 0) {
      const best = matches.reduce((a, b) => (a.population >= b.population ? a : b));
      return { lat: best.lat, lng: best.lng };
    }
  }

  const centroid = countryCentroid(country);
  if (!centroid) return null;

  // Deterministic small jitter so pins don't stack on the same point.
  const seed = (city ?? '') + (country ?? '');
  const hash = simpleHash(seed);
  const dLat = ((hash & 0xff) / 255 - 0.5) * 0.5;        // ±0.25°
  const dLng = (((hash >> 8) & 0xff) / 255 - 0.5) * 0.5; // ±0.25°
  return { lat: centroid[0] + dLat, lng: centroid[1] + dLng };
}

function simpleHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
```

- [ ] **Step 6: Test `tests/importer/geo/lookup.test.ts`**

```ts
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
```

- [ ] **Step 7: Run tests** (`pnpm test`)

Expected: prior 26 + 6 here = 32 tests pass.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(importer): geocoding via geonames cities500 + country fallback"
```

---

### Task 9: Voyage batch wrapper with retries

**Files:**
- Create: `lib/embeddings/batch.ts`

- [ ] **Step 1: Create `lib/embeddings/batch.ts`**

```ts
import { embedTexts, defaultVoyageClient, type VoyageInputType } from './voyage';

/** Voyage's per-request limit is 128 inputs (voyage-3). Stay under 100 for safety. */
export const VOYAGE_BATCH_SIZE = 100;

export type BatchProgress = {
  done: number;
  total: number;
  failed: number;
};

/**
 * Embeds a list of texts in batches with exponential-backoff retries on
 * network/5xx/429 errors. Each batch's embeddings are written via `onBatch`
 * before moving to the next — callers can persist partials and resume safely.
 *
 * Returns the total number of successfully embedded items.
 */
export async function embedBatched(
  texts: readonly { id: string; text: string }[],
  onBatch: (batch: { id: string; vec: number[] }[]) => Promise<void>,
  opts: {
    inputType?: VoyageInputType;
    batchSize?: number;
    onProgress?: (p: BatchProgress) => void;
    maxRetriesPerBatch?: number;
  } = {},
): Promise<number> {
  const inputType = opts.inputType ?? 'document';
  const batchSize = opts.batchSize ?? VOYAGE_BATCH_SIZE;
  const maxRetries = opts.maxRetriesPerBatch ?? 4;
  const client = defaultVoyageClient(inputType);

  let done = 0;
  let failed = 0;

  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);

    let attempt = 0;
    while (attempt <= maxRetries) {
      try {
        const vecs = await embedTexts(slice.map((s) => s.text), client);
        const out = slice.map((s, k) => ({ id: s.id, vec: vecs[k] }));
        await onBatch(out);
        done += slice.length;
        opts.onProgress?.({ done, total: texts.length, failed });
        break;
      } catch (err) {
        attempt++;
        if (attempt > maxRetries) {
          failed += slice.length;
          opts.onProgress?.({ done, total: texts.length, failed });
          // eslint-disable-next-line no-console
          console.error(`[embed] batch ${i}-${i + slice.length} failed permanently:`, err);
          break;
        }
        const delayMs = Math.min(30_000, 500 * 2 ** (attempt - 1));
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  return done;
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(embeddings): batch wrapper with exponential-backoff retries"
```

---

## Phase C — Import pipeline (Tasks 10-15)

### Task 10: Zod row schema

**Files:**
- Create: `lib/importer/schema.ts`

- [ ] **Step 1: Create `lib/importer/schema.ts`**

```ts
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
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(importer): zod row schema"
```

---

### Task 11: Normalize function (TDD)

**Files:**
- Create: `lib/importer/normalize.ts`
- Modify: `tests/importer/normalize.test.ts` (append cases)

- [ ] **Step 1: Append to `tests/importer/normalize.test.ts`**

Add at the end of the file:

```ts
import { normalizeRow, splitArrayCell, trimOrNull } from '@/lib/importer/normalize';

describe('normalize.splitArrayCell', () => {
  it('splits on commas and trims', () => {
    expect(splitArrayCell('Seed, Series A, Growth')).toEqual(['Seed', 'Series A', 'Growth']);
  });
  it('drops empty entries', () => {
    expect(splitArrayCell('Seed,,Series A')).toEqual(['Seed', 'Series A']);
  });
  it('returns [] for null / empty', () => {
    expect(splitArrayCell(null)).toEqual([]);
    expect(splitArrayCell('  ')).toEqual([]);
  });
});

describe('normalize.trimOrNull', () => {
  it('trims', () => expect(trimOrNull('  x  ')).toBe('x'));
  it('returns null for empty / whitespace', () => {
    expect(trimOrNull('')).toBeNull();
    expect(trimOrNull('   ')).toBeNull();
    expect(trimOrNull(null)).toBeNull();
    expect(trimOrNull(undefined)).toBeNull();
  });
});

describe('normalize.normalizeRow', () => {
  it('produces an InvestorRow with country normalized to ISO2 and tickets in EUR', () => {
    const out = normalizeRow({
      Investor: 'Acme VC',
      Type: 'VC',
      City: 'Paris',
      Country: 'France',
      Stages: 'Seed, Series A',
      MinInvestmentSize: 100000, // USD assumed
      MaxInvestmentSize: 1000000,
      Description: '  A French VC.  ',
    });
    expect(out.name).toBe('Acme VC');
    expect(out.country).toBe('FR');
    expect(out.stages).toEqual(['Seed', 'Series A']);
    expect(out.min_ticket_eur).toBe(92000); // 100000 * 0.92
    expect(out.max_ticket_eur).toBe(920000);
    expect(out.description).toBe('A French VC.');
  });

  it('preserves the raw row in `raw`', () => {
    const out = normalizeRow({ Investor: 'X', UnknownColumn: 'preserved' });
    expect(out.raw?.UnknownColumn).toBe('preserved');
  });

  it('returns null country if unmappable', () => {
    const out = normalizeRow({ Investor: 'X', Country: 'Atlantis' });
    expect(out.country).toBeNull();
  });

  it('throws if Investor name is missing', () => {
    expect(() => normalizeRow({ Type: 'VC' })).toThrow(/name/i);
  });
});
```

- [ ] **Step 2: Run tests — should FAIL** (`pnpm test`) on the new normalizeRow imports.

- [ ] **Step 3: Implement `lib/importer/normalize.ts`**

```ts
import type { InvestorRow } from './schema';
import { toISO2 } from './countries';
import { toEUR, DEFAULT_CURRENCY } from './currencies';

/** A raw row from xlsx — keys are the column headers (Investor, Type, City, …). */
export type RawRow = Record<string, unknown>;

export function trimOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length === 0 ? null : s;
}

export function splitArrayCell(v: unknown): string[] {
  const s = trimOrNull(v);
  if (!s) return [];
  return s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

function toIntOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Normalize one raw row into an InvestorRow. Throws if `Investor` (the only
 * required field) is missing. Currency is assumed `DEFAULT_CURRENCY` unless
 * a `Currency` column is present.
 */
export function normalizeRow(raw: RawRow): InvestorRow {
  const name = trimOrNull(raw.Investor ?? raw.name);
  if (!name) throw new Error('Row is missing the Investor (name) field');

  const currency = (trimOrNull(raw.Currency) ?? DEFAULT_CURRENCY).toUpperCase();
  const minTicket = toIntOrNull(raw.MinInvestmentSize ?? raw.min_ticket);
  const maxTicket = toIntOrNull(raw.MaxInvestmentSize ?? raw.max_ticket);

  const country = toISO2(trimOrNull(raw.Country));

  return {
    source_id: trimOrNull(raw.Profile ?? raw.source_id),
    name,
    type: trimOrNull(raw.Type),
    address: trimOrNull(raw.Address),
    city: trimOrNull(raw.City),
    country,
    website: trimOrNull(raw.Website),
    linkedin: trimOrNull(raw.LinkedIn),
    contact_email: trimOrNull(raw.ContactEmail)?.toLowerCase() ?? null,
    contact_phone: trimOrNull(raw.ContactPhone),
    description: trimOrNull(raw.Description),
    year_founded: toIntOrNull(raw.YearFounded),
    min_ticket_eur: toEUR(minTicket, currency),
    max_ticket_eur: toEUR(maxTicket, currency),
    stages: splitArrayCell(raw.Stages),
    asset_classes: splitArrayCell(raw.AssetClass),
    industry_focus: splitArrayCell(raw.IndustryFocus),
    geo_focus: splitArrayCell(raw.GeographicalFocus),
    requirements: splitArrayCell(raw.Requirements),
    portfolio: splitArrayCell(raw.PortfolioCompanies),
    raw: raw as Record<string, unknown>,
  };
}
```

- [ ] **Step 4: Run tests — should PASS** (`pnpm test`)

Expected: 32 + 11 = 43 tests pass.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(importer): normalizeRow with TDD coverage"
```

---

### Task 12: Xlsx parser (streaming)

**Files:**
- Create: `lib/importer/parse.ts`

- [ ] **Step 1: Install exceljs**

```bash
pnpm add exceljs
```

- [ ] **Step 2: Create `lib/importer/parse.ts`**

```ts
import { createReadStream } from 'node:fs';
import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type RawSheetRow = Record<string, unknown>;

/**
 * Stream-parses the first worksheet of an xlsx file and yields one object
 * per data row, keyed by the column headers from row 1.
 *
 * Memory footprint is bounded — works on the 22k-row file without loading
 * the whole sheet at once.
 */
export async function* parseXlsx(filePath: string): AsyncGenerator<RawSheetRow, void, unknown> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(createReadStream(filePath), {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    worksheets: 'emit',
  });

  for await (const worksheet of workbook) {
    let headers: string[] | null = null;

    for await (const row of worksheet) {
      const values = row.values as unknown[];
      // exceljs prepends a null at index 0 to be 1-indexed.
      const cells = values.slice(1);

      if (!headers) {
        headers = cells.map((v) => (v == null ? '' : String(v).trim()));
        continue;
      }

      const obj: RawSheetRow = {};
      for (let i = 0; i < headers.length; i++) {
        const key = headers[i];
        if (!key) continue;
        let v = cells[i];
        // Excel may store hyperlinks as { text, hyperlink } — keep the URL.
        if (v && typeof v === 'object' && 'hyperlink' in (v as Record<string, unknown>)) {
          v = (v as { hyperlink: string }).hyperlink;
        }
        obj[key] = v ?? null;
      }

      // Skip empty rows.
      if (Object.values(obj).every((v) => v === null || v === '' || v === undefined)) continue;
      yield obj;
    }

    // Only process the first worksheet.
    return;
  }
}

/** SHA256 hash of a file (used for import-batch idempotency). */
export function sha256File(filePath: string): string {
  const buf = readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex');
}
```

- [ ] **Step 3: Smoke test**

If you have the xlsx at `data/22-653-Startup-Investors-Globally.xlsx`, run a quick check via a one-liner:

```bash
node --import tsx --eval "
import('./lib/importer/parse.ts').then(async (m) => {
  let count = 0;
  for await (const row of m.parseXlsx('data/22-653-Startup-Investors-Globally.xlsx')) {
    if (count === 0) console.log('first row keys:', Object.keys(row));
    count++;
  }
  console.log('total rows:', count);
});
"
```

Expected: prints headers (Profile, Investor, Type, …) and a count near 22 653.

If `tsx` isn't installed: `pnpm add -D tsx` first.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat(importer): streaming xlsx parser + sha256 file hash"
```

---

### Task 13: Upsert + diff to investor_changes

**Files:**
- Create: `lib/importer/upsert.ts`

- [ ] **Step 1: Create `lib/importer/upsert.ts`**

```ts
import type { InvestorRow } from './schema';
import { adminSupabase } from '@/lib/supabase/admin';

const BATCH_SIZE = 200;

export type UpsertStats = {
  inserted: number;
  updated: number;
  skipped: number;
};

/**
 * Upserts a batch of investor rows.
 *
 * Dedup key: (lower(name), country). On conflict, non-null new values win for
 * scalars; arrays are merged (set union, preserving existing values). Each
 * mutation also writes a row into `investor_changes` so we keep a per-import
 * audit trail.
 *
 * Implementation note: Supabase's PostgREST `upsert` doesn't support complex
 * server-side merge, so we do read → diff → write per-batch. For 22k rows in
 * batches of 200, this is ~110 round-trips of ~50 ms = ~6 s. Acceptable for
 * an offline import.
 */
export async function upsertBatch(
  rows: InvestorRow[],
  batchId: string,
): Promise<UpsertStats> {
  const stats: UpsertStats = { inserted: 0, updated: 0, skipped: 0 };
  const sb = adminSupabase();

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const slice = rows.slice(i, i + BATCH_SIZE);

    // Step 1: fetch existing matches by (lower(name), country)
    const dedupKeys = slice
      .filter((r) => r.country)
      .map((r) => `${r.name.toLowerCase()}|${r.country}`);

    const { data: existing } = await sb
      .from('investors')
      .select('id, name, country, type, address, city, website, linkedin, contact_email, contact_phone, description, year_founded, min_ticket_eur, max_ticket_eur, stages, asset_classes, industry_focus, geo_focus, requirements, portfolio, lat, lng, raw')
      .in('country', [...new Set(slice.map((r) => r.country).filter(Boolean) as string[])]);

    const existingByKey = new Map<string, Record<string, unknown>>();
    for (const row of existing ?? []) {
      const k = `${(row as { name: string }).name.toLowerCase()}|${(row as { country: string }).country}`;
      existingByKey.set(k, row as Record<string, unknown>);
    }

    const toInsert: Array<InvestorRow & { imported_from: string }> = [];
    const toUpdate: Array<{ id: string; patch: Partial<InvestorRow>; diff: Record<string, { from: unknown; to: unknown }>; prev: Record<string, unknown> }> = [];

    for (const row of slice) {
      if (!row.country) {
        stats.skipped += 1;
        continue;
      }
      const key = `${row.name.toLowerCase()}|${row.country}`;
      const existingRow = existingByKey.get(key);
      if (!existingRow) {
        toInsert.push({ ...row, imported_from: batchId });
      } else {
        const { patch, diff } = computeDiff(existingRow, row);
        if (Object.keys(patch).length === 0) {
          // Nothing changed.
          continue;
        }
        toUpdate.push({ id: existingRow.id as string, patch, diff, prev: existingRow });
      }
    }

    // Step 2: insert new rows
    if (toInsert.length > 0) {
      const { error: insErr } = await sb.from('investors').insert(toInsert);
      if (insErr) throw insErr;
      stats.inserted += toInsert.length;

      // Audit
      const audits = toInsert.map((r) => ({
        investor_id: undefined as unknown as string, // need the id back from insert; see fetch below
        batch_id: batchId,
        change_type: 'created' as const,
        diff: r as unknown as Record<string, unknown>,
      }));
      // Re-fetch ids to record audit rows
      const { data: inserted } = await sb
        .from('investors')
        .select('id, name, country')
        .in('country', [...new Set(toInsert.map((r) => r.country).filter(Boolean) as string[])])
        .in('name', toInsert.map((r) => r.name));
      const auditsWithIds = (inserted ?? [])
        .map((row) => {
          const r = row as { id: string; name: string; country: string };
          const idx = toInsert.findIndex(
            (t) => t.name === r.name && t.country === r.country,
          );
          if (idx === -1) return null;
          return {
            investor_id: r.id,
            batch_id: batchId,
            change_type: 'created' as const,
            diff: toInsert[idx] as unknown as Record<string, unknown>,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (auditsWithIds.length > 0) {
        await sb.from('investor_changes').insert(auditsWithIds);
      }
    }

    // Step 3: update existing rows + audit
    for (const u of toUpdate) {
      const { error: updErr } = await sb
        .from('investors')
        .update({ ...u.patch, imported_from: batchId, updated_at: new Date().toISOString() })
        .eq('id', u.id);
      if (updErr) throw updErr;
      stats.updated += 1;

      await sb.from('investor_changes').insert({
        investor_id: u.id,
        batch_id: batchId,
        change_type: 'updated' as const,
        diff: u.diff,
        prev_snapshot: u.prev,
      });
    }
  }

  return stats;
}

const ARRAY_FIELDS: Array<keyof InvestorRow> = [
  'stages',
  'asset_classes',
  'industry_focus',
  'geo_focus',
  'requirements',
  'portfolio',
];

function computeDiff(
  existing: Record<string, unknown>,
  next: InvestorRow,
): { patch: Partial<InvestorRow>; diff: Record<string, { from: unknown; to: unknown }> } {
  const patch: Record<string, unknown> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  for (const [field, nextVal] of Object.entries(next)) {
    if (field === 'raw' || field === 'name' || field === 'country') continue;
    const prev = existing[field];

    if (ARRAY_FIELDS.includes(field as keyof InvestorRow)) {
      const merged = unionStringArrays(
        (Array.isArray(prev) ? (prev as string[]) : []),
        (Array.isArray(nextVal) ? (nextVal as string[]) : []),
      );
      if (!arraysEqual(merged, (prev as string[]) ?? [])) {
        patch[field] = merged;
        diff[field] = { from: prev, to: merged };
      }
      continue;
    }

    if (nextVal === null || nextVal === undefined) continue; // don't overwrite with null
    if (prev === nextVal) continue;
    patch[field] = nextVal;
    diff[field] = { from: prev, to: nextVal };
  }

  return { patch: patch as Partial<InvestorRow>, diff };
}

function unionStringArrays(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])];
}

function arraysEqual(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(importer): batch upsert with array-merge and diff audit"
```

---

### Task 14: Pipeline orchestrator

**Files:**
- Create: `lib/importer/pipeline.ts`

- [ ] **Step 1: Create `lib/importer/pipeline.ts`**

```ts
import { adminSupabase } from '@/lib/supabase/admin';
import { parseXlsx, sha256File } from './parse';
import { normalizeRow } from './normalize';
import { InvestorRowSchema, type InvestorRow } from './schema';
import { upsertBatch, type UpsertStats } from './upsert';
import { embedBatched } from '@/lib/embeddings/batch';
import { geocode } from './geo/lookup';
import path from 'node:path';

export type PipelineEvent =
  | { type: 'started'; filename: string; batchId: string }
  | { type: 'parse-progress'; rowsParsed: number }
  | { type: 'upsert-progress'; processed: number; total: number; stats: UpsertStats }
  | { type: 'embed-progress'; done: number; total: number; failed: number }
  | { type: 'finished'; stats: UpsertStats; embedded: number; durationMs: number }
  | { type: 'error'; message: string };

const PARSE_BATCH = 1000;

/**
 * Runs the full import pipeline for a single file. Yields progress events.
 * Idempotent: if the file's sha256 matches an existing import_batches row,
 * yields { type: 'error', message: 'already-imported' } and stops.
 */
export async function* runImport(filePath: string, opts: { force?: boolean } = {}): AsyncGenerator<PipelineEvent, void, unknown> {
  const sb = adminSupabase();
  const filename = path.basename(filePath);
  const fileHash = sha256File(filePath);
  const startedAt = Date.now();

  if (!opts.force) {
    const { data: existingBatch } = await sb
      .from('import_batches')
      .select('id')
      .eq('file_hash', fileHash)
      .maybeSingle();
    if (existingBatch) {
      yield { type: 'error', message: `File ${filename} (sha256 ${fileHash.slice(0, 12)}…) already imported.` };
      return;
    }
  }

  const { data: batch, error: batchErr } = await sb
    .from('import_batches')
    .insert({ filename, file_hash: fileHash })
    .select('id')
    .single();
  if (batchErr || !batch) {
    yield { type: 'error', message: `Failed to create batch row: ${batchErr?.message ?? 'unknown'}` };
    return;
  }
  const batchId = (batch as { id: string }).id;
  yield { type: 'started', filename, batchId };

  // Phase 1: parse + normalize + geocode in memory (~22k rows × ~1 KB = 22 MB OK)
  const buffer: InvestorRow[] = [];
  let rowsParsed = 0;
  let parseErrors = 0;

  for await (const raw of parseXlsx(filePath)) {
    rowsParsed++;
    try {
      const normalized = normalizeRow(raw);
      const validated = InvestorRowSchema.parse(normalized);
      const ll = geocode(validated.city, validated.country ?? null);
      validated.lat = ll?.lat ?? null;
      validated.lng = ll?.lng ?? null;
      buffer.push(validated);
    } catch {
      parseErrors++;
    }
    if (rowsParsed % PARSE_BATCH === 0) {
      yield { type: 'parse-progress', rowsParsed };
    }
  }
  yield { type: 'parse-progress', rowsParsed };

  // Phase 2: upsert
  const overallStats: UpsertStats = { inserted: 0, updated: 0, skipped: parseErrors };
  const UPSERT_CHUNK = 1000;
  for (let i = 0; i < buffer.length; i += UPSERT_CHUNK) {
    const chunk = buffer.slice(i, i + UPSERT_CHUNK);
    const stats = await upsertBatch(chunk, batchId);
    overallStats.inserted += stats.inserted;
    overallStats.updated += stats.updated;
    overallStats.skipped += stats.skipped;
    yield { type: 'upsert-progress', processed: i + chunk.length, total: buffer.length, stats: overallStats };
  }

  // Update the batch row with final counts
  await sb.from('import_batches').update({
    row_count: rowsParsed,
    inserted_count: overallStats.inserted,
    updated_count: overallStats.updated,
    skipped_count: overallStats.skipped,
  }).eq('id', batchId);

  // Phase 3: embeddings for any investor whose description is set and emb is null
  const { data: needsEmbedding } = await sb
    .from('investors')
    .select('id, description')
    .is('description_emb', null)
    .not('description', 'is', null)
    .gt('length(description)', 30);

  const targets = (needsEmbedding ?? [])
    .map((r) => r as { id: string; description: string })
    .filter((r) => r.description && r.description.length > 30);

  if (targets.length === 0) {
    yield { type: 'finished', stats: overallStats, embedded: 0, durationMs: Date.now() - startedAt };
    return;
  }

  let embedded = 0;
  await embedBatched(
    targets.map((t) => ({ id: t.id, text: t.description })),
    async (batchOut) => {
      // Persist each batch's embeddings
      for (const { id, vec } of batchOut) {
        await sb.from('investors').update({ description_emb: vec }).eq('id', id);
      }
      embedded += batchOut.length;
    },
    {
      onProgress: (p) => {
        // Fire-and-forget event; the consumer will see via the wrapper below.
      },
    },
  );

  yield { type: 'embed-progress', done: embedded, total: targets.length, failed: targets.length - embedded };
  yield { type: 'finished', stats: overallStats, embedded, durationMs: Date.now() - startedAt };
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(importer): pipeline orchestrator with progress events"
```

---

### Task 15: Wire pipeline events through embedBatched

**Files:**
- Modify: `lib/importer/pipeline.ts` (the `embed-progress` event currently only fires once at the end — fix it to fire incrementally)

- [ ] **Step 1: Refactor the embed phase to emit incremental events**

In `pipeline.ts`, replace the `embedBatched(...)` block with:

```ts
  let embedded = 0;
  // We can't `yield` from inside the `embedBatched` callback (it's an async fn,
  // not a generator), so we collect progress and yield between batches.
  let pendingProgress: { done: number; total: number; failed: number } | null = null;

  const persistAndCount = async (batchOut: { id: string; vec: number[] }[]) => {
    for (const { id, vec } of batchOut) {
      await adminSupabase().from('investors').update({ description_emb: vec }).eq('id', id);
    }
    embedded += batchOut.length;
    pendingProgress = { done: embedded, total: targets.length, failed: 0 };
  };

  // Process one Voyage batch at a time so we can yield between them.
  const VOYAGE_BATCH = 100;
  for (let i = 0; i < targets.length; i += VOYAGE_BATCH) {
    const slice = targets.slice(i, i + VOYAGE_BATCH);
    await embedBatched(
      slice.map((t) => ({ id: t.id, text: t.description })),
      persistAndCount,
    );
    if (pendingProgress) {
      yield { type: 'embed-progress', ...pendingProgress };
      pendingProgress = null;
    }
  }
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(importer): emit embed-progress between Voyage batches"
```

---

## Phase D — CLI (Tasks 16-17)

### Task 16: CLI script

**Files:**
- Create: `scripts/import-xlsx.ts`
- Modify: `package.json` (add `import` script)

- [ ] **Step 1: Install commander + tsx**

```bash
pnpm add commander
pnpm add -D tsx
```

- [ ] **Step 2: Create `scripts/import-xlsx.ts`**

```ts
#!/usr/bin/env node
import { Command } from 'commander';
import { runImport } from '@/lib/importer/pipeline';
import { existsSync } from 'node:fs';
import path from 'node:path';

const program = new Command();

program
  .name('import-xlsx')
  .description('Import an investor xlsx into the venture-app DB.')
  .argument('<files...>', 'one or more xlsx file paths')
  .option('--force', 'reimport even if file_hash matches an existing batch', false)
  .action(async (files: string[], opts: { force: boolean }) => {
    const totalStart = Date.now();

    for (const file of files) {
      const abs = path.resolve(process.cwd(), file);
      if (!existsSync(abs)) {
        console.error(`✗ File not found: ${abs}`);
        process.exitCode = 1;
        continue;
      }

      console.log(`\n→ ${path.basename(abs)}`);
      const start = Date.now();
      let rowsParsed = 0;
      let upsertText = '';
      let embedText = '';

      for await (const evt of runImport(abs, { force: opts.force })) {
        switch (evt.type) {
          case 'started':
            console.log(`  batch ${evt.batchId.slice(0, 8)}… created`);
            break;
          case 'parse-progress':
            rowsParsed = evt.rowsParsed;
            process.stdout.write(`\r  parsing… ${rowsParsed.toLocaleString()} rows`);
            break;
          case 'upsert-progress':
            upsertText = `  upsert ${evt.processed}/${evt.total} (ins ${evt.stats.inserted}, upd ${evt.stats.updated}, skip ${evt.stats.skipped})`;
            process.stdout.write(`\r${upsertText}`);
            break;
          case 'embed-progress':
            embedText = `  embed ${evt.done}/${evt.total} (failed ${evt.failed})`;
            process.stdout.write(`\r${embedText}`);
            break;
          case 'finished':
            process.stdout.write(`\n✓ done in ${(Date.now() - start) / 1000}s — `);
            console.log(`ins ${evt.stats.inserted}, upd ${evt.stats.updated}, skip ${evt.stats.skipped}, embed ${evt.embedded}`);
            break;
          case 'error':
            process.stdout.write('\n');
            console.error(`✗ ${evt.message}`);
            process.exitCode = 1;
            break;
        }
      }
    }

    console.log(`\nTotal time: ${((Date.now() - totalStart) / 1000).toFixed(1)}s`);
  });

program.parseAsync().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 3: Add the `import` script to `package.json`**

In the `"scripts"` block, add:

```json
"import": "tsx scripts/import-xlsx.ts"
```

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat(importer): CLI entry via tsx + commander"
```

---

### Task 17: Real import smoke test

**Files:** none (manual run + verification)

This is where you exercise the whole pipeline end-to-end against the real xlsx and your remote Supabase.

⚠️ **DESTRUCTIVE** for an empty DB only — if you've already imported, the `--force` flag will create a new batch and the dedup logic will mark most rows as updates with no diffs. Run on a fresh DB.

- [ ] **Step 1: Make sure the xlsx is reachable**

```bash
ls -lh data/22-653-Startup-Investors-Globally.xlsx 2>/dev/null \
  || echo "Not in data/. Move it there or pass an absolute path."
```

If it's at the repo root: `mv "22-653-Startup-Investors-Globally (1).xlsx" data/22-653-Startup-Investors-Globally.xlsx`

- [ ] **Step 2: Verify env vars are loaded by tsx**

`tsx` doesn't auto-load `.env.local` like Next.js does. Use `dotenv-cli`:

```bash
pnpm add -D dotenv-cli
```

Then run via:

```bash
pnpm dotenv -e .env.local -- pnpm import data/22-653-Startup-Investors-Globally.xlsx
```

(Or set vars inline before the command — your call.)

- [ ] **Step 3: Run the import**

Expected output:

```
→ 22-653-Startup-Investors-Globally.xlsx
  batch a1b2c3d4… created
  parsing… 22,653 rows
  upsert 22,653/22,653 (ins 22,653, upd 0, skip 0)
  embed 22,653/22,653 (failed 0)
✓ done in 240s — ins 22653, upd 0, skip 0, embed 22653
```

Total time: ~3-6 minutes (parse ~30s, upsert ~60s, embed ~120-300s depending on Voyage queue).

If embeddings rate-limit, the batch wrapper retries with exponential backoff. Check the console for `[embed] batch X-Y failed permanently` lines (none expected on free tier).

- [ ] **Step 4: Verify in Supabase**

Via dashboard SQL editor:

```sql
select count(*) from investors;
-- expected: 22653

select count(*) from investors where description_emb is not null;
-- expected: ~22300+ (some descriptions are too short, intentionally skipped)

select count(*) from import_batches;
-- expected: 1

select count(*) from investor_changes;
-- expected: 22653 ('created' rows)

select count(*) from investors where lat is not null;
-- expected: ~22500+ (geo coverage is high but not 100%)
```

- [ ] **Step 5: Test re-running is idempotent**

```bash
pnpm dotenv -e .env.local -- pnpm import data/22-653-Startup-Investors-Globally.xlsx
```

Expected: `✗ File ... already imported.` (skips because file_hash matches). No new rows.

- [ ] **Step 6: No commit needed** (no code changes — just data)

---

## Phase E — Import UI (Tasks 18-21)

### Task 18: Server actions for imports

**Files:**
- Create: `app/admin/data/imports/actions.ts`

- [ ] **Step 1: Create `app/admin/data/imports/actions.ts`**

```ts
'use server';

import { adminSupabase } from '@/lib/supabase/admin';

export type ImportBatch = {
  id: string;
  filename: string;
  row_count: number | null;
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  created_at: string;
};

export async function listImportBatches(): Promise<ImportBatch[]> {
  const sb = adminSupabase();
  const { data, error } = await sb
    .from('import_batches')
    .select('id, filename, row_count, inserted_count, updated_count, skipped_count, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as ImportBatch[];
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(data): server action to list import batches"
```

---

### Task 19: API route for upload + SSE progress

**Files:**
- Create: `app/api/import/route.ts`, `app/api/import/[batchId]/progress/route.ts`

- [ ] **Step 1: Install formidable for multipart parsing? No — Next 16 supports it natively via Web Request API. Use that.

Create `app/api/import/route.ts`:

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runImport } from '@/lib/importer/pipeline';

// Hold in-memory streams keyed by a generated job id; consumed by the SSE route.
const jobs = new Map<string, AsyncGenerator<unknown, void, unknown>>();

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'no file' }, { status: 400 });
  }

  // Persist to a temp location so the streaming parser can read it
  const tmpDir = path.join(os.tmpdir(), 'venture-imports');
  await mkdir(tmpDir, { recursive: true });
  const tmpPath = path.join(tmpDir, `${Date.now()}-${file.name}`);
  await writeFile(tmpPath, Buffer.from(await file.arrayBuffer()));

  const jobId = crypto.randomUUID();
  jobs.set(jobId, runImport(tmpPath));

  return NextResponse.json({ jobId });
}

/** @internal — consumed by the SSE route */
export function _getJob(jobId: string) {
  return jobs.get(jobId);
}

/** @internal — clean up after streaming completes */
export function _deleteJob(jobId: string) {
  jobs.delete(jobId);
}
```

(The in-memory `jobs` map is fine for single-instance dev. For prod multi-instance, this would need Redis — defer to Plan 5.)

- [ ] **Step 2: Create `app/api/import/[batchId]/progress/route.ts`**

(The route param is named `batchId` for forward-compat but currently we use the in-memory jobId.)

```ts
import type { NextRequest } from 'next/server';
import { _getJob, _deleteJob } from '../../route';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ batchId: string }> },
) {
  const { batchId } = await params;
  const gen = _getJob(batchId);
  if (!gen) {
    return new Response('not found', { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const evt of gen) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`));
        }
      } catch (err) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: 'error', message: String(err) })}\n\n`),
        );
      } finally {
        _deleteJob(batchId);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(api): import upload route + SSE progress stream"
```

---

### Task 20: Import dropzone + progress UI

**Files:**
- Create: `components/import-dropzone.tsx`, `components/import-progress.tsx`

- [ ] **Step 1: `components/import-progress.tsx`**

```tsx
'use client';

import { useEffect, useState } from 'react';

type Event =
  | { type: 'started'; filename: string; batchId: string }
  | { type: 'parse-progress'; rowsParsed: number }
  | { type: 'upsert-progress'; processed: number; total: number; stats: { inserted: number; updated: number; skipped: number } }
  | { type: 'embed-progress'; done: number; total: number; failed: number }
  | { type: 'finished'; stats: { inserted: number; updated: number; skipped: number }; embedded: number; durationMs: number }
  | { type: 'error'; message: string };

export function ImportProgress({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const es = new EventSource(`/api/import/${jobId}/progress`);
    es.onmessage = (e) => {
      const evt = JSON.parse(e.data) as Event;
      setEvents((prev) => [...prev, evt]);
      if (evt.type === 'finished' || evt.type === 'error') {
        setDone(true);
        es.close();
        onDone();
      }
    };
    es.onerror = () => {
      es.close();
      setDone(true);
      onDone();
    };
    return () => es.close();
  }, [jobId, onDone]);

  const last = events[events.length - 1];
  const parse = events.find((e) => e.type === 'parse-progress') as Extract<Event, { type: 'parse-progress' }> | undefined;
  const upsert = [...events].reverse().find((e) => e.type === 'upsert-progress') as Extract<Event, { type: 'upsert-progress' }> | undefined;
  const embed = [...events].reverse().find((e) => e.type === 'embed-progress') as Extract<Event, { type: 'embed-progress' }> | undefined;
  const finished = events.find((e) => e.type === 'finished') as Extract<Event, { type: 'finished' }> | undefined;
  const error = events.find((e) => e.type === 'error') as Extract<Event, { type: 'error' }> | undefined;

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <ProgressLine label="Parse"  done={parse?.rowsParsed ?? 0}    total={parse?.rowsParsed ?? 0} />
      <ProgressLine label="Upsert" done={upsert?.processed ?? 0}    total={upsert?.total ?? 0}    extra={upsert ? `ins ${upsert.stats.inserted} · upd ${upsert.stats.updated} · skip ${upsert.stats.skipped}` : ''} />
      <ProgressLine label="Embed"  done={embed?.done ?? 0}          total={embed?.total ?? 0}     extra={embed ? `failed ${embed.failed}` : ''} />
      {finished && (
        <p className="text-emerald-600">✓ Terminé en {(finished.durationMs / 1000).toFixed(1)}s · {finished.embedded} embeddings</p>
      )}
      {error && <p className="text-destructive">✗ {error.message}</p>}
    </div>
  );
}

function ProgressLine({ label, done, total, extra }: { label: string; done: number; total: number; extra?: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">
          {done.toLocaleString()}{total > 0 ? ` / ${total.toLocaleString()}` : ''}
          {extra && ` · ${extra}`}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: `components/import-dropzone.tsx`**

```tsx
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ImportProgress } from './import-progress';

export function ImportDropzone({ onFinished }: { onFinished: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!file) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/import', { method: 'POST', body: fd });
    const json = (await res.json()) as { jobId: string };
    setJobId(json.jobId);
    setSubmitting(false);
  }

  return (
    <div className="space-y-4">
      {!jobId && (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm"
          />
          {file && <p className="mt-2 text-xs text-muted-foreground">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
          <Button onClick={submit} disabled={!file || submitting} className="mt-4">
            {submitting ? 'Upload…' : 'Importer'}
          </Button>
        </div>
      )}

      {jobId && <ImportProgress jobId={jobId} onDone={onFinished} />}
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(ui): import dropzone + SSE progress UI"
```

---

### Task 21: Imports page

**Files:**
- Modify: `app/admin/data/page.tsx` (replace the placeholder with an index)
- Create: `app/admin/data/imports/page.tsx`

- [ ] **Step 1: Replace `app/admin/data/page.tsx`**

```tsx
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function DataPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Data</h1>
        <p className="text-muted-foreground">Imports xlsx et maintenance des embeddings.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/admin/data/imports" className="rounded-lg border p-6 transition hover:bg-muted/30">
          <h2 className="font-semibold">Imports xlsx</h2>
          <p className="text-sm text-muted-foreground">Importer une nouvelle base d'investisseurs et voir l'historique des imports.</p>
        </Link>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `app/admin/data/imports/page.tsx`**

```tsx
'use client';

import { useEffect, useState, useTransition } from 'react';
import { ImportDropzone } from '@/components/import-dropzone';
import { listImportBatches, type ImportBatch } from './actions';

export default function ImportsPage() {
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [, startTransition] = useTransition();

  const refresh = () => {
    startTransition(async () => {
      setBatches(await listImportBatches());
    });
  };

  useEffect(refresh, []);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Imports xlsx</h1>
        <p className="text-muted-foreground">
          Drag & drop un fichier .xlsx investisseurs. L'import est idempotent (sha256 du fichier).
        </p>
      </div>

      <ImportDropzone onFinished={refresh} />

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Historique</h2>
        {batches.length === 0 && <p className="text-sm text-muted-foreground">Aucun import pour l'instant.</p>}
        {batches.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="pb-2">Fichier</th>
                <th className="pb-2 text-right">Lignes</th>
                <th className="pb-2 text-right">Insérées</th>
                <th className="pb-2 text-right">Mises à jour</th>
                <th className="pb-2 text-right">Skipped</th>
                <th className="pb-2 text-right">Date</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id} className="border-t">
                  <td className="py-2">{b.filename}</td>
                  <td className="py-2 text-right">{b.row_count?.toLocaleString() ?? '—'}</td>
                  <td className="py-2 text-right text-emerald-600">{b.inserted_count.toLocaleString()}</td>
                  <td className="py-2 text-right text-amber-600">{b.updated_count.toLocaleString()}</td>
                  <td className="py-2 text-right text-muted-foreground">{b.skipped_count.toLocaleString()}</td>
                  <td className="py-2 text-right text-xs text-muted-foreground">{new Date(b.created_at).toLocaleString('fr-FR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(ui): imports page with dropzone + history table"
```

---

## Phase F — Investors browser (Tasks 22-26)

### Task 22: Filter types + server-side filtered query

**Files:**
- Create: `lib/investors/filters.ts`, `lib/investors/query.ts`

- [ ] **Step 1: Create `lib/investors/filters.ts`**

```ts
import { z } from 'zod';

export const InvestorFiltersSchema = z.object({
  countries: z.array(z.string().length(2)).default([]),
  types: z.array(z.string()).default([]),
  stages: z.array(z.string()).default([]),
  industries: z.array(z.string()).default([]),
  geographies: z.array(z.string()).default([]),
  ticketMinEur: z.number().int().nullable().default(null),
  ticketMaxEur: z.number().int().nullable().default(null),
  search: z.string().default(''),
});

export type InvestorFilters = z.infer<typeof InvestorFiltersSchema>;

export function emptyFilters(): InvestorFilters {
  return {
    countries: [],
    types: [],
    stages: [],
    industries: [],
    geographies: [],
    ticketMinEur: null,
    ticketMaxEur: null,
    search: '',
  };
}

/** Encode filters into URLSearchParams (for share/bookmark). */
export function filtersToParams(f: InvestorFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.countries.length) p.set('country', f.countries.join(','));
  if (f.types.length) p.set('type', f.types.join(','));
  if (f.stages.length) p.set('stage', f.stages.join(','));
  if (f.industries.length) p.set('industry', f.industries.join(','));
  if (f.geographies.length) p.set('geo', f.geographies.join(','));
  if (f.ticketMinEur !== null) p.set('tmin', String(f.ticketMinEur));
  if (f.ticketMaxEur !== null) p.set('tmax', String(f.ticketMaxEur));
  if (f.search) p.set('q', f.search);
  return p;
}

export function paramsToFilters(p: URLSearchParams): InvestorFilters {
  return {
    countries: p.get('country')?.split(',').filter(Boolean) ?? [],
    types: p.get('type')?.split(',').filter(Boolean) ?? [],
    stages: p.get('stage')?.split(',').filter(Boolean) ?? [],
    industries: p.get('industry')?.split(',').filter(Boolean) ?? [],
    geographies: p.get('geo')?.split(',').filter(Boolean) ?? [],
    ticketMinEur: p.get('tmin') ? Number(p.get('tmin')) : null,
    ticketMaxEur: p.get('tmax') ? Number(p.get('tmax')) : null,
    search: p.get('q') ?? '',
  };
}
```

- [ ] **Step 2: Create `lib/investors/query.ts`**

```ts
import { adminSupabase } from '@/lib/supabase/admin';
import type { InvestorFilters } from './filters';

export type InvestorListItem = {
  id: string;
  name: string;
  type: string | null;
  city: string | null;
  country: string | null;
  stages: string[];
  industry_focus: string[];
  min_ticket_eur: number | null;
  max_ticket_eur: number | null;
  lat: number | null;
  lng: number | null;
};

const COLUMNS = 'id, name, type, city, country, stages, industry_focus, min_ticket_eur, max_ticket_eur, lat, lng';

export async function listInvestors(
  filters: InvestorFilters,
  opts: { limit?: number; offset?: number } = {},
): Promise<{ rows: InvestorListItem[]; total: number }> {
  const sb = adminSupabase();
  let q = sb.from('investors').select(COLUMNS, { count: 'exact' });

  if (filters.countries.length) q = q.in('country', filters.countries);
  if (filters.types.length) q = q.in('type', filters.types);
  if (filters.stages.length) q = q.overlaps('stages', filters.stages);
  if (filters.industries.length) q = q.overlaps('industry_focus', filters.industries);
  if (filters.geographies.length) q = q.overlaps('geo_focus', filters.geographies);
  if (filters.ticketMinEur !== null) q = q.gte('max_ticket_eur', filters.ticketMinEur);
  if (filters.ticketMaxEur !== null) q = q.lte('min_ticket_eur', filters.ticketMaxEur);
  if (filters.search) q = q.ilike('name', `%${filters.search}%`);

  q = q.order('name').range(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 200) - 1);

  const { data, count, error } = await q;
  if (error) throw error;
  return { rows: (data ?? []) as InvestorListItem[], total: count ?? 0 };
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(investors): typed filters + server-side query helper"
```

---

### Task 23: GeoJSON endpoint for the map

**Files:**
- Create: `app/api/investors/geojson/route.ts`

- [ ] **Step 1: Create the route**

```ts
import { type NextRequest, NextResponse } from 'next/server';
import { listInvestors } from '@/lib/investors/query';
import { paramsToFilters } from '@/lib/investors/filters';

export async function GET(request: NextRequest) {
  const filters = paramsToFilters(request.nextUrl.searchParams);

  // Map needs all matching points; we cap at 25k for memory safety.
  const { rows } = await listInvestors(filters, { limit: 25000 });

  const features = rows
    .filter((r) => r.lat !== null && r.lng !== null)
    .map((r) => ({
      type: 'Feature' as const,
      id: r.id,
      properties: {
        id: r.id,
        name: r.name,
        type: r.type,
        city: r.city,
        country: r.country,
      },
      geometry: { type: 'Point' as const, coordinates: [r.lng!, r.lat!] },
    }));

  return NextResponse.json({ type: 'FeatureCollection', features });
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(api): GeoJSON endpoint for investors map"
```

---

### Task 24: MapLibre map component

**Files:**
- Create: `components/investor-map.tsx`

- [ ] **Step 1: Install MapLibre**

```bash
pnpm add maplibre-gl
```

- [ ] **Step 2: Create `components/investor-map.tsx`**

```tsx
'use client';

import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

type Props = {
  geojsonUrl: string;          // server endpoint that returns FeatureCollection
  onPinClick?: (id: string) => void;
  className?: string;
};

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

export function InvestorMap({ geojsonUrl, onPinClick, className }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: [10, 45],
      zoom: 2,
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    map.on('load', async () => {
      const res = await fetch(geojsonUrl);
      const fc = await res.json();

      map.addSource('investors', {
        type: 'geojson',
        data: fc,
        cluster: true,
        clusterRadius: 50,
        clusterMaxZoom: 12,
      });

      map.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'investors',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#3b82f6',
          'circle-radius': ['step', ['get', 'point_count'], 14, 50, 18, 200, 22, 1000, 28],
          'circle-opacity': 0.85,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 1.5,
        },
      });

      map.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'investors',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': '{point_count_abbreviated}',
          'text-size': 11,
        },
        paint: { 'text-color': '#fff' },
      });

      map.addLayer({
        id: 'unclustered-point',
        type: 'circle',
        source: 'investors',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': '#3b82f6',
          'circle-radius': 5,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 1,
        },
      });

      map.on('click', 'unclustered-point', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const id = (f.properties as { id?: string } | undefined)?.id;
        if (id) onPinClick?.(id);
      });

      map.on('click', 'clusters', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const coords = (f.geometry as { coordinates: [number, number] }).coordinates;
        map.easeTo({ center: coords, zoom: (map.getZoom() ?? 2) + 2 });
      });

      map.on('mouseenter', 'unclustered-point', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'unclustered-point', () => (map.getCanvas().style.cursor = ''));
      map.on('mouseenter', 'clusters', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'clusters', () => (map.getCanvas().style.cursor = ''));
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [geojsonUrl, onPinClick]);

  return <div ref={containerRef} className={className} />;
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(map): MapLibre + OpenFreeMap component with clustering"
```

---

### Task 25: Investor table + filters

**Files:**
- Create: `components/investor-filters.tsx`, `components/investor-table.tsx`

- [ ] **Step 1: Create `components/investor-filters.tsx`**

```tsx
'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { paramsToFilters, filtersToParams, type InvestorFilters } from '@/lib/investors/filters';

const TYPES = ['VC', 'Angel Investor', 'Private Equity', 'Corporate VC', 'Family Office', 'Hedge Fund', 'Private Investment Firm', 'Other'];
const STAGES = ['Pre-Seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D', 'Growth', 'Late Stage', 'Pre-IPO', 'Buyout'];

export function InvestorFiltersBar() {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startTransition] = useTransition();
  const filters = paramsToFilters(sp);

  const set = (next: InvestorFilters) => {
    const params = filtersToParams(next);
    startTransition(() => router.replace(`?${params.toString()}`, { scroll: false }));
  };

  const toggleArray = (current: string[], value: string) =>
    current.includes(value) ? current.filter((x) => x !== value) : [...current, value];

  return (
    <aside className="space-y-6 rounded-lg border bg-card p-4">
      <div className="space-y-2">
        <Label htmlFor="search">Recherche (nom)</Label>
        <Input
          id="search"
          value={filters.search}
          onChange={(e) => set({ ...filters, search: e.target.value })}
          placeholder="Elaia, Partech…"
        />
      </div>

      <FilterGroup
        label="Type"
        options={TYPES}
        selected={filters.types}
        onToggle={(v) => set({ ...filters, types: toggleArray(filters.types, v) })}
      />

      <FilterGroup
        label="Stage"
        options={STAGES}
        selected={filters.stages}
        onToggle={(v) => set({ ...filters, stages: toggleArray(filters.stages, v) })}
      />

      <div className="space-y-2">
        <Label>Pays (ISO2, virgules)</Label>
        <Input
          value={filters.countries.join(',')}
          onChange={(e) => set({ ...filters, countries: e.target.value.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) })}
          placeholder="FR, GB, DE"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="tmin">Min ticket €</Label>
          <Input
            id="tmin"
            type="number"
            value={filters.ticketMinEur ?? ''}
            onChange={(e) => set({ ...filters, ticketMinEur: e.target.value ? Number(e.target.value) : null })}
          />
        </div>
        <div>
          <Label htmlFor="tmax">Max ticket €</Label>
          <Input
            id="tmax"
            type="number"
            value={filters.ticketMaxEur ?? ''}
            onChange={(e) => set({ ...filters, ticketMaxEur: e.target.value ? Number(e.target.value) : null })}
          />
        </div>
      </div>

      <Button variant="outline" className="w-full" onClick={() => router.replace('?', { scroll: false })}>
        Reset
      </Button>
    </aside>
  );
}

function FilterGroup({ label, options, selected, onToggle }: { label: string; options: string[]; selected: string[]; onToggle: (v: string) => void }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-1">
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onToggle(opt)}
            className={`rounded-full border px-2 py-0.5 text-xs ${
              selected.includes(opt) ? 'bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `components/investor-table.tsx`**

```tsx
'use client';

import Link from 'next/link';
import type { InvestorListItem } from '@/lib/investors/query';

export function InvestorTable({ rows }: { rows: InvestorListItem[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/30 text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-3 py-2">Investor</th>
            <th className="px-3 py-2">Type</th>
            <th className="px-3 py-2">City</th>
            <th className="px-3 py-2">Country</th>
            <th className="px-3 py-2">Stages</th>
            <th className="px-3 py-2 text-right">Ticket €</th>
            <th className="px-3 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t hover:bg-muted/20">
              <td className="px-3 py-2 font-medium">{r.name}</td>
              <td className="px-3 py-2 text-muted-foreground">{r.type ?? '—'}</td>
              <td className="px-3 py-2 text-muted-foreground">{r.city ?? '—'}</td>
              <td className="px-3 py-2 text-muted-foreground">{r.country ?? '—'}</td>
              <td className="px-3 py-2 text-xs text-muted-foreground">{r.stages.slice(0, 3).join(', ')}{r.stages.length > 3 ? '…' : ''}</td>
              <td className="px-3 py-2 text-right text-muted-foreground">
                {r.min_ticket_eur ? `${(r.min_ticket_eur / 1000).toFixed(0)}k` : '—'}
                {r.max_ticket_eur ? `–${(r.max_ticket_eur / 1000).toFixed(0)}k` : ''}
              </td>
              <td className="px-3 py-2 text-right">
                <Link href={`/admin/investors/${r.id}`} className="text-xs text-primary hover:underline">
                  Voir →
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(ui): investor filters bar + table"
```

---

### Task 26: Investors browser page (combined)

**Files:**
- Modify: `app/admin/investors/page.tsx` (replace placeholder)

- [ ] **Step 1: Replace `app/admin/investors/page.tsx`**

```tsx
import { InvestorMap } from '@/components/investor-map';
import { InvestorFiltersBar } from '@/components/investor-filters';
import { InvestorTable } from '@/components/investor-table';
import { listInvestors } from '@/lib/investors/query';
import { paramsToFilters } from '@/lib/investors/filters';

export const dynamic = 'force-dynamic';

export default async function InvestorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (Array.isArray(v)) v.forEach((x) => params.append(k, x));
    else if (v) params.set(k, v);
  }
  const filters = paramsToFilters(params);

  const { rows, total } = await listInvestors(filters, { limit: 200 });
  const geojsonUrl = `/api/investors/geojson?${params.toString()}`;

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Investors</h1>
          <p className="text-muted-foreground">{total.toLocaleString()} fonds correspondent aux filtres.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
        <InvestorFiltersBar />
        <div className="space-y-6">
          <div className="h-[400px] overflow-hidden rounded-lg border">
            <InvestorMap geojsonUrl={geojsonUrl} className="h-full w-full" />
          </div>
          <InvestorTable rows={rows} />
          {total > rows.length && (
            <p className="text-center text-xs text-muted-foreground">
              Affichage des 200 premiers résultats sur {total.toLocaleString()}. Affine les filtres pour réduire.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(ui): investors browser page (filters + map + table)"
```

---

## Phase G — Detail + semantic search (Tasks 27-29)

### Task 27: Investor detail page

**Files:**
- Modify: `app/admin/investors/[id]/page.tsx` (currently doesn't exist — create)

- [ ] **Step 1: Create `app/admin/investors/[id]/page.tsx`**

```tsx
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { adminSupabase } from '@/lib/supabase/admin';

type InvestorChange = {
  id: string;
  changed_at: string;
  change_type: 'created' | 'updated';
  diff: Record<string, unknown>;
};

export default async function InvestorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = adminSupabase();

  const { data: investor } = await sb.from('investors').select('*').eq('id', id).maybeSingle();
  if (!investor) notFound();
  const inv = investor as Record<string, unknown>;

  const { data: history } = await sb
    .from('investor_changes')
    .select('id, changed_at, change_type, diff')
    .eq('investor_id', id)
    .order('changed_at', { ascending: false })
    .limit(20);
  const changes = (history ?? []) as InvestorChange[];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/investors" className="text-xs text-muted-foreground hover:text-foreground">
          ← Investors
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{inv.name as string}</h1>
        <p className="text-muted-foreground">
          {(inv.type as string) ?? '—'} · {(inv.city as string) ?? '—'}, {(inv.country as string) ?? '—'}
        </p>
      </div>

      <Section title="Description">
        <p className="text-sm">{(inv.description as string) ?? '—'}</p>
      </Section>

      <div className="grid grid-cols-2 gap-4">
        <Section title="Stages">
          <Chips items={inv.stages as string[]} />
        </Section>
        <Section title="Industries">
          <Chips items={inv.industry_focus as string[]} />
        </Section>
        <Section title="Géo">
          <Chips items={inv.geo_focus as string[]} />
        </Section>
        <Section title="Ticket €">
          <p className="text-sm">
            {fmt(inv.min_ticket_eur as number | null)}–{fmt(inv.max_ticket_eur as number | null)}
          </p>
        </Section>
      </div>

      <Section title="Portfolio">
        <Chips items={inv.portfolio as string[]} />
      </Section>

      <Section title="Contact">
        <ul className="space-y-1 text-sm">
          {inv.website && <li>🌐 <a href={inv.website as string} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{inv.website as string}</a></li>}
          {inv.linkedin && <li>💼 <a href={inv.linkedin as string} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">LinkedIn</a></li>}
          {inv.contact_email && <li>✉️ {inv.contact_email as string}</li>}
          {inv.contact_phone && <li>📞 {inv.contact_phone as string}</li>}
        </ul>
      </Section>

      <Section title={`Historique (${changes.length})`}>
        <ul className="space-y-2 text-xs">
          {changes.map((c) => (
            <li key={c.id} className="flex items-baseline gap-2">
              <span className={c.change_type === 'created' ? 'text-emerald-600' : 'text-amber-600'}>
                {c.change_type}
              </span>
              <span className="text-muted-foreground">{new Date(c.changed_at).toLocaleString('fr-FR')}</span>
              <code className="text-[10px] text-muted-foreground">{Object.keys(c.diff).join(', ').slice(0, 80)}</code>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Chips({ items }: { items: string[] | null | undefined }) {
  if (!items || items.length === 0) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((i) => (
        <span key={i} className="rounded-full bg-muted px-2 py-0.5 text-xs">
          {i}
        </span>
      ))}
    </div>
  );
}

function fmt(n: number | null): string {
  if (n === null) return '—';
  return `${(n / 1000).toFixed(0)}k`;
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(ui): investor detail page with history"
```

---

### Task 28: Semantic search API + page

**Files:**
- Create: `app/api/investors/search/route.ts`, `app/admin/investors/search/page.tsx`

- [ ] **Step 1: Create `app/api/investors/search/route.ts`**

```ts
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminSupabase } from '@/lib/supabase/admin';
import { embedTexts, defaultVoyageClient } from '@/lib/embeddings/voyage';

const Body = z.object({ q: z.string().min(2), limit: z.number().int().positive().max(100).default(50) });

export async function POST(request: NextRequest) {
  const json = await request.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  const { q, limit } = parsed.data;

  // Embed the query (input_type = 'query', not 'document')
  const [vec] = await embedTexts([q], defaultVoyageClient('query'));

  const sb = adminSupabase();
  // pgvector cosine distance (smaller = closer). We use a raw RPC via PostgREST's
  // built-in `select` with a computed similarity column via a SQL function. For
  // simplicity in this MVP we call a custom RPC `match_investors`.
  const { data, error } = await sb.rpc('match_investors', { query_embedding: vec, match_count: limit });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ rows: data });
}
```

- [ ] **Step 2: Add the matching SQL function via a new migration**

Create `supabase/migrations/20260509001100_match_investors_fn.sql`:

```sql
create or replace function public.match_investors(
  query_embedding vector(1024),
  match_count int default 50
)
returns table (
  id uuid,
  name text,
  type text,
  city text,
  country text,
  description text,
  similarity float
)
language sql stable
as $$
  select
    i.id, i.name, i.type, i.city, i.country, i.description,
    1 - (i.description_emb <=> query_embedding) as similarity
  from public.investors i
  where i.description_emb is not null
  order by i.description_emb <=> query_embedding
  limit match_count;
$$;
```

Apply: `supabase db push`

- [ ] **Step 3: Create `app/admin/investors/search/page.tsx`**

```tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

type Match = { id: string; name: string; type: string | null; city: string | null; country: string | null; description: string | null; similarity: number };

export default function SearchPage() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Match[]>([]);
  const [loading, setLoading] = useState(false);

  async function go() {
    if (q.trim().length < 2) return;
    setLoading(true);
    const res = await fetch('/api/investors/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q, limit: 50 }),
    });
    const json = await res.json();
    setRows(json.rows ?? []);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Recherche sémantique</h1>
        <p className="text-muted-foreground">Décris en langage naturel ce que tu cherches.</p>
      </div>

      <div className="flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          placeholder="VC qui investit en climate seed Europe avec ticket 500k-2M€"
          className="flex-1"
        />
        <Button onClick={go} disabled={loading || q.trim().length < 2}>
          {loading ? 'Recherche…' : 'Chercher'}
        </Button>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <Link
            key={r.id}
            href={`/admin/investors/${r.id}`}
            className="block rounded-lg border bg-card p-4 transition hover:bg-muted/30"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="font-semibold">{r.name}</h3>
              <span className="text-xs text-muted-foreground">{(r.similarity * 100).toFixed(1)}%</span>
            </div>
            <p className="text-xs text-muted-foreground">{r.type ?? '—'} · {r.city ?? '—'}, {r.country ?? '—'}</p>
            {r.description && <p className="mt-1 text-sm line-clamp-2">{r.description}</p>}
          </Link>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat(search): NL semantic search via Voyage + pgvector RPC"
```

---

### Task 29: Wire search link in sidebar

**Files:**
- Modify: `components/app-sidebar.tsx` (add Investors > Search submenu? Simpler: leave a top-level link to /admin/investors/search)

Actually the existing sidebar has a single `Investors` entry. Let's keep it simple and add a tab on the investors page itself rather than touching the sidebar. Skip this task unless it comes up.

- [ ] **Step 1: Add tabs to the investors page header**

Modify `app/admin/investors/page.tsx` — at the top of the JSX (just below the H1), add:

```tsx
<nav className="flex gap-2 border-b">
  <Link href="/admin/investors" className="border-b-2 border-primary px-3 py-2 text-sm font-medium">
    Browser
  </Link>
  <Link href="/admin/investors/search" className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
    Recherche sémantique
  </Link>
</nav>
```

(Add the `import Link from 'next/link';` at the top if not already present.)

Do the symmetric change in `app/admin/investors/search/page.tsx` (set the search link as active, browser as muted).

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(ui): tabs between investors browser and semantic search"
```

---

## Phase H — Validation + tag (Tasks 30-31)

### Task 30: Final pass — tests, build, smoke

**Files:** none

- [ ] **Step 1: Tests**

```bash
pnpm test
```
Expected: 43+ tests pass (env, whitelist, voyage, normalize, geo).

- [ ] **Step 2: Lint**

```bash
pnpm check
```
Expected: 0 errors. (Some shadcn/MapLibre files may produce warnings — acceptable.)

- [ ] **Step 3: Build**

```bash
NEXT_PUBLIC_SUPABASE_URL=... \
NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
SUPABASE_SERVICE_ROLE_KEY=... \
ADMIN_EMAIL_WHITELIST=test@example.com \
CLIENT_TOKEN_SECRET=$(openssl rand -hex 32) \
VOYAGE_API_KEY=pa-test \
pnpm build
```
Expected: success, all routes listed including:
```
/admin/data/imports
/admin/investors
/admin/investors/[id]
/admin/investors/search
/api/import
/api/import/[batchId]/progress
/api/investors/geojson
/api/investors/search
```

- [ ] **Step 4: Manual smoke (after Task 17 import is done)**

```bash
pnpm dev
```

In browser:
1. Login → `/admin/data/imports` → see the batch from Task 17 in the history.
2. `/admin/investors` → see the map covered with pins, table with 200 first results, total = 22 653.
3. Apply filters (e.g. `Country = FR`, `Stage = Seed`) → table + map narrow.
4. Click a row → detail page renders with chips, history shows "created".
5. `/admin/investors/search` → query "VC qui investit en HR-tech seed Europe" → top 50 with similarity % displayed.

- [ ] **Step 5: Tag**

```bash
git tag -a plan-2-data-ingestion -m "Plan 2 Data Ingestion complete: pipeline, browser, semantic search"
git tag -l
```

---

### Task 31: Merge to main

**Files:** none

- [ ] **Step 1: Switch to main checkout** (the controller's working dir if not already)

```bash
cd /home/darellchooks/Bureau/venture
```

- [ ] **Step 2: Merge**

```bash
git merge plan-2-data-ingestion --no-ff -m "merge: Plan 2 — Data ingestion

Adds the full data ingestion pipeline (xlsx import via CLI + UI),
geocoding, Voyage AI embeddings, investors browser with MapLibre map,
and natural-language semantic search.

Tasks 1-31 of docs/superpowers/plans/2026-05-09-plan-2-data-ingestion.md.
"
```

- [ ] **Step 3: Verify**

```bash
git log --oneline -10
pnpm install
pnpm test
pnpm check
```

All green = done.

---

## Definition of Done — Plan 2

- [ ] Migration `embedding_dim_1024.sql` applied to remote Supabase.
- [ ] `pnpm import data/22-653-Startup-Investors-Globally.xlsx` ingests all 22 653 rows in <10 min.
- [ ] `select count(*) from investors;` returns 22 653.
- [ ] `select count(*) from investors where description_emb is not null;` returns ≥ 22 000.
- [ ] `select count(*) from investors where lat is not null;` returns ≥ 22 500.
- [ ] `/admin/data/imports` UI loads, shows the batch in history.
- [ ] `/admin/investors` renders with map (visible pins/clusters) + table + filters.
- [ ] Filtering changes URL params, narrows table + map.
- [ ] `/admin/investors/[id]` renders with full data + history.
- [ ] `/admin/investors/search` returns relevant results in <2 s.
- [ ] All 43+ tests pass.
- [ ] Tag `plan-2-data-ingestion` posted on the merge commit.
