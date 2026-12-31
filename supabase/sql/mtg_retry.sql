-- the user's OK (2026-12-17): retry „TURO MEETAS“ (2026-12-22) – the Google Calendar event with a Meet link
-- (Google invites the attendees) and its private Slack channel; no other mails or notifications
select 'auth' k, connected_at::text, (scope like '%calendar.events%')::text cal from google_meet_auth where id=1;
create temp table _m as select id from meetings where title = 'TURO MEETAS' and meet_date = '2026-12-22' limit 1;
create temp table _r(k text, id bigint);
insert into _r select 'gcal', net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/meet',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := jsonb_build_object('action','gcal','meeting_id',(select id from _m),'mode','new'), timeout_milliseconds := 30000);
select pg_sleep(15);
select 'gcal' k, status_code::text, left(coalesce(content,''),500) body from net._http_response where id = (select id from _r where k='gcal');
insert into _r select 'slack', net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := jsonb_build_object('action','meeting','meeting_id',(select id from _m),'mode','new'), timeout_milliseconds := 30000);
select pg_sleep(15);
select 'slack' k, status_code::text, left(coalesce(content,''),300) body from net._http_response where id = (select id from _r where k='slack');
select 'now' k, (gcal->>'meet') meet, (gcal ? 'err')::text gerr, (slack->>'ts') slack_ts, coalesce(slack->>'err','') serr from meetings where id = (select id from _m);
