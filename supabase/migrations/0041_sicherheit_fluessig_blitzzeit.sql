-- Rückmeldungen vom 2026-12-12
-- 1. Sicherheitshinweis: Das Spiel wartet wieder, bis alle Spieler und Hunter bestätigt haben.
--    (0038 hatte die Hülle start_game aus 0023 überschrieben; dadurch ging es sofort los.)
-- 2. Flüssiger: Standort wieder alle 5 s. Die Spiel-Engine läuft höchstens alle 4 s pro Spiel statt bei jedem Standort
--    jedes Handys; jeder Lauf liess alle Handys den ganzen Spielstand neu laden.
-- 3. Blitzjagd mit Zeitlimit: 2 × Ping-Abstand (oder speedhunt.max_minutes). Danach verfallen die übrigen Abfragen.

-- ---------------------------------------------------------------------------
-- 1. Start: Zeiten berechnen (aus 0038) ...
create or replace function public.start_game_zeiten(p_game_id uuid, p_test boolean default false)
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
revoke execute on function public.start_game_zeiten(uuid, boolean) from public, anon, authenticated;

-- ... und auf die Bestätigungen warten (aus 0023).
create or replace function public.start_game(p_game_id uuid, p_test boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res jsonb;
  v_missing int;
begin
  v_res := public.start_game_zeiten(p_game_id, p_test);
  v_missing := public.safety_missing(p_game_id);
  if v_missing > 0 then
    update public.games set paused_at = public.engine_now(p_game_id), pause_kind = 'sicherheit',
      pause_reason = 'Warten auf den Sicherheitshinweis' where id = p_game_id;
    perform public.notify(p_game_id, 'alle', null, 'safety_wait', 'Bitte Sicherheitshinweis bestätigen',
      'Der Vorsprung startet, sobald alle Spieler und Hunter den Hinweis gelesen und bestätigt haben.', '{}', 'kritisch');
    perform public.bump(p_game_id);
  end if;
  return v_res || jsonb_build_object('waiting_for_safety', v_missing);
end; $$;
revoke execute on function public.start_game(uuid, boolean) from public, anon;
grant execute on function public.start_game(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Standort (zuletzt in 0005, umbenannt in 0026)
create or replace function public.report_location_basis(p_game_id uuid, p_samples jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_p public.participants;
  g public.games;
  v_now timestamptz;
  s jsonb;
  v_last jsonb;
  v_at timestamptz;
  v_last_at timestamptz;
  v_geom extensions.geometry;
  v_battery int;
  v_warn int;
begin
  v_p := public.require_participant(p_game_id);
  select * into g from public.games where id = p_game_id;
  if g.status in ('beendet', 'archiviert') then return jsonb_build_object('stop', true); end if;
  if v_p.role in ('zuschauer') or (v_p.state in ('gefangen', 'disqualifiziert', 'aufgegeben', 'im_ziel', 'verloren')
     and not public.cfg_bool(g.config_json, 'catch', 'track_after_catch', false) and v_p.role = 'spieler') then
    return jsonb_build_object('stop', true);
  end if;
  v_now := public.engine_now(p_game_id);
  for s in select * from jsonb_array_elements(coalesce(p_samples, '[]')) order by coalesce((value ->> 'age_s')::int, 0) desc loop
    if (s ->> 'lat') is null or (s ->> 'lng') is null then continue; end if;
    v_at := v_now - make_interval(secs => least(greatest(coalesce((s ->> 'age_s')::int, 0), 0), 3600));
    v_geom := public.pt((s ->> 'lat')::double precision, (s ->> 'lng')::double precision);
    insert into public.location_samples (game_id, participant_id, at, geom, accuracy_m, speed_mps, heading, battery, is_mock)
    values (p_game_id, v_p.id, v_at, v_geom, (s ->> 'acc')::real, (s ->> 'speed')::real, (s ->> 'heading')::real,
            (s ->> 'battery')::int, coalesce((s ->> 'mock')::boolean, false));
    if v_last_at is null or v_at >= v_last_at then v_last := s; v_last_at := v_at; end if;
  end loop;
  if v_last is null then return jsonb_build_object('ok', false); end if;
  if coalesce((v_last ->> 'mock')::boolean, false) then
    perform public.notify(p_game_id, 'gm', null, 'mock_location', 'Verdacht Standort-Fälschung: ' || public.pname(v_p.id), '', '{}', 'hoch');
  end if;

  v_geom := public.pt((v_last ->> 'lat')::double precision, (v_last ->> 'lng')::double precision);
  insert into public.positions (participant_id, game_id, geom, lat, lng, accuracy_m, speed_mps, heading, at)
  values (v_p.id, p_game_id, v_geom, (v_last ->> 'lat')::double precision, (v_last ->> 'lng')::double precision,
          (v_last ->> 'acc')::real, (v_last ->> 'speed')::real, (v_last ->> 'heading')::real, v_last_at)
  on conflict (participant_id) do update set geom = excluded.geom, lat = excluded.lat, lng = excluded.lng,
    accuracy_m = excluded.accuracy_m, speed_mps = excluded.speed_mps, heading = excluded.heading, at = excluded.at, received_at = now()
  where positions.at <= excluded.at;

  v_battery := (v_last ->> 'battery')::int;
  v_warn := public.cfg_int(g.config_json, 'safety', 'battery_warn_percent', 25);
  update public.participants set last_seen_at = v_now, battery = coalesce(v_battery, battery),
    location_request_at = case when location_request_at is not null and location_request_at <= v_last_at then null else location_request_at end
  where id = v_p.id returning * into v_p;
  if v_battery is not null and v_battery <= v_warn and coalesce(v_p.battery_warned, 100) > v_warn and g.status in ('vorsprung', 'laeuft', 'finale') then
    update public.participants set battery_warned = v_battery where id = v_p.id;
    perform public.notify(p_game_id, null, v_p.id, 'battery', 'Akku niedrig (' || v_battery || ' %)', 'Powerbank anschliessen!', '{}', 'hoch');
    perform public.notify(p_game_id, 'gm', null, 'battery', 'Akku niedrig: ' || public.pname(v_p.id), v_battery || ' %', '{}', 'normal');
  elsif v_battery is not null and v_battery > v_warn + 5 then
    update public.participants set battery_warned = null where id = v_p.id;
  end if;

  if g.status in ('vorsprung', 'laeuft', 'finale') and g.paused_at is null then
    perform public.process_location(g, v_p, v_geom, (v_last ->> 'speed')::real, v_now);
    -- Höchstens alle 4 s pro Spiel, egal wie viele Handys senden (vorher bei jedem einzelnen Standort).
    if g.last_tick_at is null or g.last_tick_at <= v_now - interval '4 seconds' then
      perform public.tick_game(p_game_id);
    end if;
  end if;
  select * into v_p from public.participants where id = v_p.id;
  return jsonb_build_object('ok', true, 'request_now', v_p.location_request_at is not null,
    'interval_s', case when public.has_live_window(v_p.id, v_now) or v_p.location_request_at is not null then 5
                       else public.cfg_int(g.config_json, 'tracking', 'sample_interval_seconds', 15) end);
end; $$;
revoke execute on function public.report_location_basis(uuid, jsonb) from public, anon, authenticated;

create or replace function public.report_location(p_game_id uuid, p_samples jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res jsonb;
begin
  v_res := public.report_location_basis(p_game_id, p_samples);
  if v_res ? 'interval_s' then
    v_res := v_res || jsonb_build_object('interval_s', 5);
  end if;
  return v_res;
end; $$;
revoke execute on function public.report_location(uuid, jsonb) from public, anon;
grant execute on function public.report_location(uuid, jsonb) to authenticated;

-- Anstoss durch die Handys (zuletzt in 0005): nur, wenn die Engine länger nicht gelaufen ist.
create or replace function public.game_tick(p_game_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_game_member(p_game_id) then return; end if;
  if exists (select 1 from public.games where id = p_game_id and last_tick_at > public.engine_now(p_game_id) - interval '10 seconds') then return; end if;
  perform public.tick_game(p_game_id);
end; $$;

-- ---------------------------------------------------------------------------
-- 3. Höchstdauer einer Blitzjagd in Minuten: eingestellt, sonst 2 × Ping-Abstand.
create or replace function public.speedhunt_minutes(p_cfg jsonb)
returns int language sql immutable set search_path = public as $$
  select case when public.cfg_int(p_cfg, 'speedhunt', 'max_minutes', 0) > 0 then public.cfg_int(p_cfg, 'speedhunt', 'max_minutes', 0)
    else greatest(2, 2 * public.cfg_int(p_cfg, 'ping', 'interval_minutes', 15)) end;
$$;
revoke execute on function public.speedhunt_minutes(jsonb) from public, anon, authenticated;

-- start_speedhunt_internal (zuletzt in 0015)
create or replace function public.start_speedhunt_internal(p_game public.games, p_target uuid, p_by uuid,
  p_is_penalty boolean, p_now timestamptz, p_status text default 'laeuft')
returns public.speedhunts language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb := p_game.config_json;
  v_sh public.speedhunts;
  v_queries int := public.cfg_int(v_cfg, 'speedhunt', 'queries', 4);
  v_used int := 0;
  v_min_after int := public.cfg_int(v_cfg, 'speedhunt', 'min_minutes_after_silent_ping', 0);
  v_last timestamptz;
  v_min int := public.speedhunt_minutes(p_game.config_json);
  v_text text := public.cfg_text(v_cfg, 'speedhunt', 'announce_text', 'Blitzjagd gestartet!');
begin
  if p_status = 'laeuft' and not p_is_penalty and v_min_after > 0 then
    select last_silent_ping_at into v_last from public.participants where id = p_target;
    if v_last is not null and v_last > p_now - make_interval(mins => v_min_after) then
      v_used := 1; -- Der letzte Ping zählt als erste Abfrage
    end if;
  end if;
  insert into public.speedhunts (game_id, target_id, day_index, triggered_by, is_penalty, status, queries_total, queries_used,
                                 created_at, started_at, deadline_at)
  values (p_game.id, p_target, p_game.current_day, p_by, p_is_penalty, p_status, v_queries, v_used, p_now,
          case when p_status = 'laeuft' then p_now end,
          case when p_status = 'laeuft' then p_now + make_interval(mins => v_min) end)
  returning * into v_sh;

  if p_status = 'laeuft' then
    update public.games set last_speedhunt_target = p_target where id = p_game.id;
    perform public.notify(p_game.id, 'spieler', null, 'speedhunt_start', 'BLITZJAGD!',
      v_text || ' Einer von euch wird gejagt.', jsonb_build_object('speedhunt_id', v_sh.id), 'kritisch');
    perform public.notify(p_game.id, 'taskforce', null, 'speedhunt_start',
      case when p_is_penalty then 'Straf-Blitzjagd: ' else 'Blitzjagd: ' end || public.pname(p_target),
      v_queries - v_used || ' Abfragen, höchstens ' || v_min || ' min',
      jsonb_build_object('speedhunt_id', v_sh.id), 'kritisch');
    if public.cfg_bool(v_cfg, 'speedhunt', 'reveal_target_to_target', false) then
      perform public.notify(p_game.id, null, p_target, 'speedhunt_target', 'Du bist das Ziel!', '', '{}', 'kritisch');
    end if;
    if v_used = 1 then
      perform public.notify(p_game.id, 'taskforce', null, 'speedhunt_info', 'Ping zählt als Abfrage 1',
        'Der letzte Ping liegt weniger als ' || v_min_after || ' min zurück.', '{}', 'normal');
    end if;
  end if;
  return v_sh;
end; $$;
revoke execute on function public.start_speedhunt_internal(public.games, uuid, uuid, boolean, timestamptz, text) from public, anon, authenticated;

-- end_speedhunt (zuletzt in 0012)
create or replace function public.end_speedhunt(p_game public.games, p_sh public.speedhunts, p_reason text, p_now timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb := p_game.config_json;
  v_leo_end timestamptz;
begin
  update public.speedhunts set status = 'beendet', ended_at = p_now, end_reason = p_reason where id = p_sh.id;
  if p_sh.status <> 'laeuft' then return; end if;
  perform public.notify(p_game.id, 'alle', null, 'speedhunt_end', 'Blitzjagd beendet',
    case when p_reason = 'zeit_abgelaufen' then 'Die Zeit ist abgelaufen.' else '' end,
    jsonb_build_object('speedhunt_id', p_sh.id, 'reason', p_reason), 'normal');
  if p_reason <> 'gefangen' and public.cfg_bool(v_cfg, 'leo', 'enabled', false) then
    if public.cfg_text(v_cfg, 'leo', 'mode', 'bis_ende_naechste_volle_stunde') = 'feste_dauer' then
      v_leo_end := p_now + make_interval(mins => public.cfg_int(v_cfg, 'leo', 'duration_minutes', 60));
    else
      -- Ende der nächsten vollen Stunde: 14:20 -> 16:00 (Akzeptanztest 6).
      v_leo_end := date_trunc('hour', p_now) + interval '2 hours';
    end if;
    insert into public.active_effects (game_id, participant_id, type, starts_at, ends_at)
    values (p_game.id, p_sh.target_id, 'leo', p_now, v_leo_end);
  end if;
end; $$;
revoke execute on function public.end_speedhunt(public.games, public.speedhunts, text, timestamptz) from public, anon, authenticated;

-- speedhunt_query (zuletzt in 0012)
create or replace function public.speedhunt_query(p_speedhunt_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_sh public.speedhunts;
  g public.games;
  v_now timestamptz;
  v_gap int;
  v_id uuid;
begin
  select * into v_sh from public.speedhunts where id = p_speedhunt_id for update;
  if v_sh.id is null then raise exception 'Blitzjagd nicht gefunden.' using errcode = 'P0001'; end if;
  perform public.require_participant(v_sh.game_id, array['hunter', 'zentrale', 'gm']);
  g := public.require_running(v_sh.game_id);
  v_now := public.engine_now(g.id);
  if v_sh.status <> 'laeuft' then raise exception 'Die Blitzjagd läuft nicht.' using errcode = 'P0001'; end if;
  if v_sh.deadline_at <= v_now then raise exception 'Die Zeit der Blitzjagd ist abgelaufen.' using errcode = 'P0001'; end if;
  v_gap := public.cfg_int(g.config_json, 'speedhunt', 'query_min_gap_minutes', 0);
  if v_gap > 0 and v_sh.last_query_at > v_now - make_interval(mins => v_gap) then
    raise exception 'Nächste Abfrage erst um %.', to_char((v_sh.last_query_at + make_interval(mins => v_gap)) at time zone g.timezone, 'HH24:MI') using errcode = 'P0001';
  end if;
  v_id := public.speedhunt_query_internal(g, v_sh, v_now);
  perform public.bump(g.id);
  return v_id;
end; $$;
