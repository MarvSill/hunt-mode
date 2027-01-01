-- Fang melden ohne Abstand, zweite Meldung mit GPS-Prüfung, Gefangene schauen zu.
-- 1. "Fang melden" geht immer, egal wie weit Hunter und Spieler auseinander sind. Der Spieler entscheidet: Ja = gefangen, Nein = kein Fang.
-- 2. Meldet derselbe Hunter denselben Spieler kurz nach einem Nein noch einmal (20 s, weil die App das Nein erst
--    nach ein paar Sekunden anzeigt) und der Spieler sagt wieder Nein, entscheidet der GPS-Abstand: höchstens 8 m
--    (beide Standorte höchstens 20 s alt). Sonst kein Fang.
-- 3. Ohne Antwort entscheidet wie bisher der GPS-Abstand (in tick_game).
-- 4. Gefangene (und wer aufgegeben hat) sehen das Spiel bis zum Ende wie Zuschauer.

alter table public.catches add column if not exists nachfrage boolean not null default false;
alter table public.catches add column if not exists decided_at timestamptz;

-- Zuletzt in 0005_aktionen.sql: ohne "GPS-Abstand zu gross".
create or replace function public.register_catch(g public.games, p_hunter public.participants, p_runner public.participants,
  p_method text, p_lat double precision, p_lng double precision, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_cfg jsonb := g.config_json;
  v_block text;
  v_rpos public.positions;
  v_dist double precision;
  v_id uuid;
  v_again boolean;
begin
  v_block := public.catch_blocked_reason(g, p_runner, p_now);
  if v_block is not null then raise exception '%', v_block using errcode = 'P0001'; end if;
  if exists (select 1 from public.catches where runner_id = p_runner.id and status = 'wartet_auf_bestaetigung') then
    raise exception 'Der Fang ist schon gemeldet. Warte auf die Antwort.' using errcode = 'P0001';
  end if;
  -- Abstand nur merken (für den Verlauf), nicht prüfen.
  select * into v_rpos from public.positions where participant_id = p_runner.id;
  if p_lat is not null and v_rpos.participant_id is not null then
    v_dist := public.dist_m(public.pt(p_lat, p_lng), v_rpos.geom);
  end if;
  v_again := exists (select 1 from public.catches
    where runner_id = p_runner.id and hunter_id = p_hunter.id and status = 'abgelehnt' and reason = 'Vom Spieler abgelehnt'
      and decided_at >= now() - interval '20 seconds');
  insert into public.catches (game_id, runner_id, hunter_id, at, lat, lng, method, distance_m, status, expires_at, nachfrage)
  values (g.id, p_runner.id, p_hunter.id, p_now, p_lat, p_lng, p_method, v_dist,
    case when p_method = 'touch_confirm' then 'wartet_auf_bestaetigung' else 'gueltig' end,
    case when p_method = 'touch_confirm' then p_now + make_interval(secs => public.cfg_int(v_cfg, 'catch', 'confirm_seconds', 60)) end,
    v_again)
  returning id into v_id;
  if p_method = 'touch_confirm' then
    perform public.notify(g.id, null, p_runner.id, 'catch_confirm',
      case when v_again then 'Wurdest du doch gefangen?' else 'Wurdest du gefangen?' end,
      case when v_again then public.pname(p_hunter.id) || ' meldet den Fang noch einmal. Sagst du wieder Nein, entscheidet der GPS-Abstand.'
           else public.pname(p_hunter.id) || ' meldet einen Fang. Bitte bestätigen.' end,
      jsonb_build_object('catch_id', v_id, 'again', v_again), 'kritisch');
  else
    perform public.apply_catch(g, v_id, p_now);
  end if;
  perform public.bump(g.id);
  return jsonb_build_object('catch_id', v_id, 'status', (select status from public.catches where id = v_id),
    'runner', public.pname(p_runner.id), 'again', v_again);
end; $$;

-- Zuletzt in 0031_fangen_nur_melden.sql: zweites Nein -> GPS entscheidet (höchstens 8 m).
create or replace function public.catch_respond(p_catch_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_c public.catches;
  v_me public.participants;
  g public.games;
  v_rp public.positions;
  v_hp public.positions;
  v_dist double precision;
begin
  select * into v_c from public.catches where id = p_catch_id;
  if v_c.id is null then raise exception 'Fang nicht gefunden.' using errcode = 'P0001'; end if;
  v_me := public.require_participant(v_c.game_id);
  g := public.require_running(v_c.game_id, true);
  if v_c.status <> 'wartet_auf_bestaetigung' then raise exception 'Schon entschieden.' using errcode = 'P0001'; end if;
  if v_me.id <> v_c.runner_id then raise exception 'Nur die gefangene Person.' using errcode = '42501'; end if;
  update public.catches set decided_at = now() where id = v_c.id;
  if p_accept then
    perform public.apply_catch(g, v_c.id, public.engine_now(g.id));
  elsif v_c.nachfrage then
    select * into v_rp from public.positions where participant_id = v_c.runner_id and received_at >= now() - interval '20 seconds';
    select * into v_hp from public.positions where participant_id = v_c.hunter_id and received_at >= now() - interval '20 seconds';
    if v_rp.participant_id is not null and v_hp.participant_id is not null then
      v_dist := public.dist_m(v_rp.geom, v_hp.geom);
    end if;
    if v_dist is not null and v_dist <= 8 then
      update public.catches set distance_m = v_dist, reason = 'GPS: ' || round(v_dist) || ' m' where id = v_c.id;
      perform public.apply_catch(g, v_c.id, public.engine_now(g.id));
      perform public.notify(g.id, null, v_c.runner_id, 'catch_gps', 'Fang zählt',
        'Der GPS-Abstand war ' || round(v_dist) || ' m. Du bist gefangen.', '{}', 'kritisch');
      perform public.notify(g.id, null, v_c.hunter_id, 'catch_gps', 'Fang zählt',
        'GPS-Abstand ' || round(v_dist) || ' m: ' || public.pname(v_c.runner_id) || ' ist gefangen.', '{}', 'hoch');
    else
      update public.catches set status = 'abgelehnt', distance_m = v_dist, expires_at = null,
        reason = case when v_dist is null then 'GPS: kein aktueller Standort' else 'GPS: ' || round(v_dist) || ' m' end
      where id = v_c.id;
      perform public.notify(g.id, null, v_c.hunter_id, 'catch_rejected', 'Kein Fang',
        case when v_dist is null then 'Kein aktueller Standort, der Abstand konnte nicht geprüft werden.'
             else 'GPS-Abstand ' || round(v_dist) || ' m (höchstens 8 m).' end, '{}', 'hoch');
      perform public.notify(g.id, null, v_c.runner_id, 'catch_gps', 'Kein Fang',
        case when v_dist is null then 'Der Abstand konnte nicht geprüft werden. Du bist weiter im Spiel.'
             else 'Der GPS-Abstand war ' || round(v_dist) || ' m. Du bist weiter im Spiel.' end, '{}', 'hoch');
    end if;
  else
    update public.catches set status = 'abgelehnt', reason = 'Vom Spieler abgelehnt', expires_at = null where id = v_c.id;
    perform public.notify(g.id, null, v_c.hunter_id, 'catch_rejected', 'Fang abgelehnt',
      public.pname(v_c.runner_id) || ' sagt, es war kein Fang. Noch einmal melden (20 s): dann entscheidet der GPS-Abstand.', '{}', 'hoch');
  end if;
  perform public.bump(g.id);
end; $$;

-- Spielstand (zuletzt in 0037_zuschauer_live.sql): Gefangene und wer aufgegeben hat, bekommen die Zuschauer-Ansicht.
create or replace function public.game_state(p_game_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v jsonb;
  g public.games;
  me public.participants;
  v_now timestamptz;
begin
  v := public.game_state_ohne_zuschauer(p_game_id);
  select * into g from public.games where id = p_game_id;
  select * into me from public.participants where game_id = p_game_id and user_id = auth.uid();
  -- Gefangene (und wer aufgegeben hat) schauen bis zum Spielende wie Zuschauer zu; ihre Rolle bleibt "spieler".
  if v is null or g.status in ('entwurf', 'geplant', 'lobby')
     or not (me.role = 'zuschauer' or (me.role = 'spieler' and me.state in ('gefangen', 'aufgegeben', 'disqualifiziert')
                                       and g.status not in ('beendet', 'archiviert'))) then
    return v;
  end if;
  v_now := public.engine_now(g.id);

  -- Alle Teilnehmenden mit echtem Zustand, Akku, nächstem Ping, wirkenden und vorhandenen Jokern.
  v := jsonb_set(v, '{participants}', coalesce((
    select jsonb_agg(e.value || jsonb_build_object(
      -- Zuschauer sehen zu jedem Buchstaben den echten Namen (nur sie; im Spiel sonst nur Buchstaben).
      'name', pr.display_name, 'username', pr.username,
      'state', p.state,
      'battery', p.battery,
      'next_ping_at', case when p.role = 'spieler' then p.next_ping_at end,
      'protected', public.has_effect(p.id, 'regeneration', v_now),
      'effects', (select coalesce(jsonb_agg(jsonb_build_object('type', a.type, 'ends_at', a.ends_at) order by a.starts_at), '[]')
                  from public.active_effects a
                  where a.participant_id = p.id and a.type <> 'hunter_snapshot' and a.starts_at <= v_now
                    and (a.ends_at is null or a.ends_at > v_now) and not (a.payload ? 'done')),
      'jokers', (select coalesce(jsonb_agg(i.type order by i.granted_at), '[]')
                 from public.inventory_items i where i.participant_id = p.id and i.kind = 'joker' and i.used_at is null and not i.expired)
    ) order by e.ordinality)
    from jsonb_array_elements(v -> 'participants') with ordinality e
    join public.participants p on p.id = (e.value ->> 'id')::uuid
    join public.profiles pr on pr.user_id = p.user_id
  ), '[]'::jsonb));

  -- Live-Standorte aller Spieler und Hunter (mit Tempo).
  v := jsonb_set(v, '{positions}', (
    select coalesce(jsonb_agg(jsonb_build_object('participant_id', pos.participant_id, 'lat', pos.lat, 'lng', pos.lng, 'accuracy_m', pos.accuracy_m,
      'speed_mps', pos.speed_mps, 'heading', pos.heading, 'at', pos.at, 'live', true)), '[]')
    from public.positions pos join public.participants p on p.id = pos.participant_id
    where pos.game_id = g.id and p.role in ('spieler', 'hunter')));

  -- Alle Pings, sobald die Hunter sie sehen (auch Blitzjagd-Pings).
  v := jsonb_set(v, '{pings}', (
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'participant_id', x.participant_id, 'at', x.at, 'lat', x.lat, 'lng', x.lng,
      'accuracy_m', x.accuracy_m, 'source', x.source, 'n', x.n, 'speedhunt_id', x.speedhunt_id, 'zone_kind', x.zone_kind, 'label', x.label,
      'stale_seconds', x.stale_seconds, 'is_fake', null, 'truth', null) order by x.at), '[]')
    from (
      select pg.*, row_number() over (partition by pg.participant_id order by pg.at desc) rn
      from public.pings pg where pg.game_id = g.id and pg.visible_at <= v_now
    ) x where x.rn <= 200));

  -- Blitzjagden mit Ziel.
  v := jsonb_set(v, '{speedhunts}', (
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'status', s.status, 'is_penalty', s.is_penalty, 'target_id', s.target_id,
      'queries_total', s.queries_total, 'queries_used', s.queries_used, 'started_at', s.started_at, 'deadline_at', s.deadline_at,
      'last_query_at', s.last_query_at, 'ended_at', s.ended_at, 'end_reason', s.end_reason, 'day_index', s.day_index) order by s.created_at desc), '[]')
    from public.speedhunts s
    where s.game_id = g.id and s.started_at is not null and (s.status = 'laeuft' or s.ended_at > v_now - interval '2 hours')));

  v := jsonb_set(v, '{next_silent_ping_at}', coalesce(to_jsonb((
    select min(next_ping_at) from public.participants where game_id = g.id and role = 'spieler' and state in ('aktiv', 'ausserhalb'))), 'null'::jsonb));

  -- Meldungen: was Spieler und Hunter erfahren, ohne Chat und ohne doppelte (gleiche Meldung an Spieler und an Hunter),
  -- dazu die eigenen Zuschauer-Meldungen. Die alten Joker-Meldungen an die Hunter ersetzen die Zuschauer-Meldungen.
  v := jsonb_set(v, '{notifications}', (
    select coalesce(jsonb_agg(q.x order by q.id desc), '[]') from (
      select n.id, jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'payload', n.payload, 'priority', n.priority, 'at', n.at) x
      from public.notifications n
      where n.game_id = g.id and n.recipient_id is null and n.kind <> 'chat'
        and (n.audience in ('alle', 'zuschauer')
          or (n.audience = 'taskforce' and n.kind <> 'joker')
          or (n.audience = 'spieler' and n.kind not in ('game_start', 'exit_reveal', 'speedhunt_start', 'speedhunt_query', 'challenge_announce')))
      order by n.id desc limit 60
    ) q));
  return v;
