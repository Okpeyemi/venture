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
