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
