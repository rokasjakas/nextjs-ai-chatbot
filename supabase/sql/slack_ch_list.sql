-- read-only towards the chat: asks slack-sync to LIST Slack's non-event channels (nothing is made); the answer is read by slack_ch_read.sql
select 'request' as k, net.http_post(
  url     := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
               (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where command like '%x-cron-secret%' order by jobid limit 1)),
  body    := jsonb_build_object('action', 'channels', 'mode', 'list'),
  timeout_milliseconds := 120000)::text as n;
