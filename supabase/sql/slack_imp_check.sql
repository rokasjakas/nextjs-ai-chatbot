-- read-only: Slack import progress
select (value - 'run')::text as info from public.app_config where key = 'slack_import'
union all
select 'slack msgs: ' || count(*) || ', channels: ' || count(distinct conversation_id) from public.messages where ext->>'src' = 'slack';
