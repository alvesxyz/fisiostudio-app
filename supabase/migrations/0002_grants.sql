-- Privilégios de tabela para utilizadores autenticados (o RLS filtra as linhas).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.exercises, public.programs, public.program_items,
  public.completions, public.appointments, public.messages, public.push_subscriptions to authenticated;
grant select on public.profiles to authenticated;
-- Perfis: só estas colunas podem ser alteradas (o papel nunca).
revoke update on public.profiles from authenticated;
grant update (full_name, phone, consent_version, consent_at, must_change_password,
              reminder_time, email_reminders, push_reminders, last_seen_at)
  on public.profiles to authenticated;
-- Utentes não alteram consultas nem mensagens diretamente (usam funções); o RLS já o impede.
grant execute on function public.is_physio(), public.cancel_appointment(uuid),
  public.mark_messages_read(uuid), public.weekly_adherence(date) to authenticated;
-- Anónimo: sem acesso a dados.
revoke all on all tables in schema public from anon;
