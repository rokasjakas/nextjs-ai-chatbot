-- read-only: the last slack-sync „channels“ answer (channel names, counts – no e-mails)
select r.id, r.status_code, jsonb_pretty(r.content::jsonb) as answer
  from net._http_response r
 where r.content like '%"channels"%' and r.content like '%event_channels_skipped%'
 order by r.created desc limit 1;
