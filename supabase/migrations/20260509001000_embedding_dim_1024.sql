-- Voyage AI voyage-3 outputs 1024-dim vectors (vs OpenAI's 1536).
-- Tables are empty so the alter is trivial. The existing IVFFlat index must be
-- recreated since it is keyed on dimension.

drop index if exists public.investors_emb_idx;

alter table public.investors
  alter column description_emb type vector(1024);

alter table public.missions
  alter column pitch_embedding type vector(1024);

create index investors_emb_idx on public.investors
  using ivfflat (description_emb vector_cosine_ops) with (lists = 100);
