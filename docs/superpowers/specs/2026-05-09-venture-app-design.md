# venture-app — Design Spec

**Date** : 2026-05-09
**Auteur** : Maqsoud Tawaliou (avec assistance Claude)
**Statut** : Validé, prêt pour planification d'implémentation
**Version** : 1.0

---

## 1. Contexte & objectifs

### Le problème
Maqsoud lance une activité de **conseil en fundraising** pour startups (positionnement initial : généraliste FR/EU, spécialisable plus tard). L'offre principale au démarrage est un **pack one-shot "Investor Targeting"** (1 500 – 5 000 € selon scope, livré en 7-10 jours) qui fournit au fondateur :

- Une short-list qualifiée de 50-150 investisseurs en 3 tiers
- Une fiche personnalisée par fonds (pourquoi eux, ticket, deals récents, contact)
- Des drafts d'emails personnalisés prêts à envoyer (Tier 1)
- Une stratégie d'approche en 3 pages
- Un appel de débrief

Pour produire ce livrable rapidement avec une marge soutenable (objectif ~170-250 €/h), il a besoin d'un **outil interne** qui :

1. Gère une base de **22 653 investisseurs** (snapshot d'investorlist.com, complétable par d'autres exports xlsx)
2. Filtre + score les fonds pertinents pour une mission donnée
3. Génère des drafts d'emails personnalisés via LLM
4. Livre tout ça dans un **portail client read-only** premium (le client ne télécharge pas un PDF, il navigue dans son interface dédiée)

### Posture juridique
La donnée provient d'**investorlist.com** (free trial + 500 $ de crédits). Les CGU des bases de données investisseurs (Crunchbase, PitchBook, investorlist.com…) interdisent quasi systématiquement la redistribution, la revente, et la création de produits dérivés. La directive européenne 96/9/CE protège également les bases de données par un droit *sui generis*.

**Décision posture** : l'outil est **strictement interne**. Aucune donnée n'est exposée publiquement, jamais. Ce qui est facturé au client est le **service de conseil** (analyse, qualification, stratégie, rédaction), pas la donnée brute. La short-list publiée au client passe par un portail tokenisé non-indexé, conformément à un usage interne du consultant qui exécute une prestation pour son client.

### Objectifs business
- Délivrer la première mission payante dans les **6-8 semaines** (donc MVP en ~3-4 semaines de dev)
- Soutenir **4-8 missions/mois** sur l'outil sans surcharge opérationnelle
- Coût d'infrastructure récurrent **< 10 €/mois** au démarrage

