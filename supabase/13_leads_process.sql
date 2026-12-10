-- =====================================================================
-- Harmony Leads: follow how we work. The client is now added to the
-- client list when the inspection is booked (or at Quoted or Won), and
-- the app sets the QuickBooks and invoice next steps itself, so this
-- helper no longer changes the lead's next step.
-- SQL Editor > New query > paste > Run. Safe to run again.
-- =====================================================================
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

  update leads set client_id = cid where id = p_lead;

  select coalesce(nullif(full_name, ''), email) into who from profiles where id = auth.uid();
  insert into lead_notes (lead_id, author_id, author_name, body, automatic)
  values (p_lead, auth.uid(), coalesce(who, 'Automatic'),
          'Added to the client list as "' || nm || '" (Time Tracker and reports)', true);
  return cid;
end $$;

grant execute on function public.lead_to_client(uuid, text) to authenticated;
notify pgrst, 'reload schema';
select 'Harmony Leads follows the new steps' as result;
