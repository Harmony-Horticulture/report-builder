-- =====================================================================
-- 23: Shared to-do list with tagging and email reminders
--
-- Anyone on the team can add a to-do, tag (assign) a teammate and give it
-- a due date. A to-do can be a plain to-do or a "Proposal to review"
-- (for example a drafted email proposal waiting on Kasey).
--   * The person tagged gets an email right away (todo-reminders "tagged").
--   * Each weekday at 7 AM Arizona time, everyone with open to-dos due
--     today, overdue or new gets one reminder email (todo-reminders
--     "daily", run by pg_cron with the vault secret 'todo_reminder_key').
--
-- Everyone on the team can see the list. The person tagged, the person
-- who added it and admins can change or tick it done.
-- Run once in Supabase > SQL Editor. Safe to run again. Needs pg_cron and
-- pg_net (already on for the approval summary) and the todo-reminders
-- function deployed with "Verify JWT" off.
-- =====================================================================

create table if not exists public.todos (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  notes           text not null default '',
  kind            text not null default 'todo' check (kind in ('todo', 'proposal')),
  assigned_to     uuid references public.profiles(id) on delete set null,
  assigned_name   text not null default '',
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_by_name text not null default '',
  client_id       bigint references public.clients(id) on delete set null,
  link            text not null default '',
  due_date        date,
  done_at         timestamptz,
  done_by_name    text not null default '',
  tagged_sent_at  timestamptz,                -- when the "you've been tagged" email went
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists todos_open on public.todos (assigned_to, due_date) where done_at is null;

alter table public.todos enable row level security;
drop policy if exists "todos team read" on public.todos;
create policy "todos team read" on public.todos for select using (is_active_user());
drop policy if exists "todos team add" on public.todos;
create policy "todos team add" on public.todos for insert with check (is_active_user());
drop policy if exists "todos change" on public.todos;
create policy "todos change" on public.todos for update
  using (is_active_user() and (is_admin() or assigned_to = auth.uid() or created_by = auth.uid()))
  with check (is_active_user());
drop policy if exists "todos delete" on public.todos;
create policy "todos delete" on public.todos for delete
  using (is_active_user() and (is_admin() or created_by = auth.uid()));
grant select, insert, update, delete on public.todos to authenticated;
grant update (tagged_sent_at) on public.todos to service_role;

-- Teammates to tag: names only, for everyone on the team
create or replace function public.team_people() returns table (id uuid, full_name text, role text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.full_name, ''), p.email), p.role from profiles p
   where p.active and p.role <> 'marketing' and is_active_user() order by 2;
$$;
grant execute on function public.team_people() to authenticated;

-- The key the daily reminder sends; only todo-reminders (service role) can test it
do $v$ begin
  if not exists (select 1 from vault.secrets where name = 'todo_reminder_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'todo_reminder_key', 'todo-reminders daily check');
  end if;
end $v$;
create or replace function public.todo_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_key, '') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'todo_reminder_key' and decrypted_secret = p_key);
$$;
revoke all on function public.todo_key_ok(text) from public, anon, authenticated;
grant execute on function public.todo_key_ok(text) to service_role;

-- Weekdays at 7 AM Arizona time (14:00 UTC; Arizona has no daylight saving)
select cron.unschedule('todo-reminders') where exists (select 1 from cron.job where jobname = 'todo-reminders');
select cron.schedule('todo-reminders', '0 14 * * 1-5', $job$
  select net.http_post(
    url := 'https://toqirqxhlisnvggxshxz.supabase.co/functions/v1/todo-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-todo-key', (select decrypted_secret from vault.decrypted_secrets where name = 'todo_reminder_key')),
    body := '{"action":"daily","app_url":"https://harmony-horticulture.github.io/report-builder/"}'::jsonb
  )
  where exists (select 1 from public.todos where done_at is null and assigned_to is not null);
$job$);

notify pgrst, 'reload schema';
select 'To-dos and reminders are set up' as result;
