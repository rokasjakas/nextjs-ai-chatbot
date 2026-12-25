-- read-only: event channels to archive / events from today without a channel
select 'to_archive' as k, count(*)::text as n
  from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
 where c.archived_at is null and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date')::date < current_date - 5
union all
select 'archived_already', count(*)::text from public.events e join public.conversations c on c.id::text = e.data->>'chatId' where c.archived_at is not null
union all
select 'kept_recent', count(*)::text
  from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
 where c.archived_at is null and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date')::date >= current_date - 5
union all
select 'future_events_total', count(*)::text from public.events e
 where (e.data->>'date') >= to_char(current_date,'YYYY-MM-DD') and coalesce(e.data->>'deletedAt','') = ''
union all
select 'future_no_chat:'||coalesce(e.data->>'kind','event')||':'||coalesce(e.data->>'status','')||':auto='||coalesce(e.data->>'autoChat','null')||':ho='||(coalesce(e.data->>'handoverId','')<>'')::text||':named='||(trim(coalesce(e.data->>'name',e.data->>'title',''))<>'')::text, count(*)::text
  from public.events e
 where (e.data->>'date') >= to_char(current_date,'YYYY-MM-DD') and coalesce(e.data->>'deletedAt','') = ''
   and coalesce(e.data->>'chatId','') = ''
 group by 1
union all
select 'future_chat_missing_conv', count(*)::text from public.events e
 where (e.data->>'date') >= to_char(current_date,'YYYY-MM-DD') and coalesce(e.data->>'chatId','') <> ''
   and not exists (select 1 from public.conversations c where c.id::text = e.data->>'chatId')
union all
select 'non_event_channels_open', count(*)::text from public.conversations c
 where c.kind='channel' and c.archived_at is null and not exists (select 1 from public.events e where e.data->>'chatId' = c.id::text)
union all
select 'max_last_message_old_event_chan', coalesce(max(c.last_message_at)::text,'-')
  from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
 where c.archived_at is null and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date')::date < current_date - 5;
