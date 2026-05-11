# Plan 3 — Missions & Matching — Design Spec

**Date :** 2026-05-11
**Auteur :** Maqsoud Tawaliou (avec assistance Claude)
**Statut :** Validé, prêt pour planification d'implémentation
**Version :** 1.0
**Spec parent :** `docs/superpowers/specs/2026-05-09-venture-app-design.md` (sections 4, 6, 8)

---

## 1. Contexte

Plan 1 a livré l'app shell + auth + schema (8 tables incluant `clients`, `missions`, `mission_targets`).
Plan 2 a livré l'ingestion : 21 418 investisseurs en base avec embeddings Voyage `voyage-3` (1024 dims) + géocodage 100 %, plus la page `/admin/investors` (browser + carte + recherche sémantique).

Plan 3 implémente le **cœur métier de l'outil** : transformer un brief de mission de fundraising en short-list classée par tier, prête à être éditée par le consultant. Pas de drafts emails, pas de portail client (Plan 4).

---

## 2. Objectifs

- Permettre la création et l'édition d'un client + d'une mission (formulaire unique, pas de wizard).
- Calculer un embedding du `pitch` de la mission via Voyage AI (`input_type='document'`).
- Filtrer + scorer les 21 418 investisseurs sur 5 composantes pondérées (stage 25, industry 25, geo 15, ticket 20, sémantique 15).
- Afficher la liste des candidats triée par score, avec sélection multi par checkbox + sauvegarde explicite en `mission_targets`.
- Permettre la curation finale de la shortlist : override de tier, écriture d'un `consultant_angle` (~150-300 mots, base des drafts du Plan 4), notes privées.

## 3. Non-objectifs (Plan 3)

- ❌ Génération de drafts d'emails LLM (Plan 4)
- ❌ Portail client tokenisé `/m/[token]` (Plan 4)
- ❌ Tracking du workflow `mission_targets.status` (`contacted` / `replied` / etc.) — reste à `pending` partout, géré en Plan 4
- ❌ Wizard 3 étapes (un seul formulaire suffit au MVP, le wizard est cosmétique)
- ❌ Auto-transition de `missions.status` (toutes les transitions sont manuelles via dropdown)
- ❌ Bulk operations sur la shortlist (suppression multi, ré-attribution de tier en masse)
- ❌ Comparateur multi-missions
- ❌ Re-run automatique du matching sur changement d'investor (la base est immutable hors imports)

---

## 4. Décisions de design

| Domaine | Choix | Justification |
|---|---|---|
| **Approche matching** | Hybride : pré-filtrage SQL (filtres durs) + re-rank vectoriel cosine | Filtres seuls trop binaires ; vector seul ignore les contraintes business (stage, ticket) |
| **Exécution UI** | Live, server-rendered via `searchParams` | Cohérent avec `/admin/investors` ; pas de state client à gérer ; round-trip < 500 ms |
| **Persistance shortlist** | Selection model : checkboxes + bouton "Save shortlist" | Le consultant veut tester plusieurs combinaisons avant de figer ; auto-top-N pollue la DB, add-as-you-go alourdit l'UX |
| **Embedding du pitch** | App-level, calculé à la création + recalculé sur édition de `pitch` | Évite trigger DB ; isole l'appel Voyage dans une server action idempotente |
| **Statut mission** | Transitions manuelles via dropdown | MVP ; auto-transitions ajoutent de la complexité sans valeur immédiate |
| **Mission form** | Single page, pas de wizard | Wizard 3 étapes = ergonomie marginale ; un long form RHF + Zod est plus facile à maintenir |
| **Géo matching** | Intersection (`geo_focus && target_geographies`) | Plus permissif et réaliste : un fonds "Europe" matche une mission "FR" |
| **Industry matching** | Proportionnel à la couverture des industries cibles | `25 × |intersection| / |target_industries|` — récompense les fonds qui couvrent toutes les verticales visées |
| **Pré-filtrage 0 résultats** | Warning + suggestion d'élargissement, pas de blocage | Le consultant peut basculer en mode `ignore_filters=1` pour explorer hors des contraintes |
| **`mission_targets.status`** | Reste à `pending` (default DB) | Workflow géré en Plan 4 avec les drafts |

---

## 5. Modèle de données

**Aucune modification de schéma**, tout est en place depuis Plan 1 :

