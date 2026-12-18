-- =====================================================================
-- Vendor estimates board and Redo Project reports (Kasey's wishlist)
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. It is safe to run again.
--
-- 1. vendor_estimates: one row per vendor estimate, from Needed to Done.
--    A punch list item with a vendor under "Vendor estimate" adds a row on
--    its own (see the trigger below); the office can also add one by hand.
--    Admins only, because estimates carry amounts.
-- 2. estimate-files: a private storage folder for the estimate PDFs.
-- 3. A "Redo Project" report type: one report for a whole redo project
--    (for example the Casa Feliz front entry), photo then timing then task,
--    with who does each item.
-- Billable, No charge or Recommendation only lives on each punch list item
-- in the report itself, so it needs no table.
-- =====================================================================

create table if not exists public.vendor_estimates (
  id              uuid primary key default gen_random_uuid(),
  client_id       bigint references public.clients(id) on delete set null,
  report_id       uuid references public.reports(id) on delete set null,
  item_key        text unique,                       -- the punch list item (its first id when carried over)
  title           text not null default '',
  vendor          text not null default '',
  stage           text not null default 'needed'
                  check (stage in ('needed','asked','received','to_consultant','to_client','approved','scheduled','done','declined','not_needed')),
  stage_dates     jsonb not null default '{}'::jsonb, -- {"asked":"2026-12-18", ...}
  amount          numeric(12,2),
  billing         text not null default '',          -- billable | nb | rec
  consultant      text not null default '',
  scheduled_for   date,
  file_path       text,
  file_name       text,
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by_name text
);
create index if not exists vendor_estimates_client on public.vendor_estimates (client_id);
create index if not exists vendor_estimates_stage on public.vendor_estimates (stage);

alter table public.vendor_estimates enable row level security;
drop policy if exists "vendor estimates admin" on public.vendor_estimates;
create policy "vendor estimates admin" on public.vendor_estimates for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.vendor_estimates to authenticated;

-- A punch list item marked "Vendor estimate: <vendor>" lands on the board.
-- Changing the vendor or the task updates the card while it is still at
-- Needed; clearing the vendor at Needed marks the card Not needed.
create or replace function public.sync_vendor_estimates() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sec jsonb; it jsonb; k text; v text; t text;
begin
  for sec in select * from jsonb_array_elements(coalesce(new.sections, '[]'::jsonb)) loop
    continue when sec->>'kind' is distinct from 'punchlist';
    for it in select * from jsonb_array_elements(coalesce(new.content -> (sec->>'key') -> 'items', '[]'::jsonb)) loop
      k := coalesce(nullif(it->>'from', ''), it->>'id');
      continue when k is null;
      v := btrim(coalesce(it->>'est_vendor', ''));
      t := left(split_part(btrim(coalesce(it->>'text', '')), E'\n', 1), 200);
      if v <> '' then
        insert into vendor_estimates (client_id, report_id, item_key, title, vendor, billing, consultant, stage_dates, updated_by_name)
        values (new.client_id, new.id, k, t, v, coalesce(it->>'bill', ''), coalesce(it->>'assigned', ''),
                jsonb_build_object('needed', current_date), 'From the report')
        on conflict (item_key) do update
          set report_id = excluded.report_id,
              title     = excluded.title,
              billing   = excluded.billing,
              vendor    = case when vendor_estimates.stage in ('needed','not_needed') then excluded.vendor else vendor_estimates.vendor end,
              stage     = case when vendor_estimates.stage = 'not_needed' then 'needed' else vendor_estimates.stage end,
              updated_at = now();
      else
        update vendor_estimates set stage = 'not_needed', updated_at = now()
         where item_key = k and stage = 'needed';
      end if;
    end loop;
  end loop;
  return new;
end $$;

drop trigger if exists reports_vendor_estimates on public.reports;
create trigger reports_vendor_estimates after insert or update of content on public.reports
  for each row execute function public.sync_vendor_estimates();

-- Estimate files (PDFs and photos), admins only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('estimate-files', 'estimate-files', false, 20971520,
        array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;
drop policy if exists "estimate files read" on storage.objects;
drop policy if exists "estimate files add" on storage.objects;
drop policy if exists "estimate files delete" on storage.objects;
create policy "estimate files read" on storage.objects for select using (bucket_id = 'estimate-files' and is_admin());
create policy "estimate files add" on storage.objects for insert with check (bucket_id = 'estimate-files' and is_admin());
create policy "estimate files delete" on storage.objects for delete using (bucket_id = 'estimate-files' and is_admin());

-- The Redo Project report type
insert into public.report_types (name, description, sort_order, sections)
select 'Redo Project',
       'One report for a whole redo project (for example a front entry or a backyard): photo, timing and task for each item, who does it, billable or not, and any vendor estimate.',
       4,
       '[
         {"key":"scope","title":"Project Overview","kind":"notes","help":"What the project is, why we are doing it and the timing for the whole job."},
         {"key":"punch","title":"Project Items","kind":"punchlist","help":"One line per task: photo, when, what, who does it, billable or not, and the vendor if an estimate is needed."},
         {"key":"next","title":"Next Steps","kind":"notes","help":"Optional: what happens next and anything the client needs to approve."}
       ]'::jsonb
where not exists (select 1 from public.report_types where name = 'Redo Project');

select 'Vendor estimates and Redo Project reports are set up' as result;
