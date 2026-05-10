create or replace function public.match_investors(
  query_embedding vector(1024),
  match_count int default 50
)
returns table (
  id uuid,
  name text,
  type text,
  city text,
  country text,
  description text,
  similarity float
)
language sql stable
as $$
  select
    i.id, i.name, i.type, i.city, i.country, i.description,
    1 - (i.description_emb <=> query_embedding) as similarity
  from public.investors i
  where i.description_emb is not null
  order by i.description_emb <=> query_embedding
  limit match_count;
$$;