### Non-objectifs (V1)
- ❌ Multi-utilisateur / multi-tenant (mono-consultant)
- ❌ Envoi d'emails depuis l'outil
- ❌ Tracking ouvertures/réponses
- ❌ CRM intégré
- ❌ Re-sync auto depuis investorlist.com (jamais)
- ❌ Marketplace public / leadgen page (jamais)
- ❌ Internationalisation UI (FR seulement pour l'admin ; FR/EN dans les drafts)
- ❌ Mobile native
- ❌ Facturation / Stripe

---

## 2. Décisions de design (résumé)

| Domaine | Choix | Justification |
|---|---|---|
| Posture juridique | Outil interne strict, jamais d'exposition publique | Conformité ToS sources de données + protection bases EU |
| Positionnement consultant | Généraliste FR/EU au MVP, spécialisation prévue en V2 | Valider le service avant de niche |
| Stack front | Next.js (App Router) + Shadcn + Hugeicons | Existante chez l'utilisateur, productive |
| Modèle d'accès | Admin Supabase auth + portail client via token signé | Mono-consultant, livraison premium au client |
| IA | Embeddings sémantiques + drafts via LLM | ROI temps × 4 sur la rédaction, le différenciateur réel |
| Carte | Admin (full base) + client (sa shortlist) | Justifie la valeur perçue côté livrable |
| Backend | Supabase (Postgres + pgvector + Auth + Storage) | Tout-en-un, free tier généreux, MCP déjà disponible |
| Données | Snapshot xlsx idempotent multi-fichier | Pas de re-sync, robuste aux ré-imports |
| Emails | Drafts dans le portail, copy-paste client → Gmail | Évite OAuth/SMTP, deliverability max via boîte du fondateur |
| Carte tech | Mapbox GL JS + GeoNames cities500 | Free tier suffisant, géocodage offline |
| LLM provider | Anthropic Claude Haiku 4.5 | Coût/qualité optimaux pour drafts courts |
| Embeddings provider | OpenAI text-embedding-3-small | Standard, peu cher, bonne qualité |
| Hébergement | Vercel (front) + Supabase (back) | Free tiers compatibles avec le volume cible |

---

## 3. Architecture générale

### Vision en une phrase
Une app Next.js unique qui sert deux interfaces — un **back-office admin** pour le consultant et un **portail client read-only** par mission — au-dessus d'une base Supabase qui stocke les investisseurs, les missions et les short-lists.

### Layout du projet

```
venture-app/
├── app/
│   ├── (admin)/                    # Auth requise (whitelist email)
│   │   ├── dashboard/
│   │   ├── investors/              # Exploration full base + carte
│   │   ├── missions/
│   │   │   ├── new/                # Wizard 3 étapes
│   │   │   └── [id]/
│   │   │       ├── targeting/
│   │   │       ├── shortlist/
│   │   │       ├── emails/
│   │   │       └── publish/
│   │   ├── clients/
│   │   ├── data/                   # Imports xlsx + embeddings
│   │   └── settings/
│   │
│   ├── (client)/                   # Token magic link
│   │   └── m/[token]/
│   │       ├── page.tsx            # Overview
│   │       ├── shortlist/
│   │       ├── map/
│   │       └── emails/
│   │
│   ├── api/
│   │   ├── import/                 # Import xlsx (admin only)
│   │   ├── embed/                  # Re-vectoriser
│   │   ├── match/                  # Matching d'une mission
│   │   ├── draft/                  # Génération email
│   │   └── publish/                # Émission token client
│   │
│   └── (auth)/login                # Magic link Supabase
│
├── lib/
│   ├── supabase/                   # Clients server/browser
│   ├── matching/                   # Algorithme de scoring
│   ├── embeddings/                 # OpenAI wrapper + cache
│   ├── llm/                        # Claude wrapper + prompts versionnés
│   ├── importer/                   # Parseur xlsx + dédup + géocodage
│   └── tokens/                     # JWT signés portail client
│
├── components/
│   ├── ui/                         # Shadcn primitives
│   ├── investor-map/               # Mapbox wrapper
│   ├── match-score-bar/
│   ├── draft-editor/
│   ├── tier-badge/
│   ├── import-progress/
│   └── token-manager/
│
├── scripts/
│   └── import-xlsx.ts              # CLI d'import
│
├── supabase/
│   ├── migrations/
│   └── seed.sql
│
└── docs/superpowers/
    ├── specs/
    └── plans/
```

### Diagramme système

```
┌──────────────┐         ┌─────────────────────┐
│   Toi        │────────▶│  Next.js (admin)    │
│ (consultant) │  magic  │  - Mission wizard    │
│              │  link   │  - Matching UI       │
└──────────────┘         │  - Email drafts      │
                         │  - Carte exploration │
                         └──────────┬───────────┘
                                    │
                                    │ Server Actions / API routes
                                    ▼
                         ┌─────────────────────┐
                         │   Supabase           │
                         │   • Postgres         │
                         │   • pgvector         │
                         │   • Auth (admin)     │
                         │   • Storage (PDFs)   │
                         └──────────┬───────────┘
                                    │
                         ┌──────────┴───────────┐
                         ▼                      ▼
              ┌──────────────────┐   ┌──────────────────┐
              │  OpenAI          │   │  Anthropic       │
              │  embeddings      │   │  Claude Haiku    │
              └──────────────────┘   └──────────────────┘

                         Côté client
                         ┌─────────────────────┐
┌──────────────┐         │ Next.js (client)    │
│ Le fondateur │────────▶│ /m/[signed-token]   │
│              │  URL    │ - Sa shortlist       │
│              │  signée │ - Mini-carte         │
└──────────────┘         │ - Drafts à copier    │
                         └─────────────────────┘
```

### Principes de conception

1. **Server Components par défaut** ; Client Components seulement pour l'interactif (carte, filtres dynamiques, éditeur d'email).
2. **Aucune donnée investisseur jamais dans une route publique non-tokenisée** — tout passe par `(admin)` (auth) ou `(client)/m/[token]` (token signé + scope).
3. **Idempotence partout** — import re-jouable, génération d'embeddings reprise, génération de drafts par investisseur (pas par mission entière) pour pouvoir reprendre en cas d'échec.
4. **Tout l'état métier en DB**, jamais en mémoire serveur.
5. **Une mission = unité atomique** de travail. Tout est scoped par `mission_id`.

