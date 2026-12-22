-- read-only: the „sudeginti tiltai“ channels and which events point to them (titles, dates, ids only)
select 'ch' k, c.id::text, c.title, c.created_at::text, (c.archived_at is not null)::text arch,
  (select count(*) from messages m where m.conversation_id = c.id)::text msgs,
  (select string_agg(e.id || ' ' || coalesce(e.data->>'date','') || coalesce(' del=' || (e.data->>'deletedAt'), ''), '; ') from events e where e.data->>'chatId' = c.id::text) evs
  from conversations c where c.title ilike '%sudeginti%' order by c.title;
select 'ev' k, e.id, e.data->>'name' nm, e.data->>'date' d, coalesce(e.data->>'dateEnd','') de, coalesce(e.data->>'chatId','') chat, coalesce(e.data->>'chatName','') cn, coalesce(e.data->>'deletedAt','') del
  from events e where e.data->>'name' ilike '%tiltai%' order by e.data->>'date';
