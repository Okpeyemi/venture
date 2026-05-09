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
