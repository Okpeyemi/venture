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
