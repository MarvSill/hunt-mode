-- Nachweis: Wer hat den Sicherheitshinweis (mit Standort-Hinweis) wann und mit welchem Wortlaut bestätigt?
-- Für den Fall, dass etwas passiert. Nur für den Betreiber (Supabase-Dashboard), in der App nicht sichtbar.
-- Bleibt erhalten, auch wenn das Spiel oder das Konto gelöscht wird (keine Fremdschlüssel, Angaben als Kopie).

create table if not exists public.safety_consents (
  id bigint generated always as identity primary key,
  accepted_at timestamptz not null default now(),
  user_id uuid not null,
  email text,
  username text,
  display_name text,
  game_id uuid not null,
  game_name text,
  role text,
  text_version text not null,
  locale text,
  consent_text text,
  platform text,
  app_version text,
  ip text,
  user_agent text
);
create index if not exists safety_consents_game_idx on public.safety_consents (game_id);
create index if not exists safety_consents_user_idx on public.safety_consents (user_id);

-- Niemand ausser dem Betreiber liest oder ändert die Tabelle (RLS an, keine Regeln, keine Rechte).
alter table public.safety_consents enable row level security;
revoke all on public.safety_consents from public, anon, authenticated;

-- Bestätigen mit Nachweis: speichert den Eintrag und bestätigt wie bisher (startet ggf. den Vorsprung).
create or replace function public.safety_accept(
  p_game_id uuid, p_text_version text, p_locale text, p_text text, p_platform text, p_app_version text
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_me public.participants;
  v_headers json;
begin
  v_me := public.require_participant(p_game_id);
  begin
    v_headers := current_setting('request.headers', true)::json;
  exception when others then
    v_headers := null;
  end;
  insert into public.safety_consents (user_id, email, username, display_name, game_id, game_name, role,
    text_version, locale, consent_text, platform, app_version, ip, user_agent)
  select v_me.user_id, u.email, p.username, p.display_name, p_game_id, g.name, v_me.role,
    left(coalesce(p_text_version, '?'), 40), left(p_locale, 10), left(p_text, 8000), left(p_platform, 20), left(p_app_version, 20),
    left(split_part(coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'x-real-ip', ''), ',', 1), 60),
    left(v_headers ->> 'user-agent', 300)
  from public.games g
  left join auth.users u on u.id = v_me.user_id
  left join public.profiles p on p.user_id = v_me.user_id
  where g.id = p_game_id;
  perform public.safety_confirm(p_game_id);
end; $$;
revoke execute on function public.safety_accept(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.safety_accept(uuid, text, text, text, text, text) to authenticated;

-- Bisherige Bestätigungen übernehmen (Zeitpunkt war schon gespeichert, der Wortlaut nicht).
insert into public.safety_consents (accepted_at, user_id, email, username, display_name, game_id, game_name, role, text_version, locale)
select pa.safety_ok_at, pa.user_id, u.email, p.username, p.display_name, pa.game_id, g.name, pa.role, 'v1 (vor 2027-01-01, Wortlaut nicht gespeichert)', p.locale
from public.participants pa
join public.games g on g.id = pa.game_id
left join auth.users u on u.id = pa.user_id
left join public.profiles p on p.user_id = pa.user_id
where pa.safety_ok_at is not null
  and not exists (select 1 from public.safety_consents c where c.user_id = pa.user_id and c.game_id = pa.game_id);

-- Nach 10 Jahren löschen (längste übliche Frist für Ansprüche). Ohne pg_cron (lokale Test-Datenbank) nichts tun.
do $$
begin
  if to_regclass('cron.job') is null then return; end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'hunt-mode-nachweis';
  perform cron.schedule('hunt-mode-nachweis', '41 4 * * *',
    $q$delete from public.safety_consents where accepted_at < now() - interval '10 years'$q$);
end $$;
