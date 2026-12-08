-- Standort jede Sekunde (Marvin, 2026-12-08; vorher alle 5 s, siehe 0026_standort_takt.sql).
-- Jedes Handy sendet seinen Standort jede Sekunde, und alle holen den Spielstand jede Sekunde.
-- Die Spiel-Engine selbst (tick) wird dadurch nicht öfter angestossen.

create or replace function public.report_location(p_game_id uuid, p_samples jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res jsonb;
begin
  v_res := public.report_location_basis(p_game_id, p_samples);
  if v_res ? 'interval_s' then
    v_res := v_res || jsonb_build_object('interval_s', 1);
  end if;
  return v_res;
end; $$;
revoke execute on function public.report_location(uuid, jsonb) from public, anon;
grant execute on function public.report_location(uuid, jsonb) to authenticated;