---

## 4. Modèle de données

### Tables principales

#### `investors` — la base de référence

```sql
create extension if not exists vector;
create extension if not exists pg_trgm;

create table investors (
  id              uuid primary key default gen_random_uuid(),
  source_id       text,
  name            text not null,
  type            text,                -- 'VC', 'Angel', 'PE', 'Family Office'…
  address         text,
  city            text,
  country         text,                -- ISO2 ('FR', 'US', 'GB'…)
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
  raw             jsonb,               -- ligne xlsx originale
  description_emb vector(1536),        -- OpenAI text-embedding-3-small
  lat             numeric,
  lng             numeric,
  imported_from   uuid references import_batches(id),
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

create unique index investors_dedup_idx on investors (lower(name), country);
create index investors_country_idx on investors (country);
create index investors_type_idx on investors (type);
create index investors_stages_idx on investors using gin (stages);
create index investors_industry_idx on investors using gin (industry_focus);
create index investors_geo_idx on investors using gin (geo_focus);
create index investors_emb_idx on investors using ivfflat (description_emb vector_cosine_ops) with (lists = 100);
```

#### `import_batches` — traçabilité

```sql
create table import_batches (
  id              uuid primary key default gen_random_uuid(),
  filename        text not null,
  file_hash       text not null unique,  -- sha256 → empêche ré-import
  row_count       int,
  inserted_count  int default 0,
  updated_count   int default 0,
  skipped_count   int default 0,
  created_at      timestamptz default now()
);
```

#### `investor_changes` — historique

```sql
create table investor_changes (
  id            uuid primary key default gen_random_uuid(),
  investor_id   uuid not null references investors(id) on delete cascade,
  batch_id      uuid not null references import_batches(id),
  changed_at    timestamptz default now(),
  change_type   text not null check (change_type in ('created', 'updated')),
  diff          jsonb not null,         -- { field: { from, to } } pour 'updated'
  prev_snapshot jsonb                   -- état complet avant update
);

create index investor_changes_investor_idx on investor_changes (investor_id, changed_at desc);
create index investor_changes_batch_idx on investor_changes (batch_id);
```

#### `clients` — fondateurs

```sql
create table clients (
  id               uuid primary key default gen_random_uuid(),
  founder_name     text not null,
  startup_name     text not null,
  startup_website  text,
  contact_email    text,
  notes            text,
  created_at       timestamptz default now()
);
```

#### `missions` — un mandat de fundraising

```sql
create table missions (
  id                  uuid primary key default gen_random_uuid(),
  client_id           uuid not null references clients(id) on delete cascade,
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
  status              text default 'draft',  -- draft|targeting|shortlisted|published|archived
  pitch_embedding     vector(1536),
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);
```

#### `mission_targets` — la short-list (table centrale)

```sql
create table mission_targets (
  id                 uuid primary key default gen_random_uuid(),
  mission_id         uuid not null references missions(id) on delete cascade,
  investor_id        uuid not null references investors(id) on delete cascade,
  tier               int check (tier in (1,2,3)),
  tier_override      int check (tier_override in (1,2,3)),
  score              numeric(5,2),
  score_breakdown    jsonb,
  consultant_angle   text,
  status             text default 'pending', -- pending|contacted|replied|meeting|pass|won
  client_notes       text,                   -- éditable par le client
  consultant_notes   text,                   -- privé
  created_at         timestamptz default now(),
  updated_at         timestamptz default now(),
  unique (mission_id, investor_id)
);
```

