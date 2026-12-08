-- Freunde, Einladungen ins Spiel und „Nochmal spielen“ mit den gleichen Leuten (Marvin, 2026-12-08).
-- 1. Freunde: per Benutzername hinzufügen, die andere Person nimmt an. Wer sich gegenseitig anfragt, ist sofort befreundet.
-- 2. Einladungen: Der Host lädt Freunde in sein Spiel ein (vor dem Start). Annehmen = direkt im Spiel, ohne Code.
-- 3. Nochmal spielen: Alle, die beim alten Spiel dabei waren, sind im neuen Spiel sofort drin (mit ihrer alten Rolle).

-- ---------------------------------------------------------------------------
-- Freunde
create table if not exists public.friendships (
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  status text not null default 'offen' check (status in ('offen', 'freunde')),
  created_at timestamptz not null default now(),
  primary key (from_user, to_user),
  check (from_user <> to_user)
);
create index if not exists friendships_to_idx on public.friendships (to_user);
alter table public.friendships enable row level security;
-- Zugriff nur über die Funktionen unten.

create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friendships
    where status = 'freunde' and ((from_user = p_a and to_user = p_b) or (from_user = p_b and to_user = p_a)));
$$;

-- Meine Freunde und offenen Anfragen. kind: 'freund', 'an_mich' (ich muss annehmen), 'von_mir' (wartet auf die andere Person).
create or replace function public.my_friends()
returns table (user_id uuid, username text, display_name text, kind text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select pr.user_id, pr.username, pr.display_name,
    case when f.status = 'freunde' then 'freund' when f.to_user = auth.uid() then 'an_mich' else 'von_mir' end,
    f.created_at
  from public.friendships f
  join public.profiles pr on pr.user_id = case when f.from_user = auth.uid() then f.to_user else f.from_user end
  where f.from_user = auth.uid() or f.to_user = auth.uid()
  order by (f.status = 'freunde'), lower(pr.display_name);
$$;

create or replace function public.add_friend(p_username text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_other uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  select user_id into v_other from public.profiles where username = lower(trim(both '@ ' from p_username));
  if v_other is null then raise exception 'Niemand mit diesem Benutzernamen gefunden.' using errcode = 'P0002'; end if;
  if v_other = auth.uid() then raise exception 'Das bist du selbst.' using errcode = 'P0001'; end if;
  if public.are_friends(auth.uid(), v_other) then return 'freunde'; end if;
  -- Hat die andere Person mich schon angefragt? Dann sind wir jetzt befreundet.
  if exists (select 1 from public.friendships where from_user = v_other and to_user = auth.uid()) then
    update public.friendships set status = 'freunde' where from_user = v_other and to_user = auth.uid();
    return 'freunde';
  end if;
  insert into public.friendships (from_user, to_user) values (auth.uid(), v_other) on conflict do nothing;
  return 'angefragt';
end; $$;

create or replace function public.respond_friend(p_user uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_accept then
    update public.friendships set status = 'freunde' where from_user = p_user and to_user = auth.uid();
  else
    delete from public.friendships where from_user = p_user and to_user = auth.uid() and status = 'offen';
  end if;
end; $$;

-- Freund entfernen oder eigene Anfrage zurückziehen.
create or replace function public.remove_friend(p_user uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.friendships
  where (from_user = auth.uid() and to_user = p_user) or (from_user = p_user and to_user = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Einladungen ins Spiel
create table if not exists public.game_invites (
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  invited_by uuid references auth.users (id) on delete set null,
  status text not null default 'offen' check (status in ('offen', 'angenommen', 'abgelehnt')),
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create index if not exists game_invites_user_idx on public.game_invites (user_id, status);
alter table public.game_invites enable row level security;

-- Host lädt Freunde ein (nur vor dem Start). Gibt die Anzahl neuer Einladungen zurück.
create or replace function public.invite_friends(p_game_id uuid, p_users uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if not public.is_game_host(p_game_id) then raise exception 'Nur der Host kann einladen.' using errcode = '42501'; end if;
  if not exists (select 1 from public.games where id = p_game_id and status in ('entwurf', 'geplant', 'lobby')) then
    raise exception 'Einladen geht nur vor dem Start.' using errcode = 'P0001';
  end if;
  with neu as (
    insert into public.game_invites (game_id, user_id, invited_by, status, created_at)
    select p_game_id, u, auth.uid(), 'offen', now() from unnest(p_users) u
    where public.are_friends(auth.uid(), u)
      and not exists (select 1 from public.participants where game_id = p_game_id and user_id = u)
    on conflict (game_id, user_id) do update set status = 'offen', created_at = now(), invited_by = excluded.invited_by
      where public.game_invites.status <> 'angenommen'
    returning 1
  ) select count(*) into v_n from neu;
  return v_n;
end; $$;

-- Wer ist eingeladen (für den Host in der Lobby)?
create or replace function public.game_invite_list(p_game_id uuid)
returns table (user_id uuid, status text)
language sql stable security definer set search_path = public as $$
  select i.user_id, i.status from public.game_invites i
  where i.game_id = p_game_id and public.is_game_host(p_game_id);
$$;

-- Meine offenen Einladungen (Startseite).
create or replace function public.my_invites()
returns table (game_id uuid, game_name text, host_name text, status text, start_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, pr.display_name, g.status, g.start_at, i.created_at
  from public.game_invites i
  join public.games g on g.id = i.game_id
  left join public.profiles pr on pr.user_id = i.invited_by
  where i.user_id = auth.uid() and i.status = 'offen' and g.status in ('entwurf', 'geplant', 'lobby')
    and not exists (select 1 from public.participants p where p.game_id = g.id and p.user_id = auth.uid())
  order by i.created_at desc;
$$;

-- Einladung annehmen (direkt im Spiel) oder ablehnen.
create or replace function public.respond_invite(p_game_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.game_invites where game_id = p_game_id and user_id = auth.uid()) then
    raise exception 'Keine Einladung gefunden.' using errcode = 'P0002';
  end if;
  if not p_accept then
    update public.game_invites set status = 'abgelehnt' where game_id = p_game_id and user_id = auth.uid();
    return;
  end if;
  perform public.assert_can_play();
  if not exists (select 1 from public.games where id = p_game_id and status in ('entwurf', 'geplant', 'lobby')) then
    raise exception 'Dieses Spiel läuft bereits. Beitreten ist nur in der Lobby möglich.' using errcode = 'P0001';
  end if;
  insert into public.participants (game_id, user_id)
  select p_game_id, auth.uid()
  where not exists (select 1 from public.participants where game_id = p_game_id and user_id = auth.uid());
  update public.game_invites set status = 'angenommen' where game_id = p_game_id and user_id = auth.uid();
  perform public.log_game_event(p_game_id, 'participant_joined');
  perform public.bump(p_game_id);
end; $$;

-- ---------------------------------------------------------------------------
-- Nochmal spielen: alle Leute des alten Spiels sind im neuen Spiel sofort dabei.
alter table public.games add column if not exists replay_of uuid references public.games (id) on delete set null;

create or replace function public.replay_with_people(p_from uuid, p_to uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if not public.is_game_host(p_to) then raise exception 'Nur der Host.' using errcode = '42501'; end if;
  if not exists (select 1 from public.participants where game_id = p_from and user_id = auth.uid()) then
    raise exception 'Du warst bei diesem Spiel nicht dabei.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.games where id = p_to and status in ('entwurf', 'geplant', 'lobby')) then
    raise exception 'Das neue Spiel läuft schon.' using errcode = 'P0001';
  end if;
  update public.games set replay_of = p_from where id = p_to;
  -- Eigene Rolle aus dem alten Spiel übernehmen.
  update public.participants n set role = o.role
  from public.participants o
  where n.game_id = p_to and n.user_id = auth.uid() and o.game_id = p_from and o.user_id = auth.uid()
    and o.role in ('spieler', 'hunter', 'zuschauer');
  with neu as (
    -- Gleich „bereit“: Sie waren schon zusammen dabei. Den Sicherheitshinweis bestätigt trotzdem jeder vor dem Vorsprung.
    insert into public.participants (game_id, user_id, role, ready)
    select p_to, o.user_id, case when o.role in ('spieler', 'hunter', 'zuschauer') then o.role else 'offen' end, true
    from public.participants o
    where o.game_id = p_from and o.user_id <> auth.uid()
      and not exists (select 1 from public.participants x where x.game_id = p_to and x.user_id = o.user_id)
    returning 1
  ) select count(*) into v_n from neu;
  perform public.log_game_event(p_to, 'replay_with_people', jsonb_build_object('from', p_from, 'count', v_n));
  perform public.bump(p_to);
  return v_n;
end; $$;

-- Das neue Spiel zu einem alten (für „Nächstes Spiel wartet“ im Ergebnis).
create or replace function public.next_game(p_game_id uuid)
returns table (id uuid, name text, status text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.status from public.games g
  where g.replay_of = p_game_id and g.status in ('entwurf', 'geplant', 'lobby')
    and exists (select 1 from public.participants p where p.game_id = g.id and p.user_id = auth.uid())
  order by g.created_at desc limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Rechte
do $$
declare f text;
begin
  foreach f in array array[
    'public.are_friends(uuid, uuid)', 'public.my_friends()', 'public.add_friend(text)', 'public.respond_friend(uuid, boolean)',
    'public.remove_friend(uuid)', 'public.invite_friends(uuid, uuid[])', 'public.game_invite_list(uuid)', 'public.my_invites()',
    'public.respond_invite(uuid, boolean)', 'public.replay_with_people(uuid, uuid)', 'public.next_game(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
