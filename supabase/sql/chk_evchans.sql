-- read-only: event channels that no event points to (open, „MM-DD-…“ names) and channels shared by several events
select 'orphan' k, c.id::text, c.title, c.created_at::date::text made, (select count(*) from messages m where m.conversation_id = c.id)::text msgs
  from conversations c
 where c.kind = 'channel' and c.archived_at is null and c.title ~ '^\d\d-\d\d-'
   and not exists (select 1 from events e where e.data->>'chatId' = c.id::text and coalesce(e.data->>'deletedAt','') = '')
 order by c.title;
select 'shared' k, e.data->>'chatId' chat, (select title from conversations where id::text = max(e.data->>'chatId')) ch,
  string_agg(e.id || ' ' || coalesce(e.data->>'date','') || ' ' || coalesce(e.data->>'chatName',''), ' | ' order by e.data->>'date') evs
  from events e where coalesce(e.data->>'chatId','') <> '' and coalesce(e.data->>'deletedAt','') = ''
 group by e.data->>'chatId' having count(*) > 1;
select 'nochan' k, e.id, e.data->>'date' d, e.data->>'chatName' cn, e.data->>'chatId' cid
  from events e where coalesce(e.data->>'chatId','') <> '' and coalesce(e.data->>'deletedAt','') = ''
   and not exists (select 1 from conversations c where c.id::text = e.data->>'chatId');
