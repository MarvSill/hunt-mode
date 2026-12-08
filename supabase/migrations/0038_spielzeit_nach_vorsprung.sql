-- Spielzeit beginnt erst nach dem Vorsprung (Marvin, 2026-12-08).
-- Vorher (0022): Die Spielzeit galt „alles inklusive“, der Vorsprung war ein Teil davon.
-- Jetzt: Erst läuft der Vorsprung, danach die eingestellte Spielzeit. Beispiel: 30 min Spielzeit, 3 min Vorsprung
-- = Jagd 30 min, Spiel insgesamt 33 min.
-- Laufende Spiele behalten ihre Zeiten. In allen anderen gilt die eingestellte Zahl ab jetzt als Zeit nach dem Vorsprung.

-- Länge der Jagd = eingestellte Spielzeit (zuletzt in 0022).
create or replace function public.hunt_minutes(p_cfg jsonb)
returns int language sql immutable as $$
  select greatest(5, public.cfg_int(p_cfg, 'game', 'duration_minutes', 180));
$$;

-- Start: Ende = Start + Vorsprung + Spielzeit (zuletzt in 0022).
create or replace function public.start_game(p_game_id uuid, p_test boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  g public.games;
  v_cfg jsonb;
  v_total int;
  v_head int;
  v_reveal int;
  v_z public.zones;
begin
  select * into g from public.games where id = p_game_id;
  if g.id is null then raise exception 'Spiel nicht gefunden.' using errcode = 'P0001'; end if;
  v_cfg := g.config_json;
  -- Spielzeit beginnt nach dem Vorsprung: Gesamtdauer = Vorsprung + Spielzeit.
  v_head := public.cfg_int(v_cfg, 'start', 'head_start_minutes', 0);
  v_total := v_head + greatest(5, public.cfg_int(v_cfg, 'game', 'duration_minutes', 180));

  perform public.start_game_basis(p_game_id, p_test);

  select * into g from public.games where id = p_game_id for update;
  v_reveal := least(public.cfg_int(v_cfg, 'exit', 'reveal_minutes_before_end', 20), v_total - v_head);
  update public.games set
    ends_at = start_at + make_interval(mins => v_total),
    deadline_at = start_at + make_interval(mins => v_total),
    exit_reveal_at = case when public.cfg_bool(v_cfg, 'exit', 'enabled', true)
      then start_at + make_interval(mins => v_total - v_reveal) end
  where id = p_game_id returning * into g;
  if public.shrink_every_minutes(v_cfg) > 0 then
    update public.games set state_json = state_json || jsonb_build_object('next_phase_at',
      case when public.phase_count(v_cfg) > 1 and public.phase_start(g, 2) < g.ends_at then public.phase_start(g, 2) end)
    where id = p_game_id returning * into g;
  end if;
  -- Phasen nach Spielende gibt es nicht.
  for v_z in select * from public.zones where game_id = p_game_id and kind = 'spielfeld' and day_index > public.phase_count(v_cfg) loop
    update public.zones set visible_from = 'infinity' where id = v_z.id;
  end loop;

  -- Spieler: Buchstaben A, B, C … (danach A2, B2 …); Hunter bleiben H1, H2 …
  update public.participants p set tag = chr(65 + ((n.rn - 1) % 26)::int) || case when n.rn > 26 then ((n.rn - 1) / 26 + 1)::text else '' end
  from (select id, row_number() over (order by joined_at, id) rn
        from public.participants where game_id = p_game_id and role = 'spieler') n
  where p.id = n.id;

  perform public.bump(p_game_id);
  return jsonb_build_object('hunt_start_at', g.hunt_start_at, 'ends_at', g.ends_at);
end; $$;
revoke execute on function public.start_game(uuid, boolean) from public, anon;
grant execute on function public.start_game(uuid, boolean) to authenticated;

-- Regeln in der Pause ändern: dieselbe Rechnung (zuletzt in 0023).
create or replace function public.update_game_config(p_game_id uuid, p_config jsonb, p_changes jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_change jsonb;
  g public.games;
  v_total int;
  v_head int;
  v_reveal int;
  v_paused int;
  v_ends timestamptz;
begin
  if not public.is_game_host(p_game_id) then
    raise exception 'Nur der Host kann die Regeln ändern.' using errcode = '42501';
  end if;
  select * into g from public.games where id = p_game_id for update;
  if g.status in ('entwurf', 'geplant', 'lobby') then
    update public.games
    set config_json = p_config, timezone = coalesce(p_config #>> '{game,timezone}', timezone), updated_at = now()
    where id = p_game_id;
  elsif g.status in ('vorsprung', 'laeuft', 'finale') and g.paused_at is not null and g.pause_kind = 'host' then
    v_head := public.cfg_int(p_config, 'start', 'head_start_minutes', 0);
    v_total := v_head + greatest(5, public.cfg_int(p_config, 'game', 'duration_minutes', 180));
    v_paused := coalesce((g.state_json ->> 'paused_s')::int, 0);
    v_reveal := least(public.cfg_int(p_config, 'exit', 'reveal_minutes_before_end', 20), v_total - v_head);
    v_ends := g.start_at + make_interval(mins => v_total, secs => v_paused);
    if v_ends < g.paused_at + interval '5 minutes' then
      raise exception 'Die Spielzeit ist zu kurz: es sind schon % min gespielt.',
        floor(extract(epoch from (g.paused_at - g.start_at)) / 60 - v_paused / 60.0)::int using errcode = 'P0001';
    end if;
    if g.status = 'vorsprung' and g.start_at + make_interval(mins => v_head, secs => v_paused) < g.paused_at then
      raise exception 'Der Vorsprung ist schon länger gelaufen.' using errcode = 'P0001';
    end if;
    update public.games set config_json = p_config, updated_at = now(),
      ends_at = v_ends, deadline_at = v_ends,
      hunt_start_at = case when status = 'vorsprung' then start_at + make_interval(mins => v_head, secs => v_paused) else hunt_start_at end,
      exit_reveal_at = case when exit_revealed then exit_reveal_at
        when public.cfg_bool(p_config, 'exit', 'enabled', true) then v_ends - make_interval(mins => v_reveal) end
    where id = p_game_id;
    perform public.notify(p_game_id, 'alle', null, 'config_changed', 'Regeln geändert',
      'Der Host hat während der Pause die Einstellungen angepasst. Schau unter „Regeln“ nach.', '{}', 'hoch');
  elsif g.status in ('vorsprung', 'laeuft', 'finale') then
    raise exception 'Regeln lassen sich im laufenden Spiel nur während einer Pause ändern.' using errcode = 'P0001';
  else
    raise exception 'Die Regeln lassen sich nach dem Start nicht mehr ändern.' using errcode = 'P0001';
  end if;
  for v_change in select * from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    insert into public.game_config_changes (game_id, changed_by, path, old_value, new_value)
    values (p_game_id, auth.uid(), v_change ->> 'path', v_change -> 'old', v_change -> 'new');
  end loop;
  perform public.log_game_event(p_game_id, 'config_changed', jsonb_build_object('changes', jsonb_array_length(coalesce(p_changes, '[]'::jsonb))));
  perform public.bump(p_game_id);
end; $$;
