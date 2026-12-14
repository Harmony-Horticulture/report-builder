-- Applied to the live project on 2026-12-14.
-- Flower planner: photos of each bed and pot on a client's property map.
-- A private storage folder only admins can use, like the lead photos.
-- The map itself (pins, view) is saved inside each flower job, so no table changes.
-- Safe to run again.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('flower-photos', 'flower-photos', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "flower photos read" on storage.objects;
drop policy if exists "flower photos add" on storage.objects;
drop policy if exists "flower photos delete" on storage.objects;
create policy "flower photos read" on storage.objects for select using (bucket_id = 'flower-photos' and is_admin());
create policy "flower photos add" on storage.objects for insert with check (bucket_id = 'flower-photos' and is_admin());
create policy "flower photos delete" on storage.objects for delete using (bucket_id = 'flower-photos' and is_admin());
select 'Flower photos are set up' as result;
