-- read-only: the live chat_overview (how unread is counted) and how many Slack messages are already in
select regexp_replace(pg_get_functiondef(p.oid), '\s+', ' ', 'g') as info from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'chat_overview'
union all
select 'slack msgs: ' || count(*) || ', channels: ' || count(distinct conversation_id) from public.messages where ext->>'src' = 'slack';
