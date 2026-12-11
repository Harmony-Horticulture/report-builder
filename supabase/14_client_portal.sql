-- =====================================================================
-- Client portal: clients sign in and see every report sent to them.
--
-- A client login is NOT a team login. Clients never get a row in
-- profiles, so is_active_user() stays false for them and every team
-- rule (time entries, receipts, leads, reports in progress, the client
-- list) keeps them out. All a client can reach is:
--   * their own rows here (which clients they can see),
--   * the list of SENT reports for those clients (portal_reports()),
--   * the client's copy of those reports in shared-reports (never a
--     team member's or landscaper's copy, never drafts or raw photos).
--
-- Run in Supabase > SQL Editor. Safe to run again.
-- Then deploy the client-portal Edge Function (Verify JWT off).
-- =====================================================================

create table if not exists public.client_logins (
  id           bigint generated always as identity primary key,
  email        text not null check (email = lower(email)),
  full_name    text not null default '',
  client_id    bigint not null references public.clients(id) on delete cascade,
  user_id      uuid references auth.users(id) on delete set null,
  active       boolean not null default true,
  invited_by   uuid references public.profiles(id) on delete set null,
  invited_at   timestamptz not null default now(),
  last_link_at timestamptz,
  last_seen_at timestamptz,
  unique (email, client_id)
);
create index if not exists client_logins_user on public.client_logins (user_id);
create index if not exists client_logins_email on public.client_logins (email);
alter table public.client_logins enable row level security;

drop policy if exists "client logins admin" on public.client_logins;
create policy "client logins admin" on public.client_logins for all using (is_admin()) with check (is_admin());
drop policy if exists "client logins own" on public.client_logins;
create policy "client logins own" on public.client_logins for select using (user_id = auth.uid() and active);
grant select, insert, update, delete on public.client_logins to authenticated;
grant usage, select on sequence public.client_logins_id_seq to authenticated;
grant select, insert, update on public.client_logins to service_role;
grant usage, select on sequence public.client_logins_id_seq to service_role;
grant select on public.profiles, public.clients to service_role;

-- ---------------------------------------------------------------------
-- New sign-ins: team invitations work exactly as before. An email with
-- no team invitation but an active client login gets in as a client
-- (no profile, so none of the team apps open for them). Anyone else is
-- still refused.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv        invitations%rowtype;
  first_user boolean;
begin
  select not exists (select 1 from profiles) into first_user;
  select * into inv from invitations where email = lower(new.email);
  if not found and not first_user then
    if exists (select 1 from client_logins where email = lower(new.email) and active) then
      update client_logins set user_id = new.id where email = lower(new.email);
      return new;
    end if;
    raise exception 'This app is invite-only. Ask an admin to invite %.', new.email;
  end if;
  insert into profiles (id, email, full_name, role, qb_name)
  values (
    new.id,
    lower(new.email),
    coalesce(nullif(inv.full_name, ''), new.raw_user_meta_data ->> 'full_name', ''),
    case when first_user then 'admin' else inv.role end,
    nullif(coalesce(inv.full_name, ''), '')
  );
  update invitations set accepted_at = now() where email = lower(new.email);
  return new;
end $$;

-- A client login added for someone who has signed in before (for example
-- a second property): link it to their existing sign-in right away.
create or replace function public.link_client_login() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if new.user_id is null then
    select u.id into new.user_id from auth.users u where lower(u.email) = new.email limit 1;
  end if;
  return new;
end $$;
drop trigger if exists client_logins_link on public.client_logins;
create trigger client_logins_link before insert or update on public.client_logins
  for each row execute function public.link_client_login();

-- ---------------------------------------------------------------------
-- What the portal reads
-- ---------------------------------------------------------------------
-- Who is signed in and which clients they can see. Also records the visit.
create or replace function public.portal_me()
returns table (email text, full_name text, client_id bigint, client_name text)
language plpgsql security definer set search_path = public as $$
begin
  update client_logins cl set last_seen_at = now() where cl.user_id = auth.uid() and cl.active;
  return query
    select cl.email, cl.full_name, c.id, c.name
      from client_logins cl join clients c on c.id = cl.client_id
     where cl.user_id = auth.uid() and cl.active
     order by c.name;
end $$;

-- Every SENT report for the signed-in client's properties, newest first.
-- Reports whose links were turned off are left out.
create or replace function public.portal_reports()
returns table (id uuid, client_id bigint, client_name text, property text, community text,
               type_name text, report_date date, sent_at timestamptz, version int, share_token uuid)
language sql stable security definer set search_path = public as $$
  select r.id, r.client_id, r.client_name, r.property, r.community, r.type_name,
         r.report_date, r.sent_at, r.version, r.share_token
    from reports r
   where r.share_token is not null and r.sent_at is not null
     and r.client_id in (select cl.client_id from client_logins cl where cl.user_id = auth.uid() and cl.active)
   order by r.report_date desc, r.sent_at desc;
$$;

-- Records that the client opened a report. The app shows it under
-- "Report links" as opened in the client portal.
create or replace function public.portal_opened(p_report uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from portal_reports() pr where pr.id = p_report) then
    insert into report_views (report_id, part, ok) values (p_report, 'portal', true);
  end if;
