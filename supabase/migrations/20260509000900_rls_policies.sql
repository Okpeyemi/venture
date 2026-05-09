-- Enable RLS on all business tables.
alter table public.investors        enable row level security;
alter table public.import_batches   enable row level security;
alter table public.investor_changes enable row level security;
alter table public.clients          enable row level security;
alter table public.missions         enable row level security;
alter table public.mission_targets  enable row level security;
alter table public.email_drafts     enable row level security;
alter table public.client_tokens    enable row level security;

-- Helper: returns true if the calling user is an authenticated admin.
-- For MVP single-consultant, any authenticated session counts (whitelist enforced
-- by middleware in Next.js). Multi-tenant policies will refine this in V2.
create or replace function public.is_admin() returns boolean
language sql stable
as $$
  select auth.role() = 'authenticated'
$$;

-- Apply consistent admin-only policies on every table.
do $$
declare
  t text;
  tables text[] := array[
    'investors','import_batches','investor_changes',
    'clients','missions','mission_targets','email_drafts','client_tokens'
  ];
begin
  foreach t in array tables loop
    execute format('drop policy if exists "admin all" on public.%I', t);
    execute format(
      'create policy "admin all" on public.%I
         for all
         using (public.is_admin())
         with check (public.is_admin())',
      t
    );
  end loop;
end$$;

-- The client portal does NOT use Supabase auth.
-- Server routes use the service-role key (bypasses RLS) and scope by mission_id
-- after validating the signed token. No anon-readable policies are added.
