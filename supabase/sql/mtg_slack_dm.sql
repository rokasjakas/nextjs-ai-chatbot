-- the user's OK (2026-12-17): „TURO MEETAS“ (2026-12-22) – Slack has no private channels, so the members get direct messages (v929)
create temp table _m as select id from meetings where title = 'TURO MEETAS' and meet_date = '2026-12-22' limit 1;
create temp table _r(k text, id bigint);
insert into _r select 'slack', net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := jsonb_build_object('action','meeting','meeting_id',(select id from _m),'mode','new'), timeout_milliseconds := 30000);
select pg_sleep(20);
select 'slack' k, status_code::text, left(coalesce(content,''),300) body from net._http_response where id = (select id from _r where k='slack');
select 'now' k, (slack->>'ts') is not null has_ts, coalesce(jsonb_object_length(slack->'dm'),-1) dms, coalesce(slack->>'err','') serr from meetings where id = (select id from _m);
