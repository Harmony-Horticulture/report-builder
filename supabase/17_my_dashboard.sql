-- =====================================================================
-- 17: each person's own dashboard settings
--
--   show_finances  Show money (cash, owed to us, what we owe, billable
--                  dollars) on the dashboard. Off: the dashboard shows
--                  only the work, and the money sits on its own
--                  Finances page, one tap away.
--   start_page     Where the apps open when someone first opens them:
--                  'dashboard' (admins' default), 'home' (All apps) or
--                  'reports' (the Reports app, the consultant view).
--                  Empty until someone picks: the apps open as they do
--                  today.
--
-- Kasey starts with money off and the dashboard as her start page.
-- This is a preference, not a lock: admins can still open Finances.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

alter table public.profiles add column if not exists show_finances boolean not null default true;
alter table public.profiles add column if not exists start_page    text;  -- empty: as before (admins open on the dashboard from Reports)
alter table public.profiles drop constraint if exists profiles_start_page_check;
alter table public.profiles add  constraint profiles_start_page_check check (start_page is null or start_page in ('dashboard', 'home', 'reports'));

-- People change their own two settings (profiles are otherwise admin-only)
create or replace function public.set_my_dashboard(p_show_finances boolean, p_start_page text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_start_page is not null and p_start_page not in ('dashboard', 'home', 'reports') then
    raise exception 'Unknown start page %', p_start_page;
  end if;
  update profiles set show_finances = p_show_finances, start_page = p_start_page where id = auth.uid();
end $$;
revoke all on function public.set_my_dashboard(boolean, text) from public, anon;
grant execute on function public.set_my_dashboard(boolean, text) to authenticated;

-- Kasey: no money on her dashboard, and the dashboard first
update public.profiles set show_finances = false, start_page = 'dashboard'
 where full_name ilike 'Kasey %' and role = 'admin';

select full_name, role, show_finances, start_page from public.profiles where active order by full_name;
