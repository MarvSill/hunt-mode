-- Chat-Meldungen für jeden Chat: auch das Hunter-Team bekommt eine Meldung, wenn ein Hunter im Team-Chat schreibt,
-- und die Hunter sehen, wenn ein anderer Hunter einem Spieler oder allen Spielern schreibt (sie lesen ja mit).
-- payload.from = wer geschrieben hat (die App zeigt die eigene Nachricht nicht als Meldung).

create or replace function public.send_message(p_game_id uuid, p_channel text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me public.participants;
  v_hunter boolean;
  v_target uuid;
  v_body text := trim(p_body);
  v_short text;
  v_pl jsonb;
begin
  v_me := public.require_participant(p_game_id);
  v_hunter := v_me.role in ('hunter', 'zentrale');
  v_short := case when char_length(v_body) > 120 then left(v_body, 117) || '…' else v_body end;
  if p_channel = 'taskforce' then
    if not v_hunter then raise exception 'Nur für Hunter.' using errcode = '42501'; end if;
  elsif p_channel = 'spieler' then
    if not v_hunter then raise exception 'An alle Spieler schreiben nur die Hunter.' using errcode = '42501'; end if;
  elsif p_channel like 'sp:%' then
    begin
      v_target := substr(p_channel, 4)::uuid;
    exception when others then
      raise exception 'Unbekannter Kanal.' using errcode = 'P0001';
    end;
    if not exists (select 1 from public.participants where id = v_target and game_id = p_game_id and role = 'spieler') then
      raise exception 'Unbekannter Kanal.' using errcode = 'P0001';
    end if;
    if v_me.role = 'spieler' and v_target <> v_me.id then
      raise exception 'Spieler schreiben nie mit anderen Spielern.' using errcode = '42501';
    elsif v_me.role not in ('spieler', 'hunter', 'zentrale') then
      raise exception 'Nur Spieler und Hunter schreiben hier.' using errcode = '42501';
    end if;
  else
    raise exception 'Unbekannter Kanal.' using errcode = 'P0001';
  end if;

  insert into public.messages (game_id, channel, sender_id, sender_name, body, at)
  values (p_game_id, p_channel, auth.uid(), public.pname(v_me.id), v_body, now());

  -- Meldung an alle Empfänger (auch an die Hunter, die mitlesen). "from" = wer schreibt: diese Person bekommt keine Meldung.
  v_pl := jsonb_build_object('from', v_me.id, 'channel', p_channel);
  if p_channel = 'taskforce' then
    perform public.notify(p_game_id, 'taskforce', null, 'chat', 'Hunter-Team: Nachricht von ' || public.pname(v_me.id), v_short, v_pl, 'normal');
  elsif p_channel = 'spieler' then
    perform public.notify(p_game_id, 'spieler', null, 'chat', 'Nachricht der Hunter an alle', v_short, v_pl, 'normal');
    perform public.notify(p_game_id, 'taskforce', null, 'chat', 'Nachricht von ' || public.pname(v_me.id) || ' an alle Spieler', v_short, v_pl, 'normal');
  elsif p_channel like 'sp:%' and v_me.role = 'spieler' then
    perform public.notify(p_game_id, 'taskforce', null, 'chat', 'Nachricht von ' || public.pname(v_me.id), v_short, v_pl, 'normal');
  elsif p_channel like 'sp:%' then
    perform public.notify(p_game_id, null, v_target, 'chat', 'Nachricht von ' || public.pname(v_me.id) || ' (Hunter)', v_short, v_pl, 'normal');
    perform public.notify(p_game_id, 'taskforce', null, 'chat', 'Nachricht von ' || public.pname(v_me.id) || ' an ' || public.pname(v_target), v_short, v_pl, 'normal');
  end if;
end; $$;