#### `email_drafts`

```sql
create table email_drafts (
  id                 uuid primary key default gen_random_uuid(),
  mission_target_id  uuid not null references mission_targets(id) on delete cascade,
  subject            text,                  -- version IA originale
  body               text,
  model              text,
  prompt_version     text,
  generated_at       timestamptz default now(),
  final_subject      text,                  -- version éditée (ce que voit le client)
  final_body         text,
  edited_at          timestamptz,
  is_final           boolean default false  -- gate de publication
);
```

#### `client_tokens`

```sql
create table client_tokens (
  id                 uuid primary key default gen_random_uuid(),
  mission_id         uuid not null references missions(id) on delete cascade,
  token_hash         text not null unique,  -- sha256(token)
  expires_at         timestamptz not null,
  last_accessed_at   timestamptz,
  access_count       int default 0,
  revoked_at         timestamptz,
  created_at         timestamptz default now()
);
```

### RLS

```sql
-- Toutes tables : RLS activée.
alter table investors enable row level security;
alter table missions enable row level security;
-- ... etc.

-- Pour le consultant :
create policy "consultant full access" on investors
  for all using (auth.email() = current_setting('app.admin_email'));
-- (pareil sur toutes les tables métier)

-- Pour le portail client :
-- Le serveur Next.js utilise SERVICE_ROLE_KEY (bypass RLS),
-- valide le token, et lit STRICTEMENT scoped par mission_id avec
-- whitelist de colonnes. Le client n'a JAMAIS la service key.
```

### Volumes & performance

- 22k investors × vector(1536) ≈ **140 MB** (free tier Supabase 500 MB)
- IVFFlat avec 100 lists → recherche sémantique top-50 en **5-15 ms**
- Filtres GIN sur arrays → **<1 ms** pour ANY queries
- Pgvector cosine sur 22k descriptions ≈ **<50 ms** sans index, négligeable avec IVFFlat

---

## 5. Pipeline d'import

### Modes d'usage

```bash
# CLI
pnpm import data/22-653-Startup-Investors-Globally.xlsx
pnpm import data/Climate-VCs-Europe.xlsx       # idempotent, merge
pnpm import data/*.xlsx
pnpm import --embed-only                        # re-vectoriser uniquement
```

UI : page `/admin/data/imports` avec drag-and-drop, progrès SSE, historique des batches, bouton "re-run embeddings".

### Étapes

1. **Hash check** : `sha256(fichier)` vs `import_batches.file_hash`. Skip si déjà importé (sauf `--force`).
2. **Parse xlsx** : `exceljs` streaming, `InvestorRow` validé via Zod.
3. **Normalisation** :
   - Country : nom long → ISO2 (mapping bundle)
   - Tickets : USD → EUR (taux figé en config)
   - Arrays : split sur `,` + trim
   - Trim partout, `''` → `null`
4. **Géocodage** : lookup `lib/importer/geo/cities500.csv` (GeoNames) → `(lat, lng)`. Fallback : centroïde pays (~250 entrées).
5. **Upsert batch 500** : ON CONFLICT par `(lower(name), country)`, merge non-null + union arrays, écriture diff dans `investor_changes`.
6. **Embeddings async** : pour `description_emb is null`, batch 100 → OpenAI, save row par row (resumable). Cap retry 3x exp backoff.
7. **Rapport final** : insert/update/skip counts + durée + embedding success rate.

### Robustesse

| Risque | Mitigation |
|---|---|
| Réimport accidentel | `file_hash` unique, skip + override `--force` |
| Plantage en cours | Étape 5 transactionnelle par batch ; étape 6 reprend là où arrêtée |
| Description vide | Skip embedding (`length(description) > 30`) |
| Champ inattendu | `raw` jsonb préserve la ligne brute |
| Devises mixtes | Champ `currency` config, default USD pour investorlist.com |
| Doublons cross-fichiers | Dédup `(lower(name), country)` + union arrays |

