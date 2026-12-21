-- =====================================================================
-- 27: A link to each client's Google Drive folder
--
-- clients.drive_folder_url: the client's folder in 1 HHC Clients. The app
-- fills it in the first time a report for that client is saved to Drive,
-- and admins can paste or change it on Reports > Clients. Anyone signed
-- in sees it as "Drive folder" on the client's report and program pages.
--
-- set_client_drive_folder() lets any active teammate (not just admins)
-- record the link after a report saves, and only a drive.google.com link.
--
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

alter table public.clients add column if not exists drive_folder_url text;

create or replace function public.set_client_drive_folder(cid bigint, url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  if url is not null and url !~ '^https://drive\.google\.com/' then raise exception 'That is not a Google Drive link.'; end if;
  update clients set drive_folder_url = nullif(trim(url), '') where id = cid;
end $$;
revoke all on function public.set_client_drive_folder(bigint, text) from public, anon;
grant execute on function public.set_client_drive_folder(bigint, text) to authenticated;

-- Fill in from reports already saved to Drive (the newest for each client)
update public.clients c set drive_folder_url = x.url
from (
  select distinct on (client_id) client_id, content->'_drive'->>'folder_url' as url
  from public.reports
  where client_id is not null and content->'_drive'->>'folder_url' like 'https://drive.google.com/%'
  order by client_id, updated_at desc
) x
where x.client_id = c.id and c.drive_folder_url is null;
