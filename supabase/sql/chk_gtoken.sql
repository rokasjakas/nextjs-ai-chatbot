-- read-only diagnostic: does the connected Google account's token still work? The meet function is asked to sync a
-- meeting id that does not exist – it refreshes the Google token first, then answers „not found“; nothing is created or sent.
create temp table _r(id bigint);
insert into _r select net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/meet',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := '{"action":"gcal","meeting_id":"00000000-0000-4000-8000-000000000000","mode":"new"}'::jsonb,
  timeout_milliseconds := 30000);
select pg_sleep(12);
select 'resp' k, status_code::text, left(coalesce(content,''),400) body, coalesce(error_msg,'') err from net._http_response where id = (select id from _r);
