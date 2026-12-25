-- Vienkartinis (2026-12-10, vartotojo prašymu): į atvirus renginių kanalus (renginiai nuo šiandien, ne sandėlio darbai)
-- įtraukiami visi programos nariai, kurie gali naudotis chatu. Nauji renginių kanalai juos gauna programoje (evChatCrewIds, v880).
-- Saugu paleisti pakartotinai.
with ch as (
  select e.id as eid, c.id as cid from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
   where c.archived_at is null and c.kind = 'channel' and coalesce(e.data->>'kind','event') <> 'work'
     and coalesce(e.data->>'deletedAt','') = ''
     and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date') >= to_char(current_date, 'YYYY-MM-DD')
), ins as (
  insert into public.conversation_members (conversation_id, user_id)
  select ch.cid, p.id from ch cross join public.profiles p where public.user_can_chat(p.id)
  on conflict do nothing returning 1
)
select 'added_memberships' as k, count(*)::text as n from ins;

update public.events e set data = e.data || jsonb_build_object('chatMembers',
         (select coalesce(jsonb_agg(m.user_id), '[]'::jsonb) from public.conversation_members m where m.conversation_id::text = e.data->>'chatId')),
       updated_at = now()
 where coalesce(e.data->>'kind','event') <> 'work' and coalesce(e.data->>'deletedAt','') = ''
   and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date') >= to_char(current_date, 'YYYY-MM-DD')
   and exists (select 1 from public.conversations c where c.id::text = e.data->>'chatId' and c.archived_at is null);

select 'channels' as k, count(*)::text || ' kanalų, nariai: ' || string_agg(distinct n::text, '/') as n from (
  select c.id, (select count(*) from public.conversation_members m where m.conversation_id = c.id) as n
    from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
   where c.archived_at is null and coalesce(e.data->>'kind','event') <> 'work'
     and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date') >= to_char(current_date, 'YYYY-MM-DD')) z;
