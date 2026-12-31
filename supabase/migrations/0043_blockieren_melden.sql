-- Blockieren und Melden (verlangt von Google Play und Apple für Apps mit Chat).
-- Blockieren: Nachrichten dieser Person werden dir nicht mehr angezeigt, eine Freundschaft wird beendet,
-- und sie kann dir keine Freundschaftsanfrage mehr schicken. Melden: die Nachricht wird mit Grund gespeichert;
-- der Betreiber sieht Meldungen in der Datenbank (Tabelle reports).

create table if not exists public.user_blocks (
  blocker uuid not null references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
alter table public.user_blocks enable row level security;
drop policy if exists "Blockieren: eigene" on public.user_blocks;
create policy "Blockieren: eigene" on public.user_blocks for select to authenticated using (blocker = auth.uid());

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter uuid references auth.users (id) on delete set null,
  reported_user uuid references auth.users (id) on delete set null,
  message_id bigint,
  game_id uuid,
  group_id uuid,
  reason text not null check (char_length(reason) between 1 and 60),
  note text check (note is null or char_length(note) <= 500),
  body text,
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
-- Keine Leserechte für Nutzer: nur der Betreiber sieht Meldungen.

create or replace function public.block_user(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'Du kannst dich nicht selbst blockieren.' using errcode = 'P0001'; end if;
  insert into public.user_blocks (blocker, blocked) values (auth.uid(), p_user) on conflict do nothing;
  delete from public.friendships
    where (from_user = auth.uid() and to_user = p_user) or (from_user = p_user and to_user = auth.uid());
end; $$;

create or replace function public.unblock_user(p_user uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.user_blocks where blocker = auth.uid() and blocked = p_user;
$$;

-- Blockierte Personen mit Anzeigename (für die Liste im Profil).
create or replace function public.my_blocks()
returns table (user_id uuid, display_name text, username text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.blocked, coalesce(p.display_name, '?'), coalesce(p.username, ''), b.created_at
  from public.user_blocks b left join public.profiles p on p.user_id = b.blocked
  where b.blocker = auth.uid() order by b.created_at desc;
$$;

create or replace function public.report_message(p_message_id bigint, p_reason text, p_note text default null, p_block boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  m public.messages;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  select * into m from public.messages where id = p_message_id;
  if m.id is null or not public.can_see_message(m) then raise exception 'Nachricht nicht gefunden.' using errcode = 'P0001'; end if;
  insert into public.reports (reporter, reported_user, message_id, game_id, group_id, reason, note, body)
  values (auth.uid(), m.sender_id, m.id, m.game_id, m.group_id, left(trim(p_reason), 60), nullif(left(trim(coalesce(p_note, '')), 500), ''), m.body);
  if p_block and m.sender_id is not null and m.sender_id <> auth.uid() then perform public.block_user(m.sender_id); end if;
end; $$;

-- Freundschaftsanfragen zwischen blockierten Personen verhindern.
create or replace function public.block_friend_requests()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.user_blocks
             where (blocker = new.from_user and blocked = new.to_user) or (blocker = new.to_user and blocked = new.from_user)) then
    raise exception 'Diese Person kann dir keine Anfrage schicken.' using errcode = 'P0001';
  end if;
  return new;
end; $$;
drop trigger if exists friendships_block on public.friendships;
create trigger friendships_block before insert on public.friendships for each row execute function public.block_friend_requests();

revoke all on function public.block_user(uuid), public.unblock_user(uuid), public.my_blocks(), public.report_message(bigint, text, text, boolean) from public, anon;
grant execute on function public.block_user(uuid), public.unblock_user(uuid), public.my_blocks(), public.report_message(bigint, text, text, boolean) to authenticated;
revoke all on function public.block_friend_requests() from public, anon, authenticated;
