-- read-only: what the Slack history import must respect (triggers on messages, columns, channels)
select 'trg: ' || string_agg(tgname || '→' || p.proname || case when t.tgenabled='D' then '(off)' else '' end, ', ') as info
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.messages'::regclass and not t.tgisinternal
union all
select 'msg cols: ' || string_agg(column_name || ':' || data_type, ', ' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='messages'
union all
select 'conv cols: ' || string_agg(column_name || ':' || data_type, ', ' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='conversations'
union all
select 'convs: ' || count(*) filter (where kind='channel') || ' channels, ' || count(*) filter (where kind='channel' and archived_at is not null) || ' archived' from public.conversations
union all
select 'msgs: ' || count(*) from public.messages
union all
select 'slack_channels cols: ' || string_agg(column_name, ', ') from information_schema.columns where table_schema='public' and table_name='slack_channels'
union all
select 'slack_channels: ' || count(*) || ' rows, with event ' || count(event_id) from public.slack_channels
union all
select 'touch: ' || left(regexp_replace(pg_get_functiondef('public.messages_touch_conv'::regproc), '\s+', ' ', 'g'), 600)
union all
select 'other fn ' || p.proname || ': ' || left(regexp_replace(pg_get_functiondef(p.oid), '\s+', ' ', 'g'), 500)
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.messages'::regclass and not t.tgisinternal and p.proname not in ('messages_touch_conv','messages_push_notify');
