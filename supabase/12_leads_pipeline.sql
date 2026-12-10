-- =====================================================================
-- Harmony Leads app (leads-app/): next step due dates, a call log and
-- "Won" turning a lead into a client.
--
-- HOW TO USE: Supabase > SQL Editor > New query > paste > Run.
-- Safe to run again. It only ADDS columns and one helper: nothing in the
-- Leads page, Time Tracker or reports changes.
-- =====================================================================

-- When the next step is due (the next step itself is leads.next_steps)
alter table public.leads add column if not exists next_step_due date;
create index if not exists leads_next_due_idx on public.leads (next_step_due) where stage not in ('won', 'lost');

-- The client this lead became, once it's won
alter table public.leads add column if not exists client_id bigint references public.clients(id) on delete set null;

-- Call log: a call is a lead note with kind = 'call' and an outcome
alter table public.lead_notes add column if not exists kind text not null default 'note';
alter table public.lead_notes add column if not exists call_outcome text not null default '';
do $$ begin
  alter table public.lead_notes add constraint lead_notes_kind_check check (kind in ('note', 'call'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Won: add the lead to the shared client list (Time Tracker and reports
-- use the same list), link it, and set "Add to QuickBooks" as the next
-- step due today. If a client with that name already exists, the lead is
-- linked to it instead of making a second one. Admins only.
-- ---------------------------------------------------------------------
create or replace function public.lead_to_client(p_lead uuid, p_name text default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  l    leads%rowtype;
  nm   text;
  cid  bigint;
  who  text;
begin
  if not is_admin() then raise exception 'Only admins can add clients.'; end if;
  select * into l from leads where id = p_lead;
  if not found then raise exception 'Lead not found.'; end if;
  if l.client_id is not null then return l.client_id; end if;

  nm := btrim(coalesce(nullif(btrim(p_name), ''), nullif(btrim(l.project_name), ''), nullif(btrim(l.company), ''), btrim(l.contact_name)));
  if nm = '' then raise exception 'Give the client a name first.'; end if;

  select id into cid from clients where lower(name) = lower(nm) limit 1;
  if cid is null then
    insert into clients (name, properties, contact_name, contact_email, phone, active)
    values (nm,
            case when btrim(l.address) <> '' then array[btrim(l.address)] else '{}'::text[] end,
            nullif(btrim(l.contact_name), ''), nullif(lower(btrim(l.email)), ''), nullif(btrim(l.phone), ''), true)
    returning id into cid;
  end if;

  update leads set client_id = cid,
         next_steps = case when in_quickbooks then next_steps else 'Add to QuickBooks as a customer' end,
         next_step_due = case when in_quickbooks then next_step_due else (now() at time zone 'America/Phoenix')::date end
   where id = p_lead;

  select coalesce(nullif(full_name, ''), email) into who from profiles where id = auth.uid();
  insert into lead_notes (lead_id, author_id, author_name, body, automatic)
  values (p_lead, auth.uid(), coalesce(who, 'Automatic'),
          'Added to the client list as "' || nm || '" (Time Tracker and reports)', true);
  return cid;
end $$;

grant execute on function public.lead_to_client(uuid, text) to authenticated;

notify pgrst, 'reload schema';

select case
  when not exists (select 1 from information_schema.columns where table_name = 'leads' and column_name = 'next_step_due')
    or not exists (select 1 from information_schema.columns where table_name = 'lead_notes' and column_name = 'kind')
    then 'Something is missing: send a screenshot of this page'
  else 'Harmony Leads is set up'
end as result;
