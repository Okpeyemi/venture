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
create index investors_emb_idx on public.investors
  using ivfflat (description_emb vector_cosine_ops) with (lists = 100);

comment on table public.investors is 'Reference base of investors (imported from xlsx, internal use only).';
