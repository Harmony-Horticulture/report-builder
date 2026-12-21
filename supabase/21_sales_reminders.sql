-- =====================================================================
-- 21: Sales opportunities and yearly reminders (Kasey's wishlist)
--
-- yearly_reminders: things that come back every year (tree pruning bids
--   in March, winter pruning in November, the fall flower change, holiday
--   decor). The Sales page lists them in their month, with what each
--   client had last year and a Get a bid button.
-- client_opportunities: what happened with an offer for a client: pitched,
--   booked, not a fit, or skipped this year.
--
-- Admins only. Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.yearly_reminders (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  month           int not null check (month between 1 and 12),
  offering        text not null default '',          -- matches an offering in js/schedule.js (trees, flowers, decor...)
  vendor          text not null default '',
  notes           text not null default '',
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by_name text not null default ''
);

create table if not exists public.client_opportunities (
  id              uuid primary key default gen_random_uuid(),
  client_id       bigint not null references public.clients(id) on delete cascade,
  key             text not null,                      -- an offering (flowers) or a reminder (reminder:<id>)
  year            int not null default 0,             -- 0 for an offering; the year for a yearly reminder
  status          text not null default 'pitched' check (status in ('pitched', 'booked', 'not_fit', 'skipped')),
  notes           text not null default '',
  updated_at      timestamptz not null default now(),
  updated_by_name text not null default '',
  unique (client_id, key, year)
);

alter table public.yearly_reminders enable row level security;
alter table public.client_opportunities enable row level security;
drop policy if exists "reminders admin" on public.yearly_reminders;
create policy "reminders admin" on public.yearly_reminders for all using (is_admin()) with check (is_admin());
drop policy if exists "opportunities admin" on public.client_opportunities;
create policy "opportunities admin" on public.client_opportunities for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.yearly_reminders, public.client_opportunities to authenticated;

-- Starting reminders (added once)
insert into public.yearly_reminders (title, month, offering, vendor, notes, updated_by_name)
select * from (values
  ('Ask for tree pruning bids', 3, 'trees', 'Heartwood Tree Care', 'Brittany at Heartwood. Last spring''s pruning was billed in late April, so ask in March.', 'Starting list'),
  ('Winter pruning', 11, 'trees', 'Heartwood Tree Care', 'Winter pruning, as at Casa Feliz.', 'Starting list'),
  ('Fall flower change', 9, 'flowers', '', 'Plan fall flowers in the Flower and garden planner; plant in October.', 'Starting list'),
  ('Summer flower change', 3, 'flowers', '', 'Plan heat-tolerant summer flowers; plant in April.', 'Starting list'),
  ('Holiday decor and lights', 10, 'decor', 'Landscaper', 'Book lights and decor for November install.', 'Starting list')
) as v(title, month, offering, vendor, notes, updated_by_name)
where not exists (select 1 from public.yearly_reminders);

select 'Sales opportunities and yearly reminders are set up' as result;
