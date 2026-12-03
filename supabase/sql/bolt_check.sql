-- read-only: asks slack-sync (temporary action bolt_cols) for the Bolt files' column names; the answer is read by bolt_check2.sql
select net.http_post(
  url     := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
             (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where command like '%x-cron-secret%' order by jobid limit 1)),
  body    := '{"action":"bolt_cols"}'::jsonb,
  timeout_milliseconds := 60000) as req_id;
