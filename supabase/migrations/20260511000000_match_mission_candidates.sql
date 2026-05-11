-- Computes the 5-component score (stage 25 / industry 25 / geo 15 / ticket 20 / semantic 15)
-- for investors matching the mission's hard filters. Returns top p_limit by total_score desc.
--
-- Convention "neutre": when a mission criterion is unspecified (NULL or empty array),
-- the corresponding component scores at half-weight rather than 0 — avoids penalising
-- exploratory missions.
--
-- p_ignore_filters=true skips the hard filter clauses (only enforces description_emb is not null).
-- p_limit is capped at 1000 to prevent runaway scoring on the full base.

create or replace function public.match_mission_candidates(
  p_mission_id     uuid,
  p_ignore_filters boolean default false,
  p_limit          int     default 500
)
returns table (
  investor_id     uuid,
  total_score     numeric,
  stage_score     numeric,
  industry_score  numeric,
  geo_score       numeric,
  ticket_score    numeric,
  semantic_score  numeric
)
language plpgsql stable
as $$
declare
  m_pitch_emb         vector(1024);
  m_raise_stage       text;
  m_industries        text[];
  m_geographies       text[];
  m_min_ticket        bigint;
  m_max_ticket        bigint;
  v_limit             int := greatest(1, least(coalesce(p_limit, 500), 1000));
  v_ignore            boolean := coalesce(p_ignore_filters, false);
begin
  select pitch_embedding, raise_stage, target_industries, target_geographies,
         target_min_ticket, target_max_ticket
    into m_pitch_emb, m_raise_stage, m_industries, m_geographies,
         m_min_ticket, m_max_ticket
    from public.missions where id = p_mission_id;

  if not found then
    raise exception 'mission % not found', p_mission_id;
  end if;

  if m_pitch_emb is null then
    raise exception 'mission % has no pitch_embedding — call embedPitch first', p_mission_id;
  end if;

  return query
  with candidates as (
    select i.id,
           i.stages,
           i.industry_focus,
           i.geo_focus,
           i.min_ticket_eur,
           i.max_ticket_eur,
           1 - (i.description_emb <=> m_pitch_emb) as cosine
      from public.investors i
     where i.description_emb is not null
       and (
         v_ignore
         or (
           (m_raise_stage is null or m_raise_stage = any(coalesce(i.stages, array[]::text[])))
           and (coalesce(cardinality(m_industries), 0) = 0
                or i.industry_focus && m_industries)
           and (coalesce(cardinality(m_geographies), 0) = 0
                or i.geo_focus && m_geographies)
           and (m_max_ticket is null
                or i.min_ticket_eur is null
                or i.min_ticket_eur <= m_max_ticket)
           and (m_min_ticket is null
                or i.max_ticket_eur is null
                or i.max_ticket_eur >= m_min_ticket)
         )
       )
     order by cosine desc
     limit v_limit
  ),
  scored as (
    select
      c.id as investor_id,

      -- Stage: 25 if matched, 0 if no match, 12.5 if mission has no raise_stage
      case
        when m_raise_stage is null then 12.5
        when m_raise_stage = any(coalesce(c.stages, array[]::text[])) then 25.0
        else 0.0
      end as stage_score,

      -- Industry: 25 × |intersection| / |target_industries|, neutral 12.5 if empty
      case
        when coalesce(cardinality(m_industries), 0) = 0 then 12.5
        when coalesce(cardinality(c.industry_focus), 0) = 0 then 0.0
        else least(
          25.0,
          25.0 * cardinality(
            array(select unnest(c.industry_focus) intersect select unnest(m_industries))
          )::numeric / cardinality(m_industries)::numeric
        )
      end as industry_score,

      -- Geo: 15 if intersection non-empty, 0 if not, 7.5 if mission has no geographies
      case
        when coalesce(cardinality(m_geographies), 0) = 0 then 7.5
        when c.geo_focus && m_geographies then 15.0
        else 0.0
      end as geo_score,

      -- Ticket: 4 paliers; 10 if mission has no bounds at all
      case
        when m_min_ticket is null and m_max_ticket is null then 10.0
        -- inclusion totale: investor range fits inside mission range
        when m_min_ticket is not null and m_max_ticket is not null
             and c.min_ticket_eur is not null and c.max_ticket_eur is not null
             and c.min_ticket_eur >= m_min_ticket and c.max_ticket_eur <= m_max_ticket
          then 20.0
        -- chevauchement: ranges overlap
        when c.max_ticket_eur is not null and c.min_ticket_eur is not null
             and (m_min_ticket is null or c.max_ticket_eur >= m_min_ticket)
             and (m_max_ticket is null or c.min_ticket_eur <= m_max_ticket)
          then 15.0
        -- proche: gap < 50% of nearest bound (only when investor has a range)
        when c.max_ticket_eur is not null and c.min_ticket_eur is not null
             and (
               (m_max_ticket is not null and c.min_ticket_eur > m_max_ticket
                and (c.min_ticket_eur - m_max_ticket)::numeric / nullif(m_max_ticket, 0)::numeric < 0.5)
               or
               (m_min_ticket is not null and c.max_ticket_eur < m_min_ticket
                and (m_min_ticket - c.max_ticket_eur)::numeric / nullif(m_min_ticket, 0)::numeric < 0.5)
             )
          then 10.0
        else 0.0
      end as ticket_score,

      -- Semantic: 15 × max(0, cosine)
      (15.0 * greatest(0.0, c.cosine))::numeric as semantic_score

    from candidates c
  )
  select
    s.investor_id,
    (s.stage_score + s.industry_score + s.geo_score + s.ticket_score + s.semantic_score) as total_score,
    s.stage_score,
    s.industry_score,
    s.geo_score,
    s.ticket_score,
    s.semantic_score
  from scored s
  order by total_score desc;
end;
$$;

comment on function public.match_mission_candidates is
  'Plan 3: hybrid pre-filter + cosine + 5-component scoring for a mission. Returns ranked candidates.';
