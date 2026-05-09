create table public.import_batches (
  id              uuid primary key default gen_random_uuid(),
  filename        text not null,
  file_hash       text not null unique,
  row_count       int,
  inserted_count  int not null default 0,
  updated_count   int not null default 0,
  skipped_count   int not null default 0,
  created_at      timestamptz not null default now()
);

alter table public.investors
  add constraint investors_imported_from_fkey
  foreign key (imported_from) references public.import_batches(id) on delete set null;

comment on table public.import_batches is 'Tracks each xlsx import for idempotency and audit.';
