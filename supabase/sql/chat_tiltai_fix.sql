-- the user's wish (2026-12-22): „SUDEGINTI TILTAI 2 turas PANEVĖŽYS“ (12-26) was a copy of the Šiauliai event and kept its chat
-- channel – its own channel #12-26-sudeginti-tiltai-2-turas was left without an event (under „Kanalai“). It gets it back (renamed
-- to the event's name); the empty stray Nuvei channel (no event, no messages) is archived. Nothing is deleted.
update public.conversations set title = '12-26-sudeginti-tiltai-2-turas-panevėžys'
 where id = '4524d726-03e2-4b80-b7b0-5ce94f52e63c' and archived_at is null;
update public.events set data = data || jsonb_build_object('chatId', '4524d726-03e2-4b80-b7b0-5ce94f52e63c', 'chatName', '12-26-sudeginti-tiltai-2-turas-panevėžys',
  'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), updated_at = now()
 where id = 'ev_cgspe63n55n' and data->>'chatId' = '3b4dd79d-5732-404b-a4e5-5a75e97b5360';
update public.conversations set archived_at = now()
 where id = '41f3bb6f-6193-4c71-9fd0-25918070ceb7' and archived_at is null
   and not exists (select 1 from public.messages m where m.conversation_id = '41f3bb6f-6193-4c71-9fd0-25918070ceb7' and m.deleted_at is null and m.body <> '');
select 'ev' k, e.id, e.data->>'chatId' cid, (select title from conversations c where c.id::text = e.data->>'chatId') ch from events e where e.id in ('ev_cgspe63n55n','ev_7q34oyhnclm');
select 'nuvei' k, (archived_at is not null)::text arch from conversations where id = '41f3bb6f-6193-4c71-9fd0-25918070ceb7';