end $$;

-- The client's copy of a sent report: top folder only, never a team
-- member's or landscaper's copy (those live in sub-folders)
create or replace function public.portal_can_read(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(array_length(storage.foldername(p_name), 1), 0) = 1
     and exists (select 1 from portal_reports() pr where pr.share_token::text = (storage.foldername(p_name))[1]);
$$;

revoke all on function public.portal_me(), public.portal_reports(), public.portal_opened(uuid), public.portal_can_read(text) from public, anon;
grant execute on function public.portal_me(), public.portal_reports(), public.portal_opened(uuid), public.portal_can_read(text) to authenticated;


-- ---------------------------------------------------------------------
-- Owner approval. Items marked "Approval: Needed" can be approved or
-- declined by the client (the property owner) in the portal. Team
-- members and the landscaper see the answer but can't give it.
-- ---------------------------------------------------------------------
create table if not exists public.report_approvals (
  report_id    uuid not null references public.reports(id) on delete cascade,
  item_id      text not null,
  item_text    text not null default '',
  decision     text not null check (decision in ('approved', 'declined')),
  note         text not null default '',
  decided_by   uuid references auth.users(id) on delete set null,
  decided_name text not null default '',
  decided_at   timestamptz not null default now(),
  primary key (report_id, item_id)
);
alter table public.report_approvals enable row level security;
drop policy if exists "approvals team read" on public.report_approvals;
create policy "approvals team read" on public.report_approvals for select
  using (exists (select 1 from reports r where r.id = report_id and is_active_user() and (r.user_id = auth.uid() or is_admin())));
drop policy if exists "approvals client read" on public.report_approvals;
create policy "approvals client read" on public.report_approvals for select
  using (exists (select 1 from portal_reports() pr where pr.id = report_id));
grant select on public.report_approvals to authenticated;
grant select on public.report_approvals to service_role;

-- The client approves or declines one item (or takes their answer back
-- with p_decision = ''). Only for a sent report of their own.
create or replace function public.portal_decide(p_report uuid, p_item text, p_decision text, p_note text, p_item_text text)
returns void language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if not exists (select 1 from portal_reports() pr where pr.id = p_report) then
    raise exception 'Report not found.';
  end if;
  if coalesce(p_item, '') = '' or length(p_item) > 80 then raise exception 'Item not found.'; end if;
  if coalesce(p_decision, '') = '' then
    delete from report_approvals where report_id = p_report and item_id = p_item;
    return;
  end if;
  if p_decision not in ('approved', 'declined') then raise exception 'Choose approve or decline.'; end if;
  select coalesce(nullif(cl.full_name, ''), cl.email) into who from client_logins cl where cl.user_id = auth.uid() and cl.active limit 1;
  insert into report_approvals (report_id, item_id, item_text, decision, note, decided_by, decided_name, decided_at)
  values (p_report, p_item, left(coalesce(p_item_text, ''), 500), p_decision, left(btrim(coalesce(p_note, '')), 1000), auth.uid(), coalesce(who, ''), now())
  on conflict (report_id, item_id) do update
    set decision = excluded.decision, note = excluded.note, item_text = excluded.item_text,
        decided_by = excluded.decided_by, decided_name = excluded.decided_name, decided_at = now();
end $$;
revoke all on function public.portal_decide(uuid, text, text, text, text) from public, anon;
grant execute on function public.portal_decide(uuid, text, text, text, text) to authenticated;

-- For the team (Reports app): every owner answer for one client, so an
-- answer follows an item when it's carried over to next month's report
create or replace function public.client_approvals(p_client bigint)
returns table (item_id text, decision text, note text, decided_name text, decided_at timestamptz, report_id uuid)
language sql stable security definer set search_path = public as $$
  select a.item_id, a.decision, a.note, a.decided_name, a.decided_at, a.report_id
    from report_approvals a join reports r on r.id = a.report_id
   where is_active_user() and r.client_id = p_client
   order by a.decided_at;
$$;
-- For the team: who can approve for a client (their portal logins)
create or replace function public.client_approvers(p_client bigint)
returns table (full_name text, email text, active boolean, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select cl.full_name, cl.email, cl.active, cl.last_seen_at from client_logins cl
   where is_active_user() and cl.client_id = p_client order by cl.full_name, cl.email;
$$;
revoke all on function public.client_approvals(bigint), public.client_approvers(bigint) from public, anon;
grant execute on function public.client_approvals(bigint), public.client_approvers(bigint) to authenticated;

do $outer$
begin
  execute $q$drop policy if exists "shared reports client portal" on storage.objects$q$;
  execute $q$create policy "shared reports client portal" on storage.objects for select to authenticated
  using (bucket_id = 'shared-reports' and portal_can_read(name))$q$;
exception when others then
  raise warning 'Client portal storage rule was not set up: %', sqlerrm;
end
$outer$;

notify pgrst, 'reload schema';

select case
  when to_regclass('public.client_logins') is null or to_regclass('public.report_approvals') is null then 'Something is missing: send a screenshot of this page'
  when not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'shared reports client portal')
    then 'Client logins are ready, but the report file rule is missing: send a screenshot of this page'
  else 'Client portal is set up'
end as result;
