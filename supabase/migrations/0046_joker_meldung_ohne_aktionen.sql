-- Joker-Meldungen ohne „Einsetzen unter Aktionen“: den Reiter Aktionen gibt es nicht mehr, Joker setzt man auf der Karte ein.
-- Sonst gleich wie 0044_joker_nie_doppelt.sql.
-- Joker nie doppelt (zuletzt in 0024_spieler_pings_naehe_radar.sql):
-- Hat ein Spieler einen Joker noch nicht eingesetzt und bekäme den gleichen nochmals, fällt der neue weg.
-- 2 Pings vorher bekommt er eine Warnung, damit er den alten noch einsetzen kann.
create or replace function public.grant_jokers(p_game public.games, p_now timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb := p_game.config_json;
  v_types jsonb := coalesce(v_cfg -> 'joker' -> 'types', '[]');
  v_done jsonb;
  v_warned jsonb;
  v_t jsonb;
  v_p public.participants;
  v_at timestamptz;
  v_ping int := greatest(1, public.cfg_int(v_cfg, 'ping', 'interval_minutes', 15));
  v_name text;
  i int;
begin
  if not public.cfg_bool(v_cfg, 'joker', 'enabled', false) or jsonb_typeof(v_types) <> 'array' or jsonb_array_length(v_types) = 0 then return; end if;
  if p_game.status not in ('laeuft', 'finale') or p_game.hunt_start_at is null then return; end if;
  -- Sperrt die Zeile, damit zwei gleichzeitige Ticks einen Joker nicht doppelt vergeben.
  select coalesce(state_json -> 'jokers_granted', '[]'), coalesce(state_json -> 'jokers_warned', '[]')
    into v_done, v_warned from public.games where id = p_game.id for update;
  for i in 0 .. jsonb_array_length(v_types) - 1 loop
    v_t := v_types -> i;
    continue when v_done @> jsonb_build_array(i);
    v_at := p_game.hunt_start_at + make_interval(mins => coalesce((v_t ->> 'after_minutes')::int, 0));
    v_name := case v_t ->> 'type'
      when 'regeneration' then 'Regeneration'
      when 'hunter_erfragen' then 'Hunter-Standorte'
      when 'naehe_radar' then 'Nähe-Radar'
      when 'catch_free' then 'Schutzschild'
      else replace(v_t ->> 'type', '_', ' ') end;

    -- Warnung 2 Pings vorher an alle, die diesen Joker noch haben.
    if p_now < v_at then
      if p_now >= v_at - make_interval(mins => 2 * v_ping) and not v_warned @> jsonb_build_array(i) then
        v_warned := v_warned || jsonb_build_array(i);
        update public.games set state_json = state_json || jsonb_build_object('jokers_warned', v_warned) where id = p_game.id;
        for v_p in select pa.* from public.participants pa
            where pa.game_id = p_game.id and pa.role = 'spieler' and pa.state in ('aktiv', 'ausserhalb', 'notfall')
              and exists (select 1 from public.inventory_items x where x.participant_id = pa.id and x.kind = 'joker'
                          and x.type = v_t ->> 'type' and x.used_at is null and not x.expired) loop
          perform public.notify(p_game.id, null, v_p.id, 'joker', 'Bald nochmals: ' || v_name,
            'In 2 Pings bekommst du nochmals ' || v_name || '. Setz deinen jetzigen vorher ein, sonst fällt der neue weg (jeden Joker hast du höchstens einmal).',
            '{}', 'hoch');
        end loop;
      end if;
      continue;
    end if;

    v_done := v_done || jsonb_build_array(i);
    update public.games set state_json = state_json || jsonb_build_object('jokers_granted', v_done) where id = p_game.id;
    for v_p in select * from public.participants where game_id = p_game.id and role = 'spieler' and state in ('aktiv', 'ausserhalb', 'notfall') loop
      -- Schon vorhanden und nicht eingesetzt: der neue fällt weg.
      if exists (select 1 from public.inventory_items x where x.participant_id = v_p.id and x.kind = 'joker'
                 and x.type = v_t ->> 'type' and x.used_at is null and not x.expired) then
        perform public.notify(p_game.id, null, v_p.id, 'joker', 'Joker weggefallen: ' || v_name,
          'Du hattest ' || v_name || ' noch nicht eingesetzt. Jeden Joker hast du höchstens einmal, darum fällt der neue weg.', '{}', 'normal');
        continue;
      end if;
      insert into public.inventory_items (game_id, participant_id, kind, type, minutes, distance_m, granted_day, granted_at, source)
      values (p_game.id, v_p.id, 'joker', v_t ->> 'type', (v_t ->> 'minutes')::int,
              case when v_t ->> 'type' = 'naehe_radar' then coalesce((v_t ->> 'distance_m')::int, 250) end,
              greatest(p_game.current_day, 1), p_now, 'zeit');
      perform public.notify(p_game.id, null, v_p.id, 'joker', 'Neuer Joker: ' || v_name,
        case v_t ->> 'type'
          when 'regeneration' then 'Du wirst ' || coalesce(v_t ->> 'minutes', '?') || ' min nicht gepingt, und keine Blitzjagd auf dich ist möglich. Nicht während einer Blitzjagd einsetzbar.'
          when 'hunter_erfragen' then 'Zeigt dir beim Einsetzen einmalig, wo alle Hunter gerade sind (nicht live).'
          when 'naehe_radar' then 'Zeigt dir ' || coalesce(v_t ->> 'minutes', '15') || ' min lang, ob ein Hunter näher als ' || coalesce(v_t ->> 'distance_m', '250') || ' m ist (nicht wo).'
          when 'catch_free' then 'Du kannst ' || coalesce(v_t ->> 'minutes', '?') || ' min nicht gefangen werden.'
          else '' end, '{}', 'hoch');
    end loop;
  end loop;
end; $$;
