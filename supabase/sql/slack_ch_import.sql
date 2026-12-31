-- 2026-12-10, vartotojo prašymu: Slack kanalai (ne renginių) → programos chatas (tas pats pavadinimas, tema, nariai pagal el. paštą).
-- Praleidžiami: renginių kanalai, jau esantys (#bendras = 1general), #transportas (= #automobiliai), #kuro-sandėlio-kodai-info (= #sandėlio-raktas),
-- tušti / bandomieji. Atsakymą skaito slack_ch_read.sql.
select 'request' as k, net.http_post(
  url     := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
               (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where command like '%x-cron-secret%' order by jobid limit 1)),
  body    := jsonb_build_object('action', 'channels', 'mode', 'import', 'skip', jsonb_build_array(
               'transportas', 'kuro-sandėlio-kodai-info', 'renginiai48', 'test-test',
               '11-20-21-zoomtv', '12-17-telia-ziemos-renginys', '01-15-circle-k-kalėdinis', 'sudeginti-tiltai-turas')),
  timeout_milliseconds := 120000)::text as n;
