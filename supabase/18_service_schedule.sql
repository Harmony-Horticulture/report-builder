-- =====================================================================
-- 18: Client programs, part 1: each client's recurring services
--
-- One row per service a client gets from us: site visits, punch list
-- walks, flower maintenance, EZ-FLO refills, tree pruning and so on,
-- with who does it, how often, which months, hours a visit and rate.
-- The Client programs page (programs.html) works out who is due where
-- from these and the last visit logged in the Time Tracker.
--
-- Admins add and change services. Everyone on the team can read them
-- (so a consultant can see their own schedule).
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.client_services (
  id              uuid primary key default gen_random_uuid(),
  client_id       bigint not null references public.clients(id) on delete cascade,
  name            text not null,                       -- "Flower maintenance"
  category        text not null default 'Maintenance', -- matches the annual budget categories
  assigned_to     text not null default '',            -- a person's name, "Landscaper", a vendor
  user_id         uuid references public.profiles(id) on delete set null, -- when it's one of us: their Time Tracker visits count
  cadence         text not null default 'monthly'
                  check (cadence in ('weekly', 'every_2_weeks', 'twice_a_month', 'monthly', 'every_2_months', 'quarterly', 'twice_a_year', 'yearly', 'one_time')),
  months          int[],                                -- months it runs (1-12); empty = all year
  hours_per_visit numeric,
  summer_hours    numeric,                              -- June to September, when different (flowers need less in summer)
  rate            numeric,                              -- $ an hour; empty when it isn't billed by the hour
  next_date       date,                                 -- for one-time and yearly services, or to set the next visit by hand
  start_date      date,
  end_date        date,
  billable        boolean not null default true,
  vendor          text not null default '',             -- outside vendor who does it, if any
  notes           text not null default '',
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by_name text not null default ''
);
create index if not exists client_services_client on public.client_services (client_id);

alter table public.client_services enable row level security;
drop policy if exists "services team read" on public.client_services;
create policy "services team read" on public.client_services for select using (is_active_user());
drop policy if exists "services admin write" on public.client_services;
create policy "services admin write" on public.client_services for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.client_services to authenticated;

-- ---------------------------------------------------------------------
-- Starting list: the Ongoing Services by Month sheet (Kasey's estimate
-- emails, Jun 29 to Jul 12, 2026). Only added once: skipped if the
-- client already has services. Kristen's oversight rows have no one
-- assigned now that her engagement has ended.
-- ---------------------------------------------------------------------
do $$
declare steph uuid;
begin
  select id into steph from profiles where full_name ilike 'Stephanie%' and active limit 1;

  if not exists (select 1 from client_services where client_id = 15) and exists (select 1 from clients where id = 15) then
    insert into client_services (client_id, name, category, assigned_to, user_id, cadence, hours_per_visit, rate, notes, updated_by_name) values
      (15, 'Site visit', 'Consulting', '', null, 'monthly', 1.5, 200, 'Was Kristen. One visit a month from November (two a month Jul to Oct). Also covers the monthly flower oversight.', 'Starting list'),
      (15, 'Punch list', 'Consulting', '', null, 'monthly', 1, 150, 'Was Kristen. One punch list a month from November.', 'Starting list'),
      (15, 'Flower maintenance', 'Flowers', 'Stephanie Lara', steph, 'weekly', 1.5, 85, 'Weekly, 60 to 90 minutes.', 'Starting list');
  end if;

  if not exists (select 1 from client_services where client_id = 20) and exists (select 1 from clients where id = 20) then
    insert into client_services (client_id, name, category, assigned_to, user_id, cadence, hours_per_visit, rate, notes, updated_by_name) values
      (20, 'Site visit', 'Consulting', '', null, 'twice_a_month', 1.5, null, 'Two site visits a month, 90 minutes each. Rate and start month still needed.', 'Starting list'),
      (20, 'Reporting', 'Consulting', '', null, 'monthly', 2, null, 'Two hours of reporting a month.', 'Starting list'),
      (20, 'Flower oversight', 'Flowers', '', null, 'twice_a_month', 0.75, 150, 'Was Kristen. Twice a month.', 'Starting list'),
      (20, 'Flower maintenance', 'Flowers', 'Stephanie Lara', steph, 'weekly', 1, 85, 'Weekly, about 1 hour: deadhead, fertilize, irrigation, grooming.', 'Starting list');
  end if;

  if not exists (select 1 from client_services where client_id = 211) and exists (select 1 from clients where id = 211) then
    insert into client_services (client_id, name, category, assigned_to, user_id, cadence, hours_per_visit, rate, notes, updated_by_name) values
      (211, 'Flower oversight', 'Flowers', '', null, 'twice_a_month', 1.5, 150, 'Was Kristen. Twice a month, 60 to 90 minutes.', 'Starting list'),
      (211, 'Flower maintenance', 'Flowers', 'Stephanie Lara', steph, 'weekly', 3, 85, 'Weekly, 2 to 3 hours: deadhead, fertilize, check irrigation.', 'Starting list');
  end if;

  if not exists (select 1 from client_services where client_id = 272) and exists (select 1 from clients where id = 272) then
    insert into client_services (client_id, name, category, assigned_to, user_id, cadence, hours_per_visit, rate, notes, updated_by_name) values
      (272, 'Flower oversight', 'Flowers', '', null, 'twice_a_month', 0.75, 150, 'Was Kristen. Twice a month.', 'Starting list'),
      (272, 'Flower maintenance', 'Flowers', 'Stephanie Lara', steph, 'weekly', 1, 85, 'Weekly, about 1 hour.', 'Starting list');
  end if;
end $$;

select c.name, s.name as service, s.assigned_to, s.cadence, s.hours_per_visit, s.rate
  from client_services s join clients c on c.id = s.client_id order by c.name, s.name;
