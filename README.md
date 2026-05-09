# venture-app

Outil interne de fundraising consulting : matching startup ↔ investisseurs, génération de drafts d'emails personnalisés, portail client read-only.

**Statut** : design phase (voir `docs/superpowers/specs/`).

## Stack
- Next.js (App Router) + Shadcn UI + Hugeicons
- Supabase (Postgres + pgvector + Auth + Storage)
- Anthropic Claude Haiku (drafts) · OpenAI embeddings (sémantique)
- Mapbox GL JS (carte interactive)

## Posture juridique

Outil **strictement interne** au consultant. La donnée investisseurs (extraite de sources tierces sous abonnement) n'est jamais redistribuée, exposée publiquement, ni revendue. Ce qui est facturé au client, c'est le service de conseil — pas la donnée.

## Documentation

- [`docs/superpowers/specs/`](docs/superpowers/specs/) — specs de design
- [`docs/superpowers/plans/`](docs/superpowers/plans/) — plans d'implémentation
