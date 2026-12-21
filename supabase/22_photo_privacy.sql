-- =====================================================================
-- 22: Private and marketing photos (Kasey's wishlist)
--
-- 1. clients.nda: a tick on each client with a confidentiality agreement.
--    Their photos are always NDA: never in the marketing library.
-- 2. Each report item's photos are marked Harmony (fine for marketing),
--    NDA or Personal (photo_use on the item; empty = Harmony, or NDA for
--    an NDA client).
-- 3. marketing_photos: one row per report photo, kept up to date by a
--    trigger on reports. Admins see every row; a marketing login sees only
--    Harmony photos, and can open only those photo files.
-- 4. A new "marketing" role (Erin): it can sign in and open the Photo
--    library, and nothing else. is_active_user() now leaves marketing
--    logins out, so every other rule that uses it (reports, time, clients,
--    leads) shuts them out too.
--
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

alter table public.clients add column if not exists nda boolean not null default false;

-- The marketing role
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('consultant', 'technician', 'admin', 'marketing'));
alter table public.invitations drop constraint if exists invitations_role_check;
alter table public.invitations add constraint invitations_role_check check (role in ('consultant', 'technician', 'admin', 'marketing'));

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role <> 'marketing');
$$;

create or replace function public.can_see_marketing() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role in ('marketing', 'admin'));
$$;

-- The photo library
create table if not exists public.marketing_photos (
  id          uuid primary key default gen_random_uuid(),
  report_id   uuid not null references public.reports(id) on delete cascade,
  item_id     text not null default '',
  path        text not null unique,                 -- the file in report-photos
  client_id   bigint references public.clients(id) on delete set null,
  client_name text not null default '',
  property    text not null default '',
  photo_use   text not null default 'harmony' check (photo_use in ('harmony', 'nda', 'personal')),
  caption     text not null default '',
  taken_on    date,
  w           int,
  h           int,
  created_at  timestamptz not null default now()
);
create index if not exists marketing_photos_use on public.marketing_photos (photo_use, taken_on desc);

alter table public.marketing_photos enable row level security;
drop policy if exists "photos library read" on public.marketing_photos;
create policy "photos library read" on public.marketing_photos for select
  using (is_admin() or (can_see_marketing() and photo_use = 'harmony'));
grant select on public.marketing_photos to authenticated;

-- Rebuild one report's rows from its content
create or replace function public.sync_report_photos(p_report uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reports%rowtype; sec jsonb; it jsonb; ph jsonb; nda boolean; use text; cap text;
begin
  delete from marketing_photos where report_id = p_report;
  select * into r from reports where id = p_report;
  if not found then return; end if;
  select coalesce(c.nda, false) into nda from clients c where c.id = r.client_id;
  nda := coalesce(nda, false);
  for sec in select * from jsonb_array_elements(coalesce(r.sections, '[]'::jsonb)) loop
    for it in select * from jsonb_array_elements(coalesce(r.content -> (sec->>'key') -> 'items', '[]'::jsonb)) loop
      use := case when nda then 'nda' else coalesce(nullif(it->>'photo_use', ''), 'harmony') end;
      if use not in ('harmony', 'nda', 'personal') then use := 'harmony'; end if;
      cap := left(split_part(btrim(coalesce(nullif(it->>'text', ''), it->>'note', '')), E'\n', 1), 200);
      for ph in select * from jsonb_array_elements(
          (case when jsonb_typeof(it->'photo') = 'object' then jsonb_build_array(it->'photo') else '[]'::jsonb end)
          || (case when jsonb_typeof(it->'more') = 'array' then it->'more' else '[]'::jsonb end)) loop
        continue when coalesce(ph->>'path', '') = '';
        insert into marketing_photos (report_id, item_id, path, client_id, client_name, property, photo_use, caption, taken_on, w, h)
        values (r.id, coalesce(it->>'id', ''), ph->>'path', r.client_id, r.client_name, r.property, use, cap,
                coalesce(nullif(it->>'date', '')::date, r.report_date), nullif(ph->>'w', '')::numeric::int, nullif(ph->>'h', '')::numeric::int)
        on conflict (path) do update set report_id = excluded.report_id, item_id = excluded.item_id, photo_use = excluded.photo_use,
          caption = excluded.caption, client_id = excluded.client_id, client_name = excluded.client_name, property = excluded.property;
      end loop;
    end loop;
  end loop;
end $$;

create or replace function public.reports_photo_library() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sync_report_photos(new.id);
  return new;
end $$;
drop trigger if exists reports_photo_library on public.reports;
create trigger reports_photo_library after insert or update of content, client_id, sections on public.reports
  for each row execute function public.reports_photo_library();

-- Ticking or unticking NDA on a client updates that client's photos
create or replace function public.clients_nda_photos() returns trigger
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  for rid in select id from reports where client_id = new.id loop
    perform sync_report_photos(rid);
  end loop;
  return new;
end $$;
drop trigger if exists clients_nda_photos on public.clients;
create trigger clients_nda_photos after update of nda on public.clients
  for each row when (old.nda is distinct from new.nda) execute function public.clients_nda_photos();

-- Marketing logins can open only the Harmony photo files
do $outer$
begin
  execute $q$drop policy if exists "report photos marketing read" on storage.objects$q$;
  execute $q$create policy "report photos marketing read" on storage.objects for select to authenticated
  using (bucket_id = 'report-photos' and can_see_marketing()
         and exists (select 1 from public.marketing_photos m where m.path = name and m.photo_use = 'harmony'))$q$;
exception when others then
  raise warning 'The marketing photo rule was not set up: %', sqlerrm;
end
$outer$;

-- Fill the library from every report so far
do $$
declare rid uuid;
begin
  for rid in select id from reports loop
    perform sync_report_photos(rid);
  end loop;
end $$;

select photo_use, count(*) from marketing_photos group by photo_use;
