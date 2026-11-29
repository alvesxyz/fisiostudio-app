-- FisioStudio app: esquema, RLS e armazenamento.
-- Princípios: minimização (sem diagnóstico), RLS em todas as tabelas,
-- utente só vê as suas linhas; fisioterapeuta (role='physio') vê os da clínica.

create extension if not exists pgcrypto;

do $$ begin
  create type public.user_role as enum ('patient','physio');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.appt_status as enum ('requested','confirmed','declined','cancelled','attended','missed');
exception when duplicate_object then null; end $$;

-- Perfis --------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role public.user_role not null default 'patient',
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone text check (phone is null or char_length(phone) <= 20),
  consent_version text,
  consent_at timestamptz,
  must_change_password boolean not null default false,
  reminder_time time default '18:00',
  email_reminders boolean not null default true,
  push_reminders boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function public.is_physio()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'physio');
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, must_change_password)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          coalesce((new.raw_user_meta_data->>'must_change_password')::boolean, false))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Exercícios (biblioteca da clínica) -----------------------------------
create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  instructions text not null default '' check (char_length(instructions) <= 2000),
  video_path text,           -- caminho no bucket privado exercise-videos
  video_url text,            -- alternativa: link externo (ex.: vídeo não listado)
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

-- Programas -----------------------------------------------------------
create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles on delete cascade,
  physio_id uuid references public.profiles on delete set null,
  title text not null default 'Programa de exercícios' check (char_length(title) <= 120),
  start_date date not null default current_date,
  end_date date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists programs_patient_idx on public.programs (patient_id);

create table if not exists public.program_items (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs on delete cascade,
  exercise_id uuid not null references public.exercises on delete restrict,
  sets smallint check (sets between 1 and 20),
  reps smallint check (reps between 1 and 200),
  duration_sec smallint check (duration_sec between 5 and 3600),
  days_of_week smallint[] not null default '{1,2,3,4,5,6,7}', -- 1=segunda ... 7=domingo
  note text check (char_length(note) <= 300),
  position smallint not null default 0
);
create index if not exists items_program_idx on public.program_items (program_id);

-- Registo de conclusão --------------------------------------------------
create table if not exists public.completions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.program_items on delete cascade,
  patient_id uuid not null references public.profiles on delete cascade,
  done_on date not null,
  done_at timestamptz not null default now(),
  unique (item_id, done_on)
);
create index if not exists completions_patient_idx on public.completions (patient_id, done_on);

-- Consultas -----------------------------------------------------------
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles on delete cascade,
  starts_at timestamptz,             -- definido/confirmado pela clínica
  preferred text check (char_length(preferred) <= 200), -- preferência do utente (dias/horas)
  service text check (char_length(service) <= 80),
  status public.appt_status not null default 'requested',
  reminded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists appts_patient_idx on public.appointments (patient_id, starts_at);

-- Mensagens -----------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles on delete cascade, -- conversa
  sender_id uuid references public.profiles on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_patient_idx on public.messages (patient_id, created_at);

-- Notificações push ----------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Registo de lembretes de exercício enviados (evita repetir no mesmo dia)
create table if not exists public.reminder_log (
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null,
  sent_on date not null,
  primary key (user_id, kind, sent_on)
);

-- RLS -----------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.exercises enable row level security;
alter table public.programs enable row level security;
alter table public.program_items enable row level security;
alter table public.completions enable row level security;
alter table public.appointments enable row level security;
alter table public.messages enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_log enable row level security;

-- Privilégios por coluna: o utente não pode mudar o seu papel.
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone, consent_version, consent_at, must_change_password,
              reminder_time, email_reminders, push_reminders, last_seen_at)
  on public.profiles to authenticated;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_physio());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_physio())
  with check (id = auth.uid() or public.is_physio());

drop policy if exists exercises_select on public.exercises;
create policy exercises_select on public.exercises for select to authenticated using (true);
drop policy if exists exercises_write on public.exercises;
create policy exercises_write on public.exercises for all to authenticated
  using (public.is_physio()) with check (public.is_physio());

drop policy if exists programs_select on public.programs;
create policy programs_select on public.programs for select to authenticated
  using (patient_id = auth.uid() or public.is_physio());
drop policy if exists programs_write on public.programs;
create policy programs_write on public.programs for all to authenticated
  using (public.is_physio()) with check (public.is_physio());

