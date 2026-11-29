-- Lembretes: chama a Edge Function send-reminders de 15 em 15 minutos.
-- ANTES de aplicar, guarde o segredo no Vault (o mesmo valor do segredo CRON_SECRET da função):
--   select vault.create_secret('<valor-aleatório-longo>', 'cron_secret');
-- e troque <PROJECT_REF> pelo identificador do projeto Supabase.
select cron.unschedule('fisio-reminders') where exists (select 1 from cron.job where jobname = 'fisio-reminders');
select cron.schedule('fisio-reminders', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb)
$$);
