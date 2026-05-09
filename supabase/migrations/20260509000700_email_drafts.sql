create table public.email_drafts (
  id                 uuid primary key default gen_random_uuid(),
  mission_target_id  uuid not null references public.mission_targets(id) on delete cascade,
  subject            text,
  body               text,
  model              text,
  prompt_version     text,
  generated_at       timestamptz not null default now(),
  final_subject      text,
  final_body         text,
  edited_at          timestamptz,
  is_final           boolean not null default false
);

create index email_drafts_target_idx on public.email_drafts (mission_target_id);
create index email_drafts_final_idx on public.email_drafts (mission_target_id) where is_final;

comment on table public.email_drafts is 'LLM-generated email drafts; client portal sees only is_final = true.';
