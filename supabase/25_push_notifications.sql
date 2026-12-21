-- =====================================================================
-- 25: Phone notifications (web push)
--
-- Each phone or computer where someone taps "Turn on phone notifications"
-- on the home page saves one row here. The todo-reminders function sends
-- a notification to each of the person's devices when they're tagged on a
-- to-do or proposal (on top of the email).
-- People can only see, add and remove their own devices.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  device      text not null default '',
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push own" on public.push_subscriptions;
create policy "push own" on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_active_user());
grant select, insert, update, delete on public.push_subscriptions to authenticated;
notify pgrst, 'reload schema';
select 'Phone notifications are set up' as result;
