-- Protokoll des Spiel-Takts aufräumen: pg_cron speichert jeden Lauf (alle 15 s) in cron.job_run_details
-- und löscht nie etwas. Das war der grösste Teil des Speichers. Behalten werden nur die letzten 2 Tage.

delete from cron.job_run_details where end_time < now() - interval '2 days';

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'hunt-mode-protokoll';
  perform cron.schedule('hunt-mode-protokoll', '37 * * * *',
    $q$delete from cron.job_run_details where end_time < now() - interval '2 days'$q$);
end $$;
