-- LUDO ARENA — Tâche planifiée (Supabase uniquement : pg_cron, pg_net, Vault)
-- Tâche planifiée : game-tick chaque minute. Le secret est généré dans le Vault (aucune saisie manuelle).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret', 'LUDO ARENA game-tick');
  end if;
  if not exists (select 1 from vault.secrets where name = 'project_url') then
    perform vault.create_secret('https://erxmbsymwghmdhplzjtz.supabase.co', 'project_url', 'LUDO ARENA project URL');
  end if;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'ludo-arena-tick';
select cron.schedule('ludo-arena-tick', '* * * * *', $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/game-tick',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$cron$);

-- Vérification du secret de la tâche planifiée (stocké dans le Vault) [service]
create or replace function public.verify_cron_secret(p_secret text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_secret <> '' and p_secret = (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'), false);
$$;
revoke execute on function public.verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;
