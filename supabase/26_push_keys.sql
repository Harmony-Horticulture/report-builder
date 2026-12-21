-- =====================================================================
-- 26: Keys for phone notifications, kept in the database vault
--
-- The todo-reminders function signs each phone notification with a key
-- pair (VAPID). The public half is in js/config.js (VAPID_PUBLIC_KEY).
-- The private half is secret: it lives in the vault, and only the
-- function (service role) can read it through push_vapid_keys().
-- (Function secrets VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY work too and
-- win if both are set.)
--
-- To set it up, replace PASTE_PRIVATE_KEY_HERE with the private key that
-- goes with the public key in js/config.js, and run once. Never commit
-- the private key to the repository.
-- =====================================================================
do $v$
declare pub text := 'BELL-GpjlJJ3Oj6rLx4NiSTdWfgrQJBerFr8bH81RaY9KHcQqCu9iR5tUCETPwAXOu_4A-rxoDvKUr1qswpJpC0';
        priv text := 'PASTE_PRIVATE_KEY_HERE';
begin
  if priv = 'PASTE_PRIVATE_KEY_HERE' then raise exception 'Paste the private key first.'; end if;
  delete from vault.secrets where name in ('vapid_public_key', 'vapid_private_key');
  perform vault.create_secret(pub, 'vapid_public_key', 'Phone notifications: public key');
  perform vault.create_secret(priv, 'vapid_private_key', 'Phone notifications: private key');
end $v$;

create or replace function public.push_vapid_keys() returns table (public_key text, private_key text)
language sql stable security definer set search_path = public as $$
  select (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public_key'),
         (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key');
$$;
revoke all on function public.push_vapid_keys() from public, anon, authenticated;
grant execute on function public.push_vapid_keys() to service_role;
select 'Phone notification keys are saved' as result;