- `clients` (id, founder_name, startup_name, startup_website, contact_email, notes)
- `missions` (id, client_id, title, pitch, one_liner, raise_amount_eur, raise_stage, target_industries[], target_geographies[], target_min_ticket, target_max_ticket, traction jsonb, status enum, **pitch_embedding vector(1024)** — colonne déjà présente, dim ajustée par migration `20260509001000`)
- `mission_targets` (mission_id, investor_id, tier, tier_override, score, **score_breakdown jsonb**, consultant_angle, status default 'pending', client_notes, consultant_notes, unique(mission_id, investor_id))

### Nouvelle migration requise

Une seule : la fonction RPC `match_mission_candidates` (Postgres `language plpgsql`) qui combine pré-filtrage + cosine + scoring SQL et retourne `(investor_id, total_score, stage_score, industry_score, geo_score, ticket_score, semantic_score)`. Cela évite de transférer 800 vecteurs × 1024 dims sur le réseau et garde la logique au plus près de la donnée.

### Format `score_breakdown` (jsonb)

```json
{
  "stage": 25,
  "industry": 18,
  "geo": 15,
  "ticket": 20,
  "semantic": 12,
  "total": 90
}
```

### Format `traction` (jsonb)

Convention texte libre, structure indicative (le consultant peut y mettre n'importe quoi en texte) :

```json
{
  "arr_eur": 250000,
  "growth_pct": 15,
  "customers": 32,
  "headline": "B2B SaaS RH, 32 clients dont Doctolib, +15%/mois"
}
```

---

## 6. Algorithme de matching

### Pré-filtrage SQL (dans la RPC)

```sql
where i.description_emb is not null
  and (m.raise_stage is null or m.raise_stage = any(i.stages))
  and (cardinality(m.target_industries) = 0
       or i.industry_focus && m.target_industries)
  and (cardinality(m.target_geographies) = 0
       or i.geo_focus && m.target_geographies)
  and (m.target_max_ticket is null
       or i.min_ticket_eur is null
       or i.min_ticket_eur <= m.target_max_ticket)
  and (m.target_min_ticket is null
       or i.max_ticket_eur is null
       or i.max_ticket_eur >= m.target_min_ticket)
```

Override possible côté UI via toggle `ignore_filters=1` qui désactive tout sauf `description_emb is not null`. Cap dur côté RPC : `p_limit ≤ 1000`.

### Scoring 5 composantes (sur 100)

| Composante | Poids | Calcul |
|---|---|---|
| **Stage** | 25 | `mission.raise_stage = any(i.stages)` → 25, sinon 0. Si `mission.raise_stage is null` → neutre (12,5) |
| **Industry** | 25 | `25 × |i.industry_focus ∩ mission.target_industries| / cardinality(mission.target_industries)`, clamp 0-25. Si `target_industries` vide → neutre (12,5) |
| **Geo** | 15 | `i.geo_focus && mission.target_geographies` → 15, sinon 0. Si `target_geographies` vide → neutre (7,5) |
| **Ticket** | 20 | 4 paliers (cf. ci-dessous) |
| **Semantic** | 15 | `15 × greatest(0, 1 - (i.description_emb <=> mission.pitch_embedding))` |

**Convention "neutre"** : quand un critère de mission est non spécifié, on attribue la moitié du poids (au lieu de 0 ou max). Évite de pénaliser ou favoriser injustement, et préserve la séparation entre missions cadrées et missions exploratoires.

### Paliers ticket

```
inclusion totale : i.min ≥ mission.min ET i.max ≤ mission.max  → 20
chevauchement   : i.range ∩ mission.range ≠ ∅                  → 15
proche          : écart < 50 % de la borne la plus proche       → 10
hors            : sinon                                          → 0
```

Si la mission n'a ni `target_min_ticket` ni `target_max_ticket` : composante neutre à 10. Si une seule des deux bornes est définie, palier "chevauchement" si l'investor la couvre, "proche" sinon.

### Tiering

- **Tier 1** : score ≥ 75
- **Tier 2** : 60 ≤ score < 75
- **Tier 3** : 45 ≤ score < 60
- **Hors** : score < 45 (affichés grisés en bas de la table targeting, pas pré-sélectionnés)

### Override manuel

`mission_targets.tier_override` (nullable, prioritaire à l'affichage via `coalesce(tier_override, tier)`).

### Performance attendue

Pour 21 418 investors avec `pitch_embedding` non-null sur la mission :
- Pré-filtrage GIN sur `industry_focus`, `geo_focus`, `stages` : < 50 ms
- Cosine via IVFFlat (déjà créé) sur ~800 candidats post-filtres : < 100 ms
- Scoring SQL inline : négligeable
- **Total cible : < 300 ms** sur le free tier Supabase

---

## 7. Structure UI

### Pages

```
/admin/clients/
├── page.tsx              List + bouton "Nouveau"
├── new/page.tsx          Form (founder_name, startup_name, website, email, notes)
└── [id]/page.tsx         Form édition + liste missions liées

/admin/missions/
├── page.tsx              List filtrable par status, colonne client + raise_stage
├── new/page.tsx          Form unique (client combobox + inline-create, pitch, criteria)
└── [id]/
    ├── page.tsx          Overview : résumé + stats shortlist + dropdown status
    ├── edit/page.tsx     Form édition (re-embed pitch si modifié)
    ├── targeting/page.tsx     Live matching, server-rendered via searchParams
    └── shortlist/page.tsx     Curation finale (tier override, consultant_angle)
```

### Composants nouveaux

```
components/
├── client-combobox.tsx         Combobox shadcn + inline-create
├── mission-form.tsx            Form unique (RHF + Zod), réutilisé new/edit
├── mission-status-badge.tsx    Pill colorée par status
├── targeting-table.tsx         Table candidats avec checkbox + score + tier badge
├── targeting-filters.tsx       Sidebar filtres durs (synchronisés URL)
├── match-score-bar.tsx         Visualise les 5 composantes (stacked bar + tooltip détail)
├── tier-badge.tsx              🔥 T1 / 🟡 T2 / 🟢 T3 / – Hors
├── shortlist-table.tsx         Table shortlist avec édition inline tier_override + angle
└── consultant-angle-editor.tsx Textarea avec compteur, autosave debounced 800 ms
```

### Pattern de données (réutilise les conventions Plan 2)

- `lib/missions/match.ts` : wrapper RPC, équivalent de `lib/investors/query.ts`
- `lib/missions/filters.ts` : parse searchParams → pré-filtres SQL
- `lib/missions/schema.ts` : Zod schemas pour create/update mission + client
- `lib/missions/scoring.ts` : utilitaires côté TypeScript (validation breakdown, formatage)

### Flow utilisateur cible

1. Sur `/admin/clients/new`, le consultant crée le client (ou l'inline-create depuis le mission form).
2. Sur `/admin/missions/new`, il sélectionne le client, écrit le pitch + critères, soumet → redirect `/admin/missions/[id]/targeting`.
3. En arrière-plan, server action `embedPitch(id)` calcule l'embedding (toast "Embedding du pitch en cours…", banner si null).
4. Sur `/targeting`, il ajuste les filtres dans la sidebar (URL synced), coche les candidats, clique "Save shortlist" → redirect `/shortlist`.
5. Sur `/shortlist`, il ajuste les `tier_override`, écrit un `consultant_angle` par target, marque la mission `shortlisted` via dropdown.

---

## 8. Server actions + API

### Côté `clients`

```ts
createClient(input: CreateClientInput): Promise<{ id: string }>
updateClient(id: string, input: UpdateClientInput): Promise<void>
// Pas de delete : les FK cascade seraient destructrices. On laisse les clients orphelins.
```

### Côté `missions` (cœur)

```ts
createMission(input: CreateMissionInput): Promise<{ id: string }>
  // 1. Insert row avec status='draft'
  // 2. Retourne l'id pour redirect
  // 3. embedPitch déclenchée séparément côté client après redirect (fire-and-forget)

updateMission(id: string, input: UpdateMissionInput): Promise<void>
  // Si pitch a changé, déclenche re-embedPitch en async

updateStatus(id: string, status: MissionStatus): Promise<void>
  // Valide la transition (interdit les sauts impossibles, ex: draft → published direct)

embedPitch(id: string): Promise<void>
  // 1. Fetch mission.pitch
  // 2. Voyage embed (input_type='document', model voyage-3)
  // 3. Update missions.pitch_embedding
  // Idempotent : safe à rejouer.

saveShortlist(missionId: string, selected: SelectedTarget[]): Promise<{
  inserted: number; updated: number; removed: number;
}>
  // selected = [{ investor_id, tier, score, score_breakdown }, ...]
  // 1. Upsert chaque (mission_id, investor_id) avec tier+score+breakdown
  // 2. Delete les rows existantes non présentes dans selected (curation = nouvelle vérité)
  // 3. Renvoie counts pour toast confirmation
```

### Côté target individuel (page shortlist)

```ts
updateTarget(targetId: string, patch: {
  tier_override?: 1 | 2 | 3 | null;
  consultant_angle?: string;
  consultant_notes?: string;
}): Promise<void>
  // Autosave debounced 800 ms côté UI
```

### RPC SQL (nouvelle migration `supabase/migrations/<timestamp>_match_mission_candidates.sql`)

```sql
create or replace function public.match_mission_candidates(
  p_mission_id uuid,
  p_ignore_filters boolean default false,
  p_limit int default 500
)
returns table (
  investor_id uuid,
  total_score numeric,
  stage_score numeric,
  industry_score numeric,
  geo_score numeric,
  ticket_score numeric,
  semantic_score numeric
)
language plpgsql stable
as $$
  -- 1. Fetch mission row
  -- 2. CTE candidates : pré-filtres + cosine ranking + LIMIT p_limit
  -- 3. Compute 5 components inline
  -- 4. Return with total_score order desc
$$;

-- Cap p_limit ≤ 1000 dans la fonction.
```

### Validation Zod (`lib/missions/schema.ts`)

```ts
CreateMissionInput = {
  client_id: uuid,
  title: string (1..200),
  pitch: string (50..5000),         // min 50 pour embedding utile
  one_liner: string? (..200),
  raise_amount_eur: int positif?,
  raise_stage: enum?,
  target_industries: string[]? (max 20),
  target_geographies: string[]? (max 20),
  target_min_ticket: int positif?,
  target_max_ticket: int positif?,
  traction: { arr_eur?, growth_pct?, customers?, headline? }
}
```

### Searchparams targeting (`lib/missions/filters.ts`)

```
?stages=seed,series_a&industries=fintech,saas&geos=FR,DE
 &min_ticket=100000&max_ticket=2000000
 &ignore_filters=1&limit=500
```

Si aucun `searchParams` présent dans l'URL, on hydrate les filtres depuis `mission.target_*` (server-side, dans la page) puis on redirect en 307 vers la même URL avec ces params encodés. Cela rend l'état partageable et permet à l'utilisateur de tweak ensuite. Si l'utilisateur veut désactiver tous les filtres explicitement, il passe `ignore_filters=1`.

---

## 9. Build sequence (préview du plan d'implémentation)

| Phase | Contenu | Tâches estimées |
|---|---|---|
| **A. Schema + RPC** | Migration `match_mission_candidates`, types Zod, `lib/missions/{schema,filters,match,scoring}.ts` | 4 |
| **B. Clients CRUD** | Page list + new + edit, server actions, combobox réutilisable | 4 |
| **C. Missions CRUD** | List + new + edit + overview, status dropdown, embedPitch action | 5 |
| **D. Targeting page** | RPC wiring, targeting-table + filters URL-synced, MatchScoreBar, selection state, saveShortlist action | 6 |
| **E. Shortlist page** | Curation table, tier override, consultant_angle autosave, updateTarget action | 4 |
| **F. Polish + tests** | Tests unitaires algo + RPC, build vert, smoke test mission complète, lint biome | 4 |
| **G. Merge** | Spec review, plan review, merge to main, push GitHub | 1 |

**Total estimé : ~28 tâches sur 7 phases.**

---

## 10. Tests

### Unit (Vitest, `lib/missions/`)

- Scoring 5 composantes : un cas par palier ticket (4 paliers), geo intersection vide vs non-vide, industry proportionnel (0 / 0,5 / 1), stage match vs no-match, semantic clamp
- Parse filters : roundtrip URL ↔ object, edge cases (cardinality 0, valeurs invalides)
- Validation Zod : pitch < 50 chars rejeté, ticket négatif rejeté, etc.

### RPC SQL (Supabase MCP)

- Seed 3 investors fixtures + 1 mission, vérifier scores attendus à la décimale
- Cas `ignore_filters=true` retourne plus de candidats
- Cas pitch_embedding null : RPC retourne erreur claire

### Integration (server actions)

- `createMission` → `embedPitch` (mock Voyage) → `match` → `saveShortlist` end-to-end avec mock Supabase
- `saveShortlist` : delete-diff correct (rows désélectionnées disparaissent)
- `updateStatus` : transitions valides acceptées, sauts invalides rejetés

### Smoke E2E manuel (avant merge)

- Créer un client réel
- Créer une mission avec pitch ~200 mots
- Vérifier le matching sur la base 21 418 réelle
- Sauvegarder une shortlist de 50 fonds
- Ajuster 5 `tier_override`, écrire un `consultant_angle` sur 3 targets, vérifier autosave

---

## 11. Risques

| # | Risque | Impact | Mitigation |
|---|---|---|---|
| **R1** | Pitch embedding échoue silencieusement → matching dégradé sans semantic score | Score faussé, consultant ne sait pas | Toast erreur visible, banner sur targeting page si `pitch_embedding is null`, status mission reste `draft` tant que non embeddé |
| **R2** | RPC trop lente sur 21 418 rows | UX dégradée | Bench dès Phase A ; si > 500 ms, ajouter LIMIT plus agressif sur le pré-filtrage avant scoring, ou pré-calculer les filtres GIN |
| **R3** | Override de filtres (`ignore_filters=1`) → 21 418 rows tous scorés → timeout | Page bloquée | Cap dur `p_limit ≤ 1000` dans la RPC, warning UI si l'utilisateur essaie d'ignorer |
| **R4** | Save shortlist concurrent (deux onglets) → perte de données | Données écrasées | Ajouter `updated_at` check dans `saveShortlist`, optimistic concurrency 409 si stale |
| **R5** | Pitch trop court / vide → embedding inutile | Score sémantique à 0 | Zod min 50 chars sur `pitch`, refuse `embedPitch` si plus court |
| **R6** | Investor sans `description_emb` (rare mais possible) | Investor jamais matché | RPC déjà filtre `where description_emb is not null` ; afficher count d'exclus dans la UI targeting |
| **R7** | Quota Voyage atteint à la création de mission | createMission OK mais embedPitch échoue | Toast + bouton "Re-essayer l'embedding" sur la page mission overview |

---

## 12. Méta-process

- **Mode subagent-driven** (cf. Plan 2) : implementer agent + spec review + code quality review par tâche
- **Worktree séparé** : `.worktrees/plan-3-missions-matching/` (créé par l'orchestration)
- **Migrations Supabase** : appliquées via `mcp__claude_ai_Supabase__apply_migration` directement sur le projet remote `xoqnugvywvxxreqwcaoh`
- **Commits atomiques par phase**, merge final tagué `plan-3-missions-matching`
- **Push GitHub** : à la fin, sur `git@github.com:Okpeyemi/venture.git`

---

## 13. Métriques de succès

À la fin de Plan 3 :

- [ ] Création client + mission en < 2 minutes (form unique)
- [ ] Targeting page rend en < 500 ms pour une mission ciblée (~800 candidats)
- [ ] Shortlist de 50-100 fonds sauvegardable en 1 clic
- [ ] Tests unitaires verts (scoring, validation, RPC)
- [ ] Smoke E2E réussi sur la base 21 418 réelle
- [ ] Build Next.js vert, biome OK
- [ ] Merge sur `main`, tag `plan-3-missions-matching`, push sur GitHub

---

## 14. Glossaire (delta vs spec parent)

- **Pré-filtrage** : application des filtres durs (stage, industries, geos, ticket) en SQL avant scoring. Réduit l'espace de recherche de 21 418 à ~800.
- **RPC `match_mission_candidates`** : fonction Postgres qui combine pré-filtrage + cosine + scoring 5 composantes. Retourne les top-N par `total_score`.
- **Selection model** : la shortlist est constituée par sélection explicite (checkboxes + Save), pas par auto-top-N.
- **`consultant_angle`** : texte court (~150-300 mots) écrit par le consultant pour chaque target retenu, base de la personnalisation des drafts du Plan 4.
- **Tier override** : valeur manuelle qui prend le pas sur le tier calculé (`coalesce(tier_override, tier)` à l'affichage).
