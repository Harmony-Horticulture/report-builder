-- =====================================================================
-- 19: Client programs, part 2: the Annual Program Review and Budget
--
-- One review per client per program year (March to February). It holds
-- what we add by hand: spend through other vendors, QuickBooks invoice
-- lines brought in from an export, next year's budget by category with
-- a reason for each change, and the check-in notes. Budgets and Time
-- Tracker actuals are worked out on the page, not stored.
--
-- Admins only. Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.client_reviews (
  id              uuid primary key default gen_random_uuid(),
  client_id       bigint not null references public.clients(id) on delete cascade,
  year_start      date not null,                  -- March 1 of the program year reviewed
  status          text not null default 'draft' check (status in ('draft', 'ready', 'sent')),
  data            jsonb not null default '{}',    -- outside spend, QuickBooks lines, next year, check-in notes
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by_name text not null default '',
  unique (client_id, year_start)
);

alter table public.client_reviews enable row level security;
drop policy if exists "reviews admin" on public.client_reviews;
create policy "reviews admin" on public.client_reviews for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.client_reviews to authenticated;

select 'client_reviews ready' as status;
