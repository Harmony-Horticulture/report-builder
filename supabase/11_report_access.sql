-- =====================================================================
-- Private report links: an optional access code, a record of every time
-- a report link is opened, and private storage for what clients open.
-- Clients open reports through the open-report Edge Function, which
-- checks the link (and the access code, when the report has one) before
-- handing out a link to the files that works for one hour.
-- Run in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

-- Every time someone opens (or tries to open) a report link
create table if not exists public.report_views (
  id         bigint generated always as identity primary key,
  report_id  uuid not null references public.reports(id) on delete cascade,
  part       text not null default '',      -- '' = the whole report; else the recipient's copy
  ok         boolean not null default true, -- false = wrong access code
  opened_at  timestamptz not null default now()
);
create index if not exists report_views_report on public.report_views (report_id, opened_at desc);
alter table public.report_views enable row level security;

-- The report's author and admins can see when it was opened. Only the
-- open-report function writes here.
drop policy if exists "views read" on public.report_views;
create policy "views read" on public.report_views for select
  using (exists (select 1 from reports r where r.id = report_id and is_active_user() and (r.user_id = auth.uid() or is_admin())));
grant select on public.report_views to authenticated;

-- What clients open is private: only the open-report function (and the
-- report's author or an admin, signed in) can read these files.
update storage.buckets set public = false where id = 'shared-reports';

-- The open-report function signs in as the project's service role. This
-- project doesn't give that role table access by default, so grant just
-- what the function needs.
grant select on public.reports to service_role;
grant select, insert on public.report_views to service_role;
grant usage on all sequences in schema public to service_role;
