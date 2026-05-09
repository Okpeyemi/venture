# venture-app

Outil interne de fundraising consulting : matching startup ↔ investisseurs, génération de drafts d'emails personnalisés, portail client read-only.

**Statut** : Plan 1 (Foundation) terminé. Plan 2 (Data ingestion) à venir.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript 5
- Tailwind 4 + Shadcn UI + Hugeicons
- Supabase (Postgres + pgvector + Auth + Storage)
- Anthropic Claude Haiku (drafts d'emails) · OpenAI embeddings (recherche sémantique)
- MapLibre GL JS + tuiles OpenFreeMap (carte interactive — pivoté depuis Mapbox au Plan 1 pour éviter l'exigence de carte de paiement)
- Biome (formatter + linter) · Vitest 4 (tests)

## Posture juridique

Outil **strictement interne** au consultant. La donnée investisseurs (extraite de sources tierces sous abonnement) n'est jamais redistribuée, exposée publiquement, ni revendue. Ce qui est facturé au client, c'est le service de conseil — pas la donnée.

## Getting started (dev)

1. Copier le template d'env :
   ```bash
   cp .env.example .env.local
   ```
   Puis remplir les valeurs réelles depuis le dashboard Supabase + générer `CLIENT_TOKEN_SECRET` :
   ```bash
   echo "CLIENT_TOKEN_SECRET=$(openssl rand -hex 32)" >> .env.local
   ```

2. Installer les deps + lancer le dev server :
   ```bash
   pnpm install
   pnpm dev
   # → http://localhost:3000 (ou 3001 si occupé)
   ```

3. Se connecter avec un email autorisé (whitelist `ADMIN_EMAIL_WHITELIST`) — magic link reçu par email.

## Migrations DB

Les migrations vivent dans `supabase/migrations/` et sont appliquées via la CLI Supabase :

```bash
supabase login --token sbp_...                 # une fois (PAT depuis dashboard/account/tokens)
supabase link --project-ref <YOUR_PROJECT_REF> # une fois
supabase db push                               # à chaque nouvelle migration
```

## Tests / lint / build

```bash
pnpm test    # vitest
pnpm check   # biome (format + lint, autofix)
pnpm build   # next build (prod)
```

## Documentation

- [`docs/superpowers/specs/`](docs/superpowers/specs/) — specs de design
- [`docs/superpowers/plans/`](docs/superpowers/plans/) — plans d'implémentation
