-- read-only: the Nuvei events and their channels
select 'ev' k, e.id, e.data->>'name' nm, e.data->>'date' d, coalesce(e.data->>'chatId','') cid, coalesce(e.data->>'chatName','') cn, coalesce(e.data->>'deletedAt','') del, coalesce(e.data->>'autoChat','') ac
  from events e where e.data->>'name' ilike '%nuvei%';
select 'ch' k, c.id::text, c.title, (c.archived_at is not null)::text arch, (select count(*) from conversation_members m where m.conversation_id = c.id)::text mem
  from conversations c where c.title ilike '%nuvei%';
select 'mem' k, (select count(*) from conversation_members where conversation_id = '4524d726-03e2-4b80-b7b0-5ce94f52e63c')::text tilt_old, (select count(*) from conversation_members where conversation_id = '3b4dd79d-5732-404b-a4e5-5a75e97b5360')::text siauliai;
