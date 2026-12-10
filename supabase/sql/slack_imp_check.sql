-- read-only: channel titles (not personal data) for mapping Slack channels to app channels
select 'general: ' || string_agg(coalesce(title,'') || ' [' || kind || ']', ', ') as info from public.conversations where kind = 'general'
union all
select 'live: ' || string_agg(title, ' | ' order by title) from public.conversations where kind = 'channel' and archived_at is null
union all
select 'archived: ' || string_agg(title, ' | ' order by title) from public.conversations where kind = 'channel' and archived_at is not null
union all
select 'events with chatId: ' || count(*) from public.events where coalesce(data->>'chatId','') <> ''
union all
select 'slack_channels→event chat: ' || count(*) filter (where e.data->>'chatId' is not null) || ' of ' || count(*) from public.slack_channels s left join public.events e on e.id::text = s.event_id::text
union all
select 'profiles with email: ' || count(*) filter (where coalesce(email,'') <> '') || ' of ' || count(*) from public.profiles
union all
select 'set replica allowed: ' || coalesce((select string_agg(privilege_type, ',') from information_schema.role_usage_grants limit 1), '?') || ' su=' || (select rolsuper::text from pg_roles where rolname = current_user) || ' user=' || current_user;
