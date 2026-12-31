-- read-only diagnostic: the Slack bot's connection and scopes (slack-sync „diag“ without an event – nothing is posted)
create temp table _r(id bigint);
insert into _r select net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := '{"action":"diag"}'::jsonb, timeout_milliseconds := 30000);
select pg_sleep(12);
select 'resp' k, status_code::text, regexp_replace(left(coalesce(content,''),900), '"icons":\[[^]]*\]', '"icons":[…]') body from net._http_response where id = (select id from _r);
