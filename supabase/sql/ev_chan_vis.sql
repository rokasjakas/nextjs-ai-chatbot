-- read-only: December / future event channels – archived? who is a member (by role / level, no names)
select to_char((e.data->>'date')::date,'MM-DD') as d, c.title, (c.archived_at is not null) as arch, c.is_private as priv,
       (select count(*) from public.conversation_members m where m.conversation_id = c.id) as mem,
       (select count(*) from public.conversation_members m join public.profiles p on p.id = m.user_id where m.conversation_id = c.id and p.level = 'super') as super_in,
       (select count(*) from public.conversation_members m join public.profiles p on p.id = m.user_id where m.conversation_id = c.id and p.role in ('admin','office')) as adm_off_in
  from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
 where (e.data->>'date') >= '2026-12-01' and coalesce(e.data->>'deletedAt','') = ''
 order by e.data->>'date';
select 'dec_events_without_channel' as k, count(*) from public.events e
 where (e.data->>'date') between '2026-12-01' and '2026-12-31' and coalesce(e.data->>'deletedAt','') = '' and coalesce(e.data->>'chatId','') = '';
