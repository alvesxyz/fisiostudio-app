-- Notificação de mensagens e agendamento dos lembretes.
alter table public.messages add column if not exists notified_at timestamptz;
create extension if not exists pg_cron;
create extension if not exists pg_net;
