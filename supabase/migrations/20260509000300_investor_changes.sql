create table public.investor_changes (
  id            uuid primary key default gen_random_uuid(),
  investor_id   uuid not null references public.investors(id) on delete cascade,
  batch_id      uuid not null references public.import_batches(id) on delete cascade,
  changed_at    timestamptz not null default now(),
  change_type   text not null check (change_type in ('created', 'updated')),
  diff          jsonb not null,
  prev_snapshot jsonb
);

create index investor_changes_investor_idx on public.investor_changes (investor_id, changed_at desc);
create index investor_changes_batch_idx on public.investor_changes (batch_id);

comment on table public.investor_changes is 'Per-row history of investor mutations across imports.';
