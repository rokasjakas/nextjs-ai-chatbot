-- read-only: why no robot card – Drive switch, the latest chat files and their channel's event
select 'gdrive_on=' || coalesce((select value->>'on' from public.app_config where key='gdrive'),'null') as info
union all
select string_agg(x, ' || ') from (
  select m.created_at::text || ' conv=' || left(m.conversation_id::text,8) || ' kind=' || c.kind || ' title=' || coalesce(c.title,'')
    || ' att=' || coalesce((select string_agg(coalesce(a->>'type','?') || ':' || (case when a ? 'path' then 'path' else 'nopath' end), ',') from jsonb_array_elements(m.attachments) a),'')
    || ' events=' || (select count(*) from public.events e where e.data->>'chatId' = m.conversation_id::text)
    || ' evkind=' || coalesce((select string_agg(coalesce(e.data->>'kind','-') || '/' || coalesce(e.data->>'deletedAt','live'), ',') from public.events e where e.data->>'chatId' = m.conversation_id::text),'') as x
  from public.messages m join public.conversations c on c.id = m.conversation_id
  where jsonb_array_length(m.attachments) > 0 and m.created_at > now() - interval '3 hours'
  order by m.created_at desc limit 5) t;
