-- =====================================================================
-- 15: one email per owner sitting for approvals
-- When an owner approves or declines items in the client portal, the
-- consultant, Kasey and accounting get ONE email listing every answer
-- (Approved / Declined, with notes), not one email per item.
--   * The email goes as soon as nothing on that report is still waiting.
--   * Otherwise it goes once the owner has been quiet for 10 minutes
--     (a check runs every 5 minutes and calls client-portal "digest").
-- Run once in the SQL editor. Needs pg_cron and pg_net (already on for
-- the receipt digest). Makes its own random vault secret
-- 'approval_digest_key' so only the check can call "digest".
-- =====================================================================
alter table public.report_approvals add column if not exists notified_at timestamptz;
-- Answers made before this change were already emailed one by one
update public.report_approvals set notified_at = decided_at where notified_at is null;
-- client-portal (service role) marks answers as emailed
grant update (notified_at) on public.report_approvals to service_role;

create or replace function public.portal_decide(p_report uuid, p_item text, p_decision text, p_note text, p_item_text text)
returns void language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if not exists (select 1 from portal_reports() pr where pr.id = p_report) then
    raise exception 'Report not found.';
  end if;
  if coalesce(p_item, '') = '' or length(p_item) > 80 then raise exception 'Item not found.'; end if;
  if coalesce(p_decision, '') = '' then
    delete from report_approvals where report_id = p_report and item_id = p_item;
    return;
  end if;
  if p_decision not in ('approved', 'declined') then raise exception 'Choose approve or decline.'; end if;
  select coalesce(nullif(cl.full_name, ''), cl.email) into who from client_logins cl where cl.user_id = auth.uid() and cl.active limit 1;
  insert into report_approvals (report_id, item_id, item_text, decision, note, decided_by, decided_name, decided_at, notified_at)
  values (p_report, p_item, left(coalesce(p_item_text, ''), 500), p_decision, left(btrim(coalesce(p_note, '')), 1000), auth.uid(), coalesce(who, ''), now(), null)
  on conflict (report_id, item_id) do update
    set decision = excluded.decision, note = excluded.note, item_text = excluded.item_text,
        decided_by = excluded.decided_by, decided_name = excluded.decided_name, decided_at = now(), notified_at = null;
end $$;
revoke all on function public.portal_decide(uuid, text, text, text, text) from public, anon;
grant execute on function public.portal_decide(uuid, text, text, text, text) to authenticated;

-- The key the 5-minute check sends; only client-portal (service role) can test it
do $v$ begin
  if not exists (select 1 from vault.secrets where name = 'approval_digest_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'approval_digest_key', 'client-portal approval summary check');
  end if;
end $v$;
create or replace function public.approval_digest_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_key, '') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'approval_digest_key' and decrypted_secret = p_key);
$$;
revoke all on function public.approval_digest_key_ok(text) from public, anon, authenticated;
grant execute on function public.approval_digest_key_ok(text) to service_role;

-- Every 5 minutes: send the summary for owners who stopped answering
select cron.unschedule('approval-digest') where exists (select 1 from cron.job where jobname = 'approval-digest');
select cron.schedule('approval-digest', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://toqirqxhlisnvggxshxz.supabase.co/functions/v1/client-portal',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-digest-key', (select decrypted_secret from vault.decrypted_secrets where name = 'approval_digest_key')),
    body := '{"action":"digest","app_url":"https://harmony-horticulture.github.io/report-builder/"}'::jsonb
  )
  where exists (select 1 from public.report_approvals where notified_at is null and decided_at < now() - interval '10 minutes');
$job$);

notify pgrst, 'reload schema';
select 'Approval summary emails are set up' as result;