---

## 6. Moteur de matching

### Algorithme — score 0-100

```
Score(investor, mission) = somme des 5 composantes :

  Stage match                    : 25 pts (binaire)
  Industry match                 : 25 pts (proportionnel à intersection)
  Geographical fit               : 15 pts (binaire avec superset)
  Ticket size fit                : 20 pts (4 paliers : inclus/chevauchement/proche/non)
  Semantic pitch ↔ description   : 15 pts (cosine clampé)
```

### Tiering (configurable par mission)

```
Tier 1  : score ≥ 75
Tier 2  : 60 ≤ score < 75
Tier 3  : 45 ≤ score < 60
Hors    : score < 45
```

### Override manuel

`mission_targets.tier_override` (nullable, prioritaire à l'affichage via `COALESCE(tier_override, tier)`).

### Flow UI `/admin/missions/[id]/targeting`

1. **Filtres durs** (préfiltrage SQL) : stage, industries, geos, ticket, types
2. **Préfiltrage** retourne 150-800 candidats
3. **Embedding du pitch** (~150ms, 1 appel OpenAI/mission)
4. **Calcul du score** sur les candidats (pur SQL, <200ms)
5. **Tableau résultats** avec checkboxes, tier badges, expand pour breakdown + édition `consultant_angle`
6. **Save shortlist** → upsert `mission_targets`

### Performance

Total round-trip < 500 ms pour 800 candidats. L'utilisateur itère en temps réel.

---

## 7. Génération drafts d'emails

### Modèle

**Anthropic Claude Haiku 4.5** (`claude-haiku-4-5-20251001`).

### Prompt versionné

```
SYSTEM:
Tu es un consultant fundraising senior FR/EN qui rédige des emails
de prise de contact entre fondateurs et investisseurs. Tu écris à
la place du fondateur, en première personne, avec son ton.

Règles strictes :
- NE JAMAIS inventer un fait sur l'investisseur. Si recentDeals est
  vide, ouvre par la valeur ajoutée de la startup.
- 120-180 mots maximum pour le corps.
- Subject : 5-9 mots, accrocheur, mentionne secteur ou chiffre clé.
- Pas de superlatifs marketing.
- Une seule demande : un meeting de 20 minutes.
- Ton {tone} (warm|formal|concise) mais respectueux et direct.
- Langue : {language} (fr|en).

Réponds en JSON strict : { "subject": "...", "body": "..." }

USER:
[DraftContext en YAML]
```

### Inputs (`DraftContext`)

```typescript
type DraftContext = {
  // Mission
  founderName: string;
  startupName: string;
  oneLiner: string;
  pitch: string;
  raiseAmountEur: number;
  raiseStage: string;
  traction: { arr_eur?, growth_pct?, customers?, headline? };
  language: 'fr' | 'en';
  tone: 'formal' | 'warm' | 'concise';

  // Investor
  investorName: string;
  investorType: string;
  partnerToContact?: string;
  investorDescription: string;
  recentDeals?: string;
  industryFocus: string[];
  stages: string[];
};
```

### Flow

1. UI sélectionne tier(s) à générer (par défaut Tier 1)
2. Server Action `/api/draft` : pour chaque target, parallèle 8x, retry 2x sur erreur réseau
3. Insert/update dans `email_drafts`
4. SSE stream le progrès vers l'UI

### Editor

Split view : liste des targets (gauche) / éditeur (droite) avec onglets Auto / Edited / Diff. Édition sauvée dans `final_*`. "Mark as final" = `is_final = true` → visible côté client portal.

### Garde-fous

| Risque | Mitigation |
|---|---|
| Hallucination d'un deal | Validation post-gen : si body contient pattern "investi dans" sans `recentDeals` → flag warning |
| Drafts identiques | Le `pitch` est dans le prompt → drafts différents par mission |
| Mauvaise langue | Detection post-gen via mots fréquents → flag |
| Dépassement coût | `daily_llm_spend` cap (5 €/jour défaut), bloque si dépassé |
| Régression qualité | `prompt_version` stocké, A/B possible |

### Coûts

- Haiku 4.5 : ~1 $ / MTok in, ~5 $ / MTok out
- Par draft : ~1 500 tok in + 250 tok out → **~0,003 €**
- Mission 80 fonds : **~25 c€**

---

## 8. Interface admin

### Page tree

```
/login                              Magic link Supabase (whitelist email)

/admin/
├── dashboard                       Vue d'ensemble missions + alertes
│
├── clients/
│   ├── index, new, [id]
│
├── missions/
│   ├── index                       Liste filtrable
│   ├── new                         Wizard 3 étapes (client → pitch → critères)
│   └── [id]/
│       ├── (overview)
│       ├── targeting               UI matching (Section 6)
│       ├── shortlist               Tier 1/2/3 + override + édition angle
│       ├── emails                  Editor drafts (Section 7)
│       └── publish                 Génère/révoque token + preview portail
│
├── investors/
│   ├── index                       Carte + tableau filtré
│   ├── [id]                        Fiche + history (investor_changes)
│   └── search                      NL semantic search
│
├── data/
│   ├── imports                     UI drag-drop xlsx + historique batches
│   └── embeddings                  Re-vectoriser
│
└── settings/                       LLM model, coût caps, devise, taux
```

### Composants Shadcn principaux

`<DataTable>` (TanStack), `<Combobox>` multi-select, `<Slider>`, `<Stepper>` custom, `<Form>` (react-hook-form + Zod), Dialog, Toast.

### Composants custom

1. `<InvestorMap>` — Mapbox wrapper
2. `<MatchScoreBar>` — visualise les 5 composantes
3. `<DraftEditor>` — split AI vs final + diff
4. `<TierBadge>` — 🔥/🟡/🟢 + état
5. `<ImportProgress>` — SSE multi-étapes
6. `<TokenManager>` — gen/révoque tokens, copy URL

### Wizard "Nouvelle mission"

Étape 1 : Client (existant ou nouveau)
Étape 2 : Pitch + traction
Étape 3 : Critères de cible (stage, ticket, industries, geos, types)
→ Création mission, embedding pitch async, redirect targeting avec filtres pré-remplis.

---

## 9. Portail client

### Accès

```
https://venture-app.com/m/c4e9_kF8w-7QmZ...
```

- Token JWT HMAC-SHA256, payload `{ mid, exp, jti }`, durée 30j default
- Stocké hashé en DB (`token_hash`)
- Validation Edge middleware : décode → check `expires_at` & `revoked_at` → increment `last_accessed_at` & `access_count`
- Pas de session, pas de cookie, pas de login
- Révocable 1-clic depuis admin

### Pages

```
/m/[token]/
├── (overview)          Résumé mission, stats short-list, plan d'attaque, 
│                       priorités du kickoff call
├── shortlist           Tier 1/2/3 filtrable, statut éditable, notes
│   └── [investor_id]   Fiche read-only (sans email/phone des partners)
├── map                 Mini-carte des ~80 fonds (couleurs par tier)
├── emails              Drafts personnalisés à copier
└── help
```

### Permissions client

**Peut** : filtrer, modifier `status`, ajouter `client_notes`, ouvrir fiches, copier emails.

**Ne voit pas** : `score`, `score_breakdown`, `consultant_notes`, `tier_override`, `raw`, emails/phones des partners (anti-fuite + force le passage par le draft préparé).

### Style

- Palette neutre + 3 couleurs tier (rouge / orange / vert) — codes critiques
- Typo Inter ou Geist, body 16-18px
- Mobile-first
- Branding discret en footer ("préparé par {Toi · cabinet}")

### Sécurité portail

- Headers : `X-Robots-Tag: noindex, nofollow` sur `/m/*`
- Liens externes : `rel="noopener noreferrer"`
- Rate limit Upstash : 60 req/min/token
- Erreurs sobres (pas de stack trace, pas d'info sur autres tokens)

---

## 10. Carte interactive

### Géocodage offline

```sql
alter table investors add column lat numeric, add column lng numeric;
```

**Stratégie** :
1. Lookup `cities500.csv` (GeoNames, ~200k entries, ~10MB bundle), hashmap mémoire à l'import.
2. Fallback centroïde pays (~250 entrées en dur).
3. Pas de Mapbox Geocoding API.

### Carte admin `/admin/investors`

- Filtres synchronisés tableau ⇄ carte
- Clustering Mapbox built-in (radius 50px, max zoom 12)
- Couleurs par `type` (VC bleu, Angel vert, PE violet, FO orange…)
- Click cluster → zoom ; click pin → popup
- Hover ligne tableau → flash pin ; sélection lasso → filter tableau
- État filtres dans URL

### Carte client `/m/[token]/map`

- ~80 pins seulement, pas de clustering
- Couleurs par **tier** (🔥/🟡/🟢)
- Toggle tiers
- Click pin → popup + lien fiche
- Sous carte : répartition géographique

### Composant

```tsx
type InvestorMapProps = {
  investors: Array<{
    id, name, lat, lng,
    type?, tier?, status?,
  }>;
  mode: 'admin' | 'client';
  onPinClick?: (id) => void;
  selectedIds?: Set<string>;
};
```

Internalement : `react-map-gl` + GeoJSON source + `circle` + `symbol` layers.

### Style cartographique

`mapbox://styles/mapbox/light-v11`. Token Mapbox public restreint au domaine.

### Performance

22k pins ≈ 80 ms initial load, 60fps en pan/zoom. Filter SQL → re-render ~30 ms.

### Coûts

Free tier 50k loads/mois → 0 € en pratique.

---

## 11. Auth & sécurité

### Admin

- Supabase Auth magic link
- Whitelist email en config (`ADMIN_EMAIL_WHITELIST`)
- Session cookies httpOnly, sameSite=lax, refresh 7j
- Pas de mdp, pas de 2FA (mailbox = 2FA de fait, single-user)

### Client portail

- Token JWT HMAC-SHA256 (`CLIENT_TOKEN_SECRET`, 32+ bytes random)
- Stocké hashé (`sha256(token)`)
- Validation Edge middleware
- Token = auth (présent dans URL)
- Default expiration 30j, configurable

### Variables d'environnement

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=         # backend only
ADMIN_EMAIL_WHITELIST=
CLIENT_TOKEN_SECRET=
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
NEXT_PUBLIC_MAPBOX_TOKEN=
DAILY_LLM_SPEND_CAP_EUR=5
DEFAULT_CLIENT_TOKEN_TTL_DAYS=30
```

Stockés Vercel env + `.env.local` (gitignored). Rotation manuelle 6 mois.

### Headers & CSP

```
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

CSP stricte (Next.js middleware) :
```
default-src 'self';
script-src 'self' 'nonce-…' https://api.mapbox.com;
img-src 'self' data: https://api.mapbox.com;
connect-src 'self' https://*.supabase.co https://api.mapbox.com 
            https://api.openai.com https://api.anthropic.com;
style-src 'self' 'unsafe-inline';
```

Sur `/m/*` : `X-Robots-Tag: noindex, nofollow`.

### Rate limiting

Upstash Redis (free 10k req/jour) :
- `/m/[token]/*` : 60 req/min/token
- `/api/draft` : 20 req/min/admin
- `/api/import` : 1 req/min

429 + `Retry-After`.

---

## 12. Coûts mensuels

### Usage typique (4-8 missions/mois)

| Poste | Coût |
|---|---|
| Vercel Hobby | 0 € |
| Supabase Free tier | 0 € |
| Mapbox free tier | 0 € |
| OpenAI embeddings | ~0,10 € |
| Claude Haiku drafts | ~2-5 € |
| Domaine + DNS | ~1 € |
| Upstash Redis free | 0 € |
| **TOTAL** | **3-7 €/mois** |

### À l'échelle (20+ missions/mois ou multi-user)

- Vercel Pro : 20 $
- Supabase Pro : 25 $
- Mapbox dépassé : 0,60 $/1000 loads
- **~70-100 €/mois pour 30+ missions**, marge >99 %

---

## 13. Backups & recovery

- Supabase : backups auto quotidiens (rétention 7j sur free tier)
- Export hebdomadaire `pg_dump` → bucket Supabase Storage `backups/`, conservé 90j
- Xlsx source disponible en local → re-import possible

---

## 14. Registre des risques

| # | Risque | Impact | Probabilité | Mitigation |
|---|---|---|---|---|
| R1 | Investorlist.com coupe l'accès | Plus de re-téléchargement | Faible | Maxer download avant fin trial, snapshot complet local |
| R2 | Mise en demeure investorlist | Retrait service, coût juridique | Très faible | Posture interne documentée, purge < 1h possible |
| R3 | Plainte RGPD investisseur | Sanction CNIL | Faible | Procédure opt-out, suppression sur demande, pas d'envoi automatisé sans consentement |
| R4 | Token client fuité | Concurrent voit shortlist | Faible | Révocation 1-clic, logs, expiration courte |
| R5 | Fuite SUPABASE_SERVICE_ROLE_KEY | Compromission DB | Très faible | Vercel env, jamais commit, rotation 6 mois |
| R6 | Hallucination LLM (deal inventé) | Perte crédibilité client devant VC | Moyenne sans review | Review obligatoire Tier 1, détection auto patterns |
| R7 | Quota OpenAI/Anthropic épuisé | Génération bloquée | Faible | Cap journalier 5 €, alerting 80 % |
| R8 | Vercel Hobby dépassé | Service down 24h | Très faible | Monitoring uptime, upgrade Pro 20 $ |
| R9 | Supabase free tier dépassé | DB read-only | Faible | Surveillance, upgrade Pro 25 $ |

---

## 15. Hors-scope explicite (V1)

- ❌ Multi-utilisateur / multi-tenant → V2
- ❌ Envoi emails depuis l'outil (OAuth Gmail / Resend SMTP) → V2
- ❌ Tracking ouvertures/réponses → V2
- ❌ CRM intégré (suivi conversations, calendrier meetings) → V3
- ❌ Re-sync auto investorlist.com → jamais (juridique)
- ❌ Marketplace public / leadgen page → jamais (juridique)
- ❌ Mobile native app → web responsive suffit
- ❌ Notifications push → emails service Supabase suffisent
- ❌ i18n UI admin → FR seulement (drafts FR/EN inclus)
- ❌ Audit log complet actions admin → seulement `investor_changes`
- ❌ Facturation / Stripe → pas un SaaS multi-clients
- ❌ Workflow d'approbation (review 2e consultant) → mono-user
- ❌ Dataroom hosting client → reste sur Notion/GDrive du fondateur
- ❌ Intégration LinkedIn warm intros → manuel V1, V2 si demande forte

---

## 16. Métriques de succès du MVP

À 4 semaines après mise en prod :

- [ ] Une mission complète bouclée (de la création au publish)
- [ ] Temps d'exécution mission < 12h de travail réel
- [ ] Zero perte de données (backup vérifié + restore test)
- [ ] Coût mensuel < 10 €
- [ ] Aucune incidence juridique
- [ ] Le premier client est satisfait (≥ 8/10) du livrable portail

---

## 17. Glossaire

- **Mission** : un mandat de conseil fundraising pour un client donné. Unité atomique de travail.
- **Tier 1/2/3** : niveaux de priorité d'un investisseur dans la shortlist d'une mission (basé sur score, override possible).
- **Draft** : email personnalisé généré par LLM, à éditer puis publier au client.
- **Mission target** : ligne de jonction `(mission, investor)` avec tier, score, statut, notes.
- **Pack one-shot** : offre commerciale principale au démarrage : livraison short-list + drafts + stratégie + débrief en 7-10 jours pour 1.5-5k€.
- **Token magic link** : URL signée qui donne accès au portail client d'une mission spécifique sans login.
