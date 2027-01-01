-- Ping-Takt nach einer Pause: Pausiert der Host (oder ein Notfall) während der Jagd, rückt der ganze Ping-Takt
-- um die Pause nach hinten. Vorher rückte nur der nächste Ping, der übernächste kam im alten Takt (z. B. 3 statt 5 min später).

create or replace function public.resume_shift(p_game_id uuid, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.games;
  v_now timestamptz;
  d interval;
begin
  select * into g from public.games where id = p_game_id for update;
  if g.paused_at is null then return; end if;
  v_now := public.engine_now(p_game_id);
  d := v_now - g.paused_at;
  update public.games set paused_at = null, pause_reason = null, pause_kind = null, last_tick_at = v_now,
    -- Wartet das Spiel auf den Sicherheitshinweis, beginnt es erst jetzt richtig.
    start_at = case when g.pause_kind = 'sicherheit' then start_at + d else start_at end,
    hunt_start_at = case when status = 'vorsprung' then hunt_start_at + d else hunt_start_at end,
    ends_at = ends_at + d,
    deadline_at = deadline_at + d,
    exit_reveal_at = exit_reveal_at + d,
    next_day_at = next_day_at + d,
    state_json = case when g.pause_kind = 'sicherheit' then state_json
      else state_json || jsonb_build_object('paused_s', coalesce((state_json ->> 'paused_s')::int, 0) + extract(epoch from d)::int)
        -- Pause während der Jagd: der Ping-Takt rückt mit (sonst kommen danach zwei Pings zu kurz hintereinander).
        || case when g.status = 'vorsprung' then '{}'::jsonb
           else jsonb_build_object('ping_shift_s', coalesce((state_json ->> 'ping_shift_s')::int, 0) + extract(epoch from d)::int) end end
  where id = p_game_id;
  update public.participants set next_ping_at = next_ping_at + d, ping_pending_until = ping_pending_until + d,
    grace_until = grace_until + d, out_pending_since = out_pending_since + d, stationary_since = stationary_since + d,
    speeding_since = speeding_since + d, transport_prompted_at = transport_prompted_at + d,
    restricted_since = restricted_since + d
  where game_id = p_game_id;
  update public.speedhunts set deadline_at = deadline_at + d where game_id = p_game_id and status = 'laeuft';
  update public.active_effects set ends_at = ends_at + d where game_id = p_game_id and ends_at > g.paused_at;
  update public.live_windows set ends_at = ends_at + d where game_id = p_game_id and ends_at > g.paused_at;
  update public.violations set auto_apply_at = auto_apply_at + d where game_id = p_game_id and status = 'offen';
  update public.catches set expires_at = expires_at + d where game_id = p_game_id and expires_at > g.paused_at;
  update public.games set state_json = jsonb_set(state_json, '{next_phase_at}', to_jsonb((state_json ->> 'next_phase_at')::timestamptz + d))
    where id = p_game_id and (state_json ->> 'next_phase_at') is not null;
  update public.zones set visible_from = visible_from + d where game_id = p_game_id and visible_from > g.paused_at and visible_from <> 'infinity';
  perform public.notify(p_game_id, 'alle', null, 'resume', p_title, p_body, '{}', 'kritisch');
  perform public.log_game_event(p_game_id, 'resumed', jsonb_build_object('seconds', extract(epoch from d)::int, 'kind', coalesce(g.pause_kind, 'notfall')));
  perform public.bump(p_game_id);
end; $$;
revoke execute on function public.resume_shift(uuid, text, text) from public, anon, authenticated;

create or replace function public.next_ping_time(p_game public.games, p_from timestamptz, p_interval int)
returns timestamptz language plpgsql stable set search_path = public as $$
declare
  v_cfg jsonb := p_game.config_json;
  v_offset int := public.cfg_int(v_cfg, 'ping', 'offset_minutes', 0);
  v_jitter int := public.cfg_int(v_cfg, 'ping', 'jitter_minutes', 0);
  v_local timestamp;
  v_midnight timestamp;
  v_min double precision;
  v_k bigint;
  v_t timestamptz;
  v_anchor timestamptz := p_game.hunt_start_at + make_interval(secs => coalesce((p_game.state_json ->> 'ping_shift_s')::int, 0));
begin
  if public.cfg_bool(v_cfg, 'time', 'align_to_full_hour', false) then
    v_local := p_from at time zone p_game.timezone;
    v_midnight := date_trunc('day', v_local);
    v_min := extract(epoch from (v_local - v_midnight)) / 60.0;
    v_k := floor((v_min - v_offset) / p_interval) + 1;
    v_t := (v_midnight + make_interval(mins => (v_offset + v_k * p_interval)::int)) at time zone p_game.timezone;
  else
    v_k := greatest(1, floor(extract(epoch from (p_from - v_anchor)) / 60.0 / p_interval) + 1);
    v_t := v_anchor + make_interval(mins => (v_k * p_interval)::int);
  end if;
  if v_t <= p_from then v_t := v_t + make_interval(mins => p_interval); end if;
  if v_jitter > 0 then v_t := v_t + make_interval(secs => floor(random() * v_jitter * 60)); end if;
  return v_t;
end; $$;