end; $$;
revoke execute on function public.game_state(uuid) from public, anon;
grant execute on function public.game_state(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Ping pünktlich: die Engine läuft nie doppelt und niemand wartet auf sie.
-- Vorher: sendeten mehrere Handys gleichzeitig ihren Standort, wartete jedes auf die Engine des anderen
-- ("canceling statement due to statement timeout"), der Standort kam nicht an und der Ping verspätete sich.
-- Jetzt: läuft die Engine für dieses Spiel gerade, wird sie übersprungen (sie läuft ja schon).
alter function public.tick_game(uuid) rename to tick_game_einmal;
revoke execute on function public.tick_game_einmal(uuid) from public, anon, authenticated;

create or replace function public.tick_game(p_game_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  select id into v_id from public.games where id = p_game_id for update skip locked;
  if v_id is null then return; end if;
  perform public.tick_game_einmal(p_game_id);
end; $$;
revoke execute on function public.tick_game(uuid) from public, anon, authenticated;

-- Anstoss durch die Handys (zuletzt in 0041): wenn ein Ping fällig ist, stösst die App die Engine sofort an (höchstens alle 2 s).
create or replace function public.game_tick(p_game_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_game_member(p_game_id) then return; end if;
  if exists (select 1 from public.games where id = p_game_id and last_tick_at > public.engine_now(p_game_id) - interval '2 seconds') then return; end if;
  perform public.tick_game(p_game_id);
end; $$;
