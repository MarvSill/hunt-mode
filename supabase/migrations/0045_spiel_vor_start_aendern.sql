-- Neues Spiel: von der Karte (Schritt 5) zurück zu den vorherigen Schritten.
-- Der Host kann Name und geplante Startzeit ändern, solange das Spiel noch nicht läuft.
create or replace function public.update_game_setup(p_game_id uuid, p_name text, p_start_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.games;
  v_name text := left(btrim(coalesce(p_name, '')), 60);
begin
  if not public.is_game_host(p_game_id) then
    raise exception 'Nur der Host kann das Spiel bearbeiten.' using errcode = '42501';
  end if;
  select * into g from public.games where id = p_game_id for update;
  if g.status not in ('entwurf', 'geplant', 'lobby') then
    raise exception 'Das Spiel läuft schon.' using errcode = 'P0001';
  end if;
  if v_name = '' then
    raise exception 'Das Spiel braucht einen Namen.' using errcode = 'P0001';
  end if;
  update public.games set name = v_name, start_at = p_start_at, updated_at = now() where id = p_game_id;
end;
$$;

revoke execute on function public.update_game_setup(uuid, text, timestamptz) from public, anon;
grant execute on function public.update_game_setup(uuid, text, timestamptz) to authenticated;
