-- read-only: the last slack-sync „channels“ answer, one line per channel (no e-mails)
with r as (select content::jsonb as j from net._http_response where content like '%event_channels_skipped%' order by created desc limit 1)
select 'skipped_event_channels=' || (j->>'event_channels_skipped') || ' mode=' || (j->>'mode') as line from r
union all
select string_agg(format('%s|%s|%s/%s|%s%s', x->>'name', case when (x->>'private')::bool then 'priv' else 'pub' end, x->>'app_members', x->>'slack_members',
       case when (x->>'exists_in_app')::bool then 'YRA' else '-' end, case when x ? 'created' then '|CREATED' else '' end), E' ; ')
  from r, jsonb_array_elements(j->'channels') x;