drop policy if exists items_select on public.program_items;
create policy items_select on public.program_items for select to authenticated
  using (public.is_physio() or exists (
    select 1 from public.programs p where p.id = program_id and p.patient_id = auth.uid()));
drop policy if exists items_write on public.program_items;
create policy items_write on public.program_items for all to authenticated
  using (public.is_physio()) with check (public.is_physio());

drop policy if exists completions_select on public.completions;
create policy completions_select on public.completions for select to authenticated
  using (patient_id = auth.uid() or public.is_physio());
drop policy if exists completions_insert on public.completions;
create policy completions_insert on public.completions for insert to authenticated
  with check (patient_id = auth.uid() and exists (
    select 1 from public.program_items i join public.programs p on p.id = i.program_id
    where i.id = item_id and p.patient_id = auth.uid() and p.active));
drop policy if exists completions_delete on public.completions;
create policy completions_delete on public.completions for delete to authenticated
  using (patient_id = auth.uid());

drop policy if exists appts_select on public.appointments;
create policy appts_select on public.appointments for select to authenticated
  using (patient_id = auth.uid() or public.is_physio());
drop policy if exists appts_insert on public.appointments;
create policy appts_insert on public.appointments for insert to authenticated
  with check ((patient_id = auth.uid() and status = 'requested' and starts_at is null) or public.is_physio());
drop policy if exists appts_update on public.appointments;
create policy appts_update on public.appointments for update to authenticated
  using (public.is_physio()) with check (public.is_physio());

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (patient_id = auth.uid() or public.is_physio());
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and (patient_id = auth.uid() or public.is_physio()));

drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- reminder_log: só o serviço (service_role) escreve; sem políticas para utilizadores.

-- Funções para ações limitadas do utente -----------------------------------
create or replace function public.cancel_appointment(appt uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.appointments set status = 'cancelled'
  where id = appt and patient_id = auth.uid() and status in ('requested','confirmed');
  if not found then raise exception 'Consulta não encontrada ou não pode ser cancelada'; end if;
end $$;

create or replace function public.mark_messages_read(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if conv <> auth.uid() and not public.is_physio() then raise exception 'Sem acesso'; end if;
  update public.messages set read_at = now()
  where patient_id = conv and read_at is null and sender_id is distinct from auth.uid();
end $$;

-- Adesão semanal por utente (para o painel da fisioterapeuta)
create or replace function public.weekly_adherence(week_start date)
returns table (patient_id uuid, full_name text, planned int, done int, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  with days as (select (week_start + i) as d, extract(isodow from week_start + i)::int as dow
                from generate_series(0,6) i),
  plan as (
    select p.patient_id, count(*)::int as planned
    from public.programs p join public.program_items it on it.program_id = p.id
    join days on days.dow = any(it.days_of_week)
    where p.active and days.d >= p.start_date and (p.end_date is null or days.d <= p.end_date)
    group by p.patient_id),
  done as (
    select c.patient_id, count(*)::int as done from public.completions c
    where c.done_on between week_start and week_start + 6 group by c.patient_id)
  select pr.id, pr.full_name, coalesce(plan.planned,0), coalesce(done.done,0), pr.last_seen_at
  from public.profiles pr
  left join plan on plan.patient_id = pr.id
  left join done on done.patient_id = pr.id
  where pr.role = 'patient' and public.is_physio()
  order by pr.full_name;
$$;

revoke execute on function public.weekly_adherence(date) from anon;
revoke execute on function public.cancel_appointment(uuid) from anon;
revoke execute on function public.mark_messages_read(uuid) from anon;

-- Armazenamento de vídeos (privado) ---------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-videos', 'exercise-videos', false, 104857600, array['video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;

drop policy if exists videos_read on storage.objects;
create policy videos_read on storage.objects for select to authenticated
  using (bucket_id = 'exercise-videos');
drop policy if exists videos_write on storage.objects;
create policy videos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'exercise-videos' and public.is_physio());
drop policy if exists videos_update on storage.objects;
create policy videos_update on storage.objects for update to authenticated
  using (bucket_id = 'exercise-videos' and public.is_physio());
drop policy if exists videos_delete on storage.objects;
create policy videos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exercise-videos' and public.is_physio());
